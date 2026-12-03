export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

export type PackageEntry = { id: string; target: string }
export type DispatchPackage = {
  kind: 'translation-dispatch'
  packageId: string
  at: string
  entries: PackageEntry[]
  baseline?: PackageEntry[]
}
export type ReturnPackage = {
  kind: 'translation-return'
  packageId: string
  dispatchedAt?: string
  at?: string
  entries: PackageEntry[]
  baseline?: PackageEntry[]
}
export type DispatchRecord = { packageId: string; at: string; entryCount: number; baseline: PackageEntry[] }
export type ImportStatus = 'merged' | 'conflict' | 'slot-mismatch' | 'skipped'
export type ImportEntry = { id: string; status: ImportStatus; detail: string }
export type ImportSession = {
  packageId: string
  at: string
  done: ImportEntry[]
  pending: PackageEntry[]
  parsedAt: string
  baseline: PackageEntry[]
  error?: string
}
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  dispatches: DispatchRecord[]
  importSession?: ImportSession
}
