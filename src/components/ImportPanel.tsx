import { useRef, useState } from 'react'
import type { ImportSession, ImportStatus } from '../core/types'
import { Button, StatusPill } from '../library'

const statusMeta: Record<ImportStatus, { label: string; tone: 'good' | 'warn' | 'neutral' }> = {
  merged: { label: '已合并', tone: 'good' },
  conflict: { label: '冲突', tone: 'warn' },
  'slot-mismatch': { label: '词槽不符', tone: 'warn' },
  skipped: { label: '跳过', tone: 'neutral' },
}

export default function ImportPanel({ session, editable, onOpenFile, onImport, onCancel }: {
  session: ImportSession
  editable: boolean
  onOpenFile: (raw: unknown) => string | undefined
  onImport: (limit?: number) => string
  onCancel: () => string
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const total = session.done.length + session.pending.length
  const counts = session.done.reduce<Record<ImportStatus, number>>((acc, entry) => {
    acc[entry.status] += 1
    return acc
  }, { merged: 0, conflict: 0, 'slot-mismatch': 0, skipped: 0 })
  const finished = !session.pending.length

  async function chooseFile(file: File | undefined) {
    if (!file) return
    try {
      const raw = JSON.parse(await file.text())
      setError(onOpenFile(raw) ?? '')
    } catch {
      setError('文件不是有效的 JSON，请重新选择回传包。')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return <section className="panel import-panel">
    <div className="actions">
      <h2>回传包导入</h2>
      <StatusPill tone={finished ? 'good' : 'neutral'}>{finished ? '已处理完' : `剩余 ${session.pending.length} 条`}</StatusPill>
    </div>
    <p className="import-id">包编号 {session.packageId.slice(0, 8)} · 共 {total} 条 · 已处理 {session.done.length} 条</p>
    <div className="import-counts">
      {(Object.keys(statusMeta) as ImportStatus[]).map(status =>
        <span key={status} className={'count-chip ' + status}>{statusMeta[status].label} {counts[status]}</span>)}
    </div>
    {session.error && <p className="feedback" role="alert">{session.error}</p>}
    {!finished && <div className="track import-track">
      <div className="track-fill" style={{ width: `${(session.done.length / total) * 100}%` }} />
    </div>}
    <div className="actions action-row">
      {!finished && <>
        <Button primary disabled={!editable} onClick={() => setError(onImport(1))}>处理下一条</Button>
        <Button disabled={!editable} onClick={() => setError(onImport())}>全部处理</Button>
      </>}
      <Button onClick={() => setError(onCancel())}>{finished ? '关闭会话' : '中断并保留进度'}</Button>
    </div>
    <label className="file-pick">
      <input ref={fileInput} type="file" accept="application/json,.json" disabled={!editable}
        onChange={event => void chooseFile(event.target.files?.[0])} />
      <span>{editable ? '换一个回传包（重试不会覆盖已入库改动）' : '请切换到录入员后再打开回传包'}</span>
    </label>
    {error && <p className="feedback" role="alert">{error}</p>}
    {!!session.done.length && <div className="table-scroll import-results">
      <table aria-label="回传词条处理结果">
        <thead><tr><th scope="col">词条编号</th><th scope="col">结果</th><th scope="col">说明</th></tr></thead>
        <tbody>{session.done.map((entry, index) => <tr key={entry.id + index}>
          <th scope="row">{entry.id}</th>
          <td><StatusPill tone={statusMeta[entry.status].tone}>{statusMeta[entry.status].label}</StatusPill></td>
          <td className="detail-cell">{entry.detail}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}
