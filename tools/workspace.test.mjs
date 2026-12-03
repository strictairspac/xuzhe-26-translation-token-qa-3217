// 状态层集成测试：在内存中垫片 localStorage / crypto，验证断点续传与重试保护。
import test from 'node:test'
import assert from 'node:assert/strict'

const memory = new Map()
globalThis.localStorage = {
  getItem: key => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
  clear: () => memory.clear(),
}

const { createWorkspace } = await import('../dist-test/core/state.js')
const { seedRecords } = await import('../dist-test/domain/records.js')

function freshWorkspace() {
  memory.clear()
  return createWorkspace()
}

function find(ws, id) {
  return ws.state().items.find(item => item.id === id)
}

test('集成：中断后继续处理，同包合格词条照常入库', () => {
  const ws = freshWorkspace()
  const ids = seedRecords.slice(0, 3).map(item => item.id)
  const dispatch = ws.dispatch(ids)
  assert.ok(dispatch.package)

  // 本地只改第二条的译文（与回传改不同分支）
  const second = find(ws, ids[1])
  const localEdited = { ...second, values: { ...second.values, target: '本地修订：把信件{letter}送到{pier}（本地加注）。' } }
  ws.save(localEdited)

  // 构造回传包：第一条直接改、第二条改不同分支、第三条词槽对不上当前源文
  const first = find(ws, ids[0])
  const third = find(ws, ids[2])
  const returnPkg = {
    kind: 'translation-return',
    packageId: dispatch.package.packageId,
    entries: [
      { id: ids[0], target: '回传改的签到译文{pilot}于{time, time, short}。' },
      { id: ids[1], target: '把信件{letter}交给{receiver}，送到{pier}。' },
      { id: ids[2], target: '丢了参数的译文 {owner}' },
    ],
    baseline: dispatch.package.baseline,
  }

  const opened = ws.openReturn(returnPkg)
  assert.equal(opened.error, undefined)
  assert.equal(ws.state().importSession.pending.length, 3)

  // 逐条处理：第一条入库
  ws.importNext(1)
  assert.equal(ws.state().importSession.pending.length, 2)
  assert.equal(ws.state().importSession.done[0].status, 'merged')
  assert.equal(find(ws, ids[0]).values.target, '回传改的签到译文{pilot}于{time, time, short}。')

  // 模拟中断：新建 workspace 实例从 localStorage 恢复，进度仍在
  const resumed = createWorkspace()
  assert.equal(resumed.state().importSession.pending.length, 2)
  resumed.importNext(1)
  resumed.importNext(1)
  const session = resumed.state().importSession
  assert.equal(session.pending.length, 0)
  const statuses = Object.fromEntries(session.done.map(entry => [entry.id, entry.status]))
  assert.equal(statuses[ids[0]], 'merged')
  assert.equal(statuses[ids[2]], 'slot-mismatch')

  // 第三条保留本地稿，并在备注标明
  assert.equal(find(resumed, ids[2]).values.target, third.values.target)
  assert.match(find(resumed, ids[2]).note, /【回传冲突】/)
})

test('集成：重试同一回传包不覆盖已入库词条后来补的改动', () => {
  const ws = freshWorkspace()
  const id = seedRecords[0].id
  const dispatch = ws.dispatch([id])
  const baselineTarget = find(ws, id).values.target
  const returned = '回传第一版译文 {pilot} {time, time, short}'

  ws.openReturn({ kind: 'translation-return', packageId: dispatch.package.packageId, entries: [{ id, target: returned }], baseline: [{ id, target: baselineTarget }] })
  ws.importNext()
  assert.equal(find(ws, id).values.target, returned)

  // 导入后本地又补了改动
  const later = { ...find(ws, id), values: { ...find(ws, id).values, target: '本地后来补的最终译文 {pilot} {time, time, short}' } }
  ws.save(later)

  // 重试同一个回传包：不能覆盖本地后来补的改动
  const retry = ws.openReturn({ kind: 'translation-return', packageId: dispatch.package.packageId, entries: [{ id, target: returned }], baseline: [{ id, target: baselineTarget }] })
  assert.equal(retry.error, undefined)
  ws.importNext()
  assert.equal(find(ws, id).values.target, '本地后来补的最终译文 {pilot} {time, time, short}')
  const result = ws.state().importSession.done[0]
  assert.ok(['skipped', 'conflict'].includes(result.status))
})

test('集成：同分支两版冲突保留本地稿并标明，同包其他词条照常入库', () => {
  const ws = freshWorkspace()
  const ids = seedRecords.slice(0, 2).map(item => item.id)
  const dispatch = ws.dispatch(ids)
  const conflictId = ids[0]
  const okId = ids[1]
  const baselineConflict = find(ws, conflictId).values.target
  const baselineOk = find(ws, okId).values.target

  // 本地改第一条（无分支 ICU 视为正文单分支）
  ws.save({ ...find(ws, conflictId), values: { ...find(ws, conflictId).values, target: '本地版签到 {pilot} {time, time, short}' } })

  ws.openReturn({
    kind: 'translation-return', packageId: dispatch.package.packageId,
    entries: [
      { id: conflictId, target: '回传版签到 {pilot} {time, time, short}' },
      { id: okId, target: baselineOk },
    ],
    baseline: [
      { id: conflictId, target: baselineConflict },
      { id: okId, target: baselineOk },
    ],
  })
  ws.importNext()
  const done = ws.state().importSession.done
  const byId = Object.fromEntries(done.map(entry => [entry.id, entry.status]))
  assert.equal(byId[conflictId], 'conflict')
  assert.equal(byId[okId], 'skipped')
  assert.equal(find(ws, conflictId).values.target, '本地版签到 {pilot} {time, time, short}')
  assert.match(find(ws, conflictId).note, /【回传冲突】.*同一分支/)
})
