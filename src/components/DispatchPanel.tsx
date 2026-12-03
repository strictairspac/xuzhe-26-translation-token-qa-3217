import type { DispatchRecord } from '../core/types'
import { rowTime } from '../core/workspace'
import { Button, StatusPill } from '../library'

export default function DispatchPanel({ records }: { records: DispatchRecord[] }) {
  if (!records.length) return null
  return <section className="panel">
    <h2>发包底稿</h2>
    <p>回传包优先使用包内底稿；未携带底稿时，按包编号在这里找回发包时的底稿。</p>
    <div className="dispatch-list">
      {records.map(record => <div className="dispatch-row" key={record.packageId}>
        <div><strong>回传包 {record.packageId.slice(0, 8)}</strong><small>{rowTime(record.at)} · {record.entryCount} 条词条</small></div>
        <StatusPill tone="neutral">底稿已留存</StatusPill>
      </div>)}
    </div>
  </section>
}
