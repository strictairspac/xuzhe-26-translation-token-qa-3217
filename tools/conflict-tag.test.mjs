// 冲突标记幂等性测试：直接验证 state 层 markConflict 的对外行为。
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

test('冲突标记可重复更新且不堆叠，原始备注保留', () => {
  memory.clear()
  const ws = createWorkspace()
  const target = ws.state().items[0]
  const id = target.id
  const baseline = target.values.target

  // 第一次冲突
  ws.dispatch([id])
  ws.openReturn({
    kind: 'translation-return', packageId: ws.state().dispatches[0].packageId,
    entries: [{ id, target: '外包版 {pilot}' }],
    baseline: [{ id, target: baseline }],
  })
  ws.save({ ...target, values: { ...target.values, target: '本地版 {pilot}' }, note: '原始备注保留' })
  ws.importNext()
  const first = ws.state().items.find(item => item.id === id)
  assert.match(first.note, /^【回传冲突】/)
  assert.ok(first.note.endsWith('原始备注保留'))
  const tagCount1 = first.note.split('【回传冲突】').length - 1
  assert.equal(tagCount1, 1)

  // 再次导入同一冲突包：标签不堆叠
  ws.openReturn({
    kind: 'translation-return', packageId: ws.state().dispatches[0].packageId,
    entries: [{ id, target: '外包版 {pilot}' }],
    baseline: [{ id, target: baseline }],
  })
  ws.importNext()
  const second = ws.state().items.find(item => item.id === id)
  const tagCount2 = second.note.split('【回传冲突】').length - 1
  assert.equal(tagCount2, 1)
  assert.ok(second.note.endsWith('原始备注保留'))
})
