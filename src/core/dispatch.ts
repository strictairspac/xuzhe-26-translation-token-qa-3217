import type { DispatchPackage, DispatchRecord, PackageEntry } from './types'
import { branchMap, extractBranches } from '../domain/branches'

export const DISPATCH_KIND = 'translation-dispatch'
export const RETURN_KIND = 'translation-return'

export type MergePlan =
  | { outcome: 'merged'; mergedTarget: string; detail: string }
  | { outcome: 'conflict'; detail: string }
  | { outcome: 'slot-mismatch'; detail: string }
  | { outcome: 'skipped'; detail: string }

export type ParsedReturn = {
  packageId: string
  entries: PackageEntry[]
  baseline: Map<string, string>
  hasEmbeddedBaseline: boolean
  error?: string
}

function normalizeEntry(value: unknown): PackageEntry | undefined {
  if (!value || typeof value !== 'object') return
  const entry = value as Record<string, unknown>
  const id = typeof entry.id === 'string' ? entry.id.trim() : ''
  const target = typeof entry.target === 'string' ? entry.target : undefined
  if (!id || target === undefined) return
  return { id, target }
}

export function parseReturnPackage(raw: unknown, dispatches: DispatchRecord[]): ParsedReturn {
  const invalid: ParsedReturn = {
    packageId: '', entries: [], baseline: new Map(), hasEmbeddedBaseline: false,
    error: '回传包结构无法识别，请确认是文本批次交接导出的 JSON 文件。',
  }
  if (!raw || typeof raw !== 'object') return invalid
  const data = raw as Record<string, unknown>
  if (data.kind !== RETURN_KIND) return invalid
  const packageId = typeof data.packageId === 'string' ? data.packageId : ''
  if (!packageId) return { ...invalid, error: '回传包缺少包编号 packageId。' }
  const entries = Array.isArray(data.entries) ? data.entries.map(normalizeEntry).filter((entry): entry is PackageEntry => Boolean(entry)) : []
  if (!entries.length) return { ...invalid, packageId, error: `回传包 ${packageId} 中没有可处理的词条。` }

  const seen = new Set<string>()
  const unique: PackageEntry[] = []
  for (const entry of entries) {
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    unique.push(entry)
  }

  let hasEmbeddedBaseline = false
  let baseline = new Map<string, string>()
  if (Array.isArray(data.baseline)) {
    const parsed = data.baseline.map(normalizeEntry).filter((entry): entry is PackageEntry => Boolean(entry))
    if (parsed.length) {
      hasEmbeddedBaseline = true
      baseline = new Map(parsed.map(entry => [entry.id, entry.target]))
    }
  }
  if (!baseline.size) {
    const dispatch = dispatches.find(record => record.packageId === packageId)
    if (dispatch) baseline = new Map(dispatch.baseline.map(entry => [entry.id, entry.target]))
  }
  return { packageId, entries: unique, baseline, hasEmbeddedBaseline }
}

export function buildDispatchPackage(entries: PackageEntry[]): DispatchPackage {
  const at = new Date().toISOString()
  return {
    kind: DISPATCH_KIND,
    packageId: crypto.randomUUID(),
    at,
    entries: entries.map(entry => ({ ...entry })),
    baseline: entries.map(entry => ({ ...entry })),
  }
}

type TextState = {
  changedPaths: Set<string>
  added: string[]
  removed: string[]
  bodyByPath: Map<string, string>
}

function describeChanged(paths: Set<string>) {
  const labels = [...paths]
  const head = labels.slice(0, 3).map(path => path.replace(/^[^:]+:/, ''))
  return labels.length > 3 ? head.join('、') + ` 等 ${labels.length} 个分支` : head.join('、')
}

function textState(text: string, baselineText: string, syntax: string): TextState {
  const branches = branchMap(extractBranches(text, syntax))
  const baselineBranches = branchMap(extractBranches(baselineText, syntax))
  const changedPaths = new Set<string>()
  const added: string[] = []
  const removed: string[] = []
  for (const [path, branch] of branches) {
    const before = baselineBranches.get(path)
    if (!before) added.push(path)
    else if (before.body !== branch.body) changedPaths.add(path)
  }
  for (const path of baselineBranches.keys()) {
    if (!branches.has(path)) removed.push(path)
  }
  if (!baselineBranches.size && !branches.size && text !== baselineText) changedPaths.add('正文')
  return { changedPaths, added, removed, bodyByPath: new Map([...branches].map(([path, branch]) => [path, branch.body])) }
}

