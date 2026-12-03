import { useState } from 'react'
import { meta } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import { exportDispatchPackage } from '../core/exports'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { Button } from '../library'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead'
import RecordTable from '../components/RecordTable'
import RecordEditor from '../components/RecordEditor'
import DispatchPanel from '../components/DispatchPanel'
import ImportPanel from '../components/ImportPanel'

export default function Records() {
  const { items, role, dispatches, importSession } = useWorkspace()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [edited, setEdited] = useState<Item>()
  const [picked, setPicked] = useState<string[]>([])
  const [feedback, setFeedback] = useState('')
  const editable = role === 'operator'
  const visible = matchingRecords(items, query, group)

  function toggle(id: string) {
    setPicked(picked.includes(id) ? picked.filter(value => value !== id) : [...picked, id])
  }

  function dispatch() {
    const result = workspace.dispatch(picked)
    if (result.error) { setFeedback(result.error); return }
    exportDispatchPackage(result.package!)
    setPicked([])
    setFeedback('回传包已导出，发包底稿留在本地，回传时按它比对。')
  }

  async function openReturn(file: File | undefined) {
    if (!file) return
    try {
      const raw = JSON.parse(await file.text())
      const result = workspace.openReturn(raw)
      setFeedback(result.error ?? `已打开回传包，共 ${workspace.state().importSession?.pending.length ?? 0} 条待处理。`)
    } catch {
      setFeedback('文件不是有效的 JSON，请重新选择回传包。')
    }
  }

  return <main>
    <SectionHead title={meta.modules[1]} hint="筛选本批资料，发出译稿并按发包底稿收回传包，逐条合并。">
      {editable && <Button primary onClick={() => setEdited(emptyRecord(fields))}>新增记录</Button>}
    </SectionHead>

    <section className="panel transfer-panel">
      <h2>译稿发包与回传</h2>
      <div className="transfer-grid">
        <div>
          <p>勾选词条后导出回传包，包内含发包底稿；本地同时留存一份，供离线回传时比对。</p>
          <div className="actions action-row">
            <Button primary disabled={!editable || !picked.length} onClick={dispatch}>导出回传包（{picked.length}）</Button>
            <Button disabled={!editable} onClick={() => setPicked(visible.map(item => item.id))}>全选当前筛选</Button>
            <Button disabled={!editable || !picked.length} onClick={() => setPicked([])}>清空选择</Button>
          </div>
        </div>
        <div>
          <p>选择外包改回的回传包。同一分支两边各改一版会保留本地稿并在备注标明冲突；词槽对不上当前源文的合并稿同样不入库。</p>
          <label className="file-pick">
            <input type="file" accept="application/json,.json" disabled={!editable}
              onChange={event => { void openReturn(event.target.files?.[0]); event.target.value = '' }} />
            <span>{editable ? '选择回传包 JSON' : '请切换到录入员后再收回传包'}</span>
          </label>
        </div>
      </div>
      {feedback && <p className="feedback" role="alert">{feedback}</p>}
    </section>

    {importSession && <ImportPanel session={importSession} editable={editable}
      onOpenFile={raw => { const result = workspace.openReturn(raw); setFeedback(result.error ?? '已切换回传包，已入库词条不会被覆盖。'); return result.error }}
      onImport={limit => workspace.importNext(limit)}
      onCancel={() => workspace.cancelImport()} />}

    <DispatchPanel records={dispatches} />

    <section className="panel">
      <div className="filters">
        <label className="field"><span>搜索记录</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="名称、分组、备注或字段值" /></label>
        <label className="field"><span>分组</span><select value={group} onChange={event => setGroup(event.target.value)}><option value="">全部分组</option>
          {groupNames(items).map(name => <option key={name}>{name}</option>)}</select></label>
        <small>{visible.length} / {items.length} 条</small>
      </div>
      <fieldset className="checklist dispatch-checklist"><legend>发包选择</legend>
        {visible.map(item => <label key={item.id}>
          <input type="checkbox" checked={picked.includes(item.id)} disabled={!editable} onChange={() => toggle(item.id)} />
          {item.name} <small>{item.id}{item.note.includes('【回传冲突】') ? ' · 冲突待处理' : ''}</small>
        </label>)}
      </fieldset>
      <RecordTable items={visible} fields={fields} editable={editable} onEdit={setEdited} />
    </section>
    {edited && editable && <RecordEditor source={edited} onSave={workspace.save} onRemove={workspace.remove} onClose={() => setEdited(undefined)} />}
  </main>
}
