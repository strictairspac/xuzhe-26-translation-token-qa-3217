import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { buildDispatchPackage, parseReturnPackage, planMerge } from './dispatch'
import { checkTargetSlots } from './slots'
import type {
  DispatchRecord, ImportEntry, ImportSession, Item, PackageEntry, Parameters, Role, Snapshot, State,
} from './types'

const CONFLICT_TAG = '【回传冲突】'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', dispatches: [],
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function markConflict(item: Item, detail: string): Item {
    const original = item.note.startsWith(CONFLICT_TAG)
      ? item.note.slice(CONFLICT_TAG.length).replace(/^[^】]*】\s*/, '')
      : item.note
    return { ...item, note: `${CONFLICT_TAG}${detail}${original ? ' ' + original : ''}` }
  }

  // 处理回传包中的单个词条；合格改动入库，冲突或词槽不符保留本地稿并记录原因。
  function processEntry(state: State, baseline: Map<string, string>, entry: PackageEntry): { state: State; result: ImportEntry } {
    const item = state.items.find(row => row.id === entry.id)
    if (!item) return { state, result: { id: entry.id, status: 'skipped', detail: '本地词条表中没有该编号，跳过。' } }
    const syntax = String(item.values.syntax)
    const baselineTarget = baseline.get(entry.id)
    const localTarget = String(item.values.target ?? '')
    const plan = planMerge(localTarget, entry.target, baselineTarget, syntax)

    if (plan.outcome === 'skipped') {
      return { state, result: { id: entry.id, status: 'skipped', detail: plan.detail } }
    }
    if (plan.outcome !== 'merged') {
      return {
        state: { ...state, items: state.items.map(row => row.id === entry.id ? markConflict(row, plan.detail) : row) },
        result: { id: entry.id, status: plan.outcome, detail: plan.detail },
      }
    }
    const slot = checkTargetSlots(String(item.values.source ?? ''), plan.mergedTarget, syntax)
    if (!slot.ok) {
      return {
        state: { ...state, items: state.items.map(row => row.id === entry.id ? markConflict(row, slot.detail) : row) },
        result: { id: entry.id, status: 'slot-mismatch', detail: slot.detail },
      }
    }
    const merged: Item = { ...item, values: { ...item.values, target: plan.mergedTarget } }
    return {
      state: { ...state, items: state.items.map(row => row.id === entry.id ? merged : row) },
      result: { id: entry.id, status: 'merged', detail: plan.detail + slot.detail },
    }
  }

  function startImport(state: State, session: ImportSession, limit?: number): State {
    let working = state
    const baseline = new Map(session.baseline.map(entry => [entry.id, entry.target]))
    const updated: ImportSession = { ...session }
    const batch = updated.pending.slice(0, limit ?? updated.pending.length)
    for (const entry of batch) {
      const outcome = processEntry(working, baseline, entry)
      working = outcome.state
      updated.done = [...updated.done, outcome.result]
    }
    updated.pending = updated.pending.slice(batch.length)
    if (!updated.pending.length) updated.error = undefined
    return { ...working, importSession: updated }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    dispatch(selected: string[]) {
      if (current.role !== 'operator') return { error: '请切换到录入员后再发包。' }
      const entries: PackageEntry[] = current.items
        .filter(item => selected.includes(item.id))
        .map(item => ({ id: item.id, target: String(item.values.target ?? '') }))
      if (!entries.length) return { error: '请先勾选需要发出的词条。' }
      const pkg = buildDispatchPackage(entries)
      const record: DispatchRecord = { packageId: pkg.packageId, at: pkg.at, entryCount: entries.length, baseline: pkg.baseline ?? [] }
      const error = commit({ ...current, dispatches: [record, ...current.dispatches] })
      return error ? { error } : { package: pkg }
    },
    openReturn(raw: unknown): { error?: string } {
      if (current.role !== 'operator') return { error: '请切换到录入员后再收回传包。' }
      const parsed = parseReturnPackage(raw, current.dispatches)
      if (parsed.error) return { error: parsed.error }
      const baseline = [...parsed.baseline.entries()].map(([id, target]) => ({ id, target }))
      const session: ImportSession = {
        packageId: parsed.packageId,
        at: new Date().toISOString(),
        done: [],
        pending: parsed.entries,
        parsedAt: new Date().toISOString(),
        baseline,
        error: parsed.baseline.size ? undefined : '本地没有该包的发包底稿，仅能按包内底稿比对；请确认回传包来源。',
      }
      commit({ ...current, importSession: session })
      return parsed.hasEmbeddedBaseline ? {} : { error: session.error }
    },
    importNext(limit?: number) {
      if (current.role !== 'operator') return '请切换到录入员后再导入。'
      const session = current.importSession
      if (!session) return '还没有打开回传包。'
      if (!session.pending.length) return '该回传包已处理完毕。'
      return commit(startImport(current, session, limit))
    },
    cancelImport() {
      if (!current.importSession) return ''
      return commit({ ...current, importSession: undefined })
    },
  }
}

export const workspace = createWorkspace()