function spliceBranches(localText: string, returnState: TextState, common: Set<string>, syntax: string): string {
  const localBranches = extractBranches(localText, syntax)
  const replacements: { start: number; end: number; body: string; path: string }[] = []
  for (const branch of localBranches) {
    if (!common.has(branch.path)) continue
    const nextBody = returnState.bodyByPath.get(branch.path)
    if (nextBody === undefined || nextBody === branch.body) continue
    replacements.push({ start: branch.start, end: branch.end, body: nextBody, path: branch.path })
  }
  // 叶子分支互不包含，切片区间天然不相交；从后往前替换即可保持偏移有效。
  let merged = localText
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
    merged = merged.slice(0, replacement.start) + replacement.body + merged.slice(replacement.end)
  }
  return merged
}

// 按发包底稿比对三方（底稿 / 本地稿 / 回传稿），产出词条合并方案。
export function planMerge(localTarget: string, returnTarget: string, baselineTarget: string | undefined, syntax: string): MergePlan {
  if (returnTarget === localTarget) return { outcome: 'skipped', detail: '回传译文与本地稿一致，无需入库。' }
  if (baselineTarget === undefined) return { outcome: 'conflict', detail: '缺少该词条的发包底稿，无法确认双方改动范围，保留本地稿。' }
  if (localTarget === baselineTarget) {
    return { outcome: 'merged', mergedTarget: returnTarget, detail: '本地稿未改动，采用回传译文。' }
  }
  if (returnTarget === baselineTarget) {
    return { outcome: 'skipped', detail: '回传译文仍是发包底稿，本地稿已有修订，保留本地稿。' }
  }

  const localState = textState(localTarget, baselineTarget, syntax)
  const returnState = textState(returnTarget, baselineTarget, syntax)
  const localChanged = localState.changedPaths
  const returnChanged = returnState.changedPaths

  // 重试场景（仅分支结构消息）：回传改动过的每个叶子分支正文都已逐字出现在当前本地稿中，
  // 说明回传改动此前已并入（哪怕本地后来又动过同一分支），跳过以免覆盖本地修订。
  const hasBranches = returnState.bodyByPath.size > 0
  const alreadyMerged = hasBranches && returnChanged.size > 0
    && [...returnChanged].every(path => {
      const body = returnState.bodyByPath.get(path)
      return body !== undefined && localTarget.includes(body)
    })
  if (alreadyMerged) {
    return { outcome: 'skipped', detail: '回传改动已并入当前本地稿，跳过以免覆盖本地后来补的修订。' }
  }

  // 叶子分支路径可能互为前缀（嵌套选择结构），按路径段精确判同
  const overlap = [...localChanged].filter(path =>
    returnChanged.has(path) || [...returnChanged].some(other => other.startsWith(path + '/') || path.startsWith(other + '/')))
  if (overlap.length) {
    return { outcome: 'conflict', detail: `同一分支被两边改成两版：${describeChanged(new Set(overlap))}，保留本地稿并标记冲突。` }
  }
  if (localState.added.length || localState.removed.length || returnState.added.length || returnState.removed.length) {
    return { outcome: 'conflict', detail: '两边对分支结构的增删不一致，无法自动拼接，保留本地稿。' }
  }
  if (!returnChanged.size) return { outcome: 'skipped', detail: '回传译文相对底稿无实质改动，保留本地稿。' }
  if (!localChanged.size) return { outcome: 'merged', mergedTarget: returnTarget, detail: '本地稿相对底稿无实质改动，采用回传译文。' }

  const merged = spliceBranches(localTarget, returnState, returnChanged, syntax)
  return {
    outcome: 'merged',
    mergedTarget: merged,
    detail: `分支合并：保留本地 ${describeChanged(localChanged)}，并入回传 ${describeChanged(returnChanged)}。`,
  }
}
