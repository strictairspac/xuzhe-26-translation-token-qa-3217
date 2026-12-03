import test from 'node:test'
import assert from 'node:assert/strict'
import { planMerge, parseReturnPackage, buildDispatchPackage } from '../dist-test/core/dispatch.js'
import { checkTargetSlots } from '../dist-test/core/slots.js'
import { extractBranches } from '../dist-test/domain/branches.js'

const ICU = 'ICU MessageFormat'
const PRINTF = 'printf'

test('同词条改不同分支：分支级合并，两边改动都保留', () => {
  const baseline = '{role, select, engineer {{tools, plural, one {Tool {tool}} other {# tools beside {tool}}}} other {See {guide}.}}'
  const local = '{role, select, engineer {{tools, plural, one {工具 {tool}} other {# tools beside {tool}}}} other {See {guide}.}}'
  const returned = '{role, select, engineer {{tools, plural, one {Tool {tool}} other {{tool}旁有#件工具}}} other {See {guide}.}}'
  const plan = planMerge(local, returned, baseline, ICU)
  assert.equal(plan.outcome, 'merged')
  if (plan.outcome === 'merged') {
    assert.match(plan.mergedTarget, /工具 \{tool\}/)
    assert.match(plan.mergedTarget, /\{tool\}旁有#件工具/)
    assert.ok(plan.mergedTarget.includes('See {guide}.'))
  }
})

test('同一分支改出两版：留本地稿并标明冲突', () => {
  const baseline = '{count, plural, one {One crate for {owner}} other {# crates for {owner}}}'
  const local = '{count, plural, one {为{owner}准备一箱} other {# crates for {owner}}}'
  const returned = '{count, plural, one {一箱属于{owner}} other {# crates for {owner}}}'
  const plan = planMerge(local, returned, baseline, ICU)
  assert.equal(plan.outcome, 'conflict')
  assert.match(plan.detail, /one/)
})

test('同一分支两边改成相同内容：不视为冲突', () => {
  const baseline = '{count, plural, one {One} other {# many}}'
  const same = '{count, plural, one {一} other {# many}}'
  const plan = planMerge(same, same, baseline, ICU)
  assert.equal(plan.outcome, 'skipped')
})

test('本地未改：直接采用回传稿', () => {
  const baseline = 'Carry letter {letter} to {receiver}.'
  const returned = '把信件{letter}交给{receiver}。'
  const plan = planMerge(baseline, returned, baseline, ICU)
  assert.equal(plan.outcome, 'merged')
  if (plan.outcome === 'merged') assert.equal(plan.mergedTarget, returned)
})

test('回传稿仍是底稿、本地已改：保留本地', () => {
  const baseline = 'Round %1$d of %2$d.'
  const local = '第%1$d轮，共%2$d轮。'
  const plan = planMerge(local, baseline, baseline, PRINTF)
  assert.equal(plan.outcome, 'skipped')
})

test('回传稿与本地稿一致：跳过', () => {
  const text = '风向%3$s。'
  const plan = planMerge(text, text, 'Round %1$d.', PRINTF)
  assert.equal(plan.outcome, 'skipped')
})

test('printf 同分支各改一版（无分支结构）：冲突', () => {
  const baseline = 'Round %1$d of %2$d. Wind %3$s.'
  const local = '风向%3$s。第%1$d轮，共%2$d轮。'
  const returned = '第%1$d轮 / %2$d轮，风%3$s'
  const plan = planMerge(local, returned, baseline, PRINTF)
  assert.equal(plan.outcome, 'conflict')
})

test('分支结构增删不一致：冲突', () => {
  const baseline = '{state, select, open {View {entry}} other {Close {entry}}}'
  const local = '{state, select, open {查阅 {entry}} other {Close {entry}}}'
  const returned = '{state, select, open {View {entry}} closed {关 {entry}} other {Close {entry}}}'
  const plan = planMerge(local, returned, baseline, ICU)
  assert.equal(plan.outcome, 'conflict')
  assert.match(plan.detail, /分支结构/)
})

test('缺少发包底稿：冲突并保留本地', () => {
  const plan = planMerge('本地稿', '回传稿', undefined, ICU)
  assert.equal(plan.outcome, 'conflict')
})

test('词槽核对：丢参数的合并稿判为不符', () => {
  const source = 'Carry letter {letter} to {receiver} at {pier}.'
  const target = '把信件{letter}送到{pier}。'
  const check = checkTargetSlots(source, target, ICU)
  assert.equal(check.ok, false)
  assert.match(check.detail, /receiver/)
})

test('词槽核对：printf 类型变化判为不符', () => {
  const source = 'Round %1$d of %2$d. Wind %3$s.'
  const target = '风向%3$s。第%1$d轮，共%2$s轮。'
  const check = checkTargetSlots(source, target, PRINTF)
  assert.equal(check.ok, false)
})

test('词槽核对：合格稿通过', () => {
  const source = 'Gale berth confirms {pilot} at {time, time, short}.'
  const target = '风口泊位已确认{pilot}于{time, time, short}签到。'
  const check = checkTargetSlots(source, target, ICU)
  assert.equal(check.ok, true)
})

test('词槽核对：语法错误判为不符', () => {
  const check = checkTargetSlots('{a} good', '{state, select, open {x}', ICU)
  assert.equal(check.ok, false)
})

test('回传包解析：包内底稿优先，同编号去重', () => {
  const pkg = {
    kind: 'translation-return', packageId: 'pkg-1', entries: [
      { id: 'A', target: 'a-new' }, { id: 'A', target: 'a-dup' }, { id: 'B', target: 'b-new' },
    ],
    baseline: [{ id: 'A', target: 'a-base' }, { id: 'B', target: 'b-base' }],
  }
  const parsed = parseReturnPackage(pkg, [])
  assert.equal(parsed.error, undefined)
  assert.equal(parsed.entries.length, 2)
  assert.equal(parsed.baseline.get('A'), 'a-base')
  assert.equal(parsed.hasEmbeddedBaseline, true)
})

test('回传包解析：无包内底稿时回退到本地发包记录', () => {
  const dispatch = { packageId: 'pkg-2', at: '2026-12-01', entryCount: 1, baseline: [{ id: 'A', target: 'local-base' }] }
  const parsed = parseReturnPackage({ kind: 'translation-return', packageId: 'pkg-2', entries: [{ id: 'A', target: 'a' }] }, [dispatch])
  assert.equal(parsed.baseline.get('A'), 'local-base')
  assert.equal(parsed.hasEmbeddedBaseline, false)
})

test('回传包解析：结构错误被拒绝', () => {
  assert.ok(parseReturnPackage({ kind: 'other' }, []).error)
  assert.ok(parseReturnPackage('nope', []).error)
  assert.ok(parseReturnPackage({ kind: 'translation-return', packageId: 'x', entries: [] }, []).error)
})

test('发包包含底稿且编号唯一', () => {
  const pkg = buildDispatchPackage([{ id: 'A', target: 't' }])
  assert.equal(pkg.kind, 'translation-dispatch')
  assert.ok(pkg.packageId.length > 8)
  assert.deepEqual(pkg.baseline, [{ id: 'A', target: 't' }])
  assert.notEqual(buildDispatchPackage([{ id: 'A', target: 't' }]).packageId, pkg.packageId)
})

test('分支提取：嵌套 select/plural 的路径与正文位置正确', () => {
  const text = '{role, select, engineer {{tools, plural, one {Tool {tool}} other {# tools}}} other {See {guide}.}}'
  const branches = extractBranches(text, ICU)
  const paths = branches.map(branch => branch.path)
  assert.deepEqual(paths.sort(), ['role:engineer/tools:one', 'role:engineer/tools:other', 'role:other'].sort())
  const one = branches.find(branch => branch.path === 'role:engineer/tools:one')
  assert.ok(one)
  assert.equal(text.slice(one.start, one.end), 'Tool {tool}')
  const other = branches.find(branch => branch.path === 'role:other')
  assert.ok(other)
  assert.equal(text.slice(other.start, other.end), 'See {guide}.')
})

test('分支提取：printf 与无分支 ICU 返回空', () => {
  assert.deepEqual(extractBranches('Round %1$d', PRINTF), [])
  assert.deepEqual(extractBranches('Hello {name}', ICU), [])
})

test('复数嵌套分支合并：精确值分支也可单独并入', () => {
  const baseline = '{count, plural, =0 {Nothing} one {One for {owner}} other {# for {owner}}}'
  const local = '{count, plural, =0 {空箱} one {One for {owner}} other {# for {owner}}}'
  const returned = '{count, plural, =0 {Nothing} one {一箱给{owner}} other {# for {owner}}}'
  const plan = planMerge(local, returned, baseline, ICU)
  assert.equal(plan.outcome, 'merged')
  if (plan.outcome === 'merged') {
    assert.match(plan.mergedTarget, /空箱/)
    assert.match(plan.mergedTarget, /一箱给\{owner\}/)
  }
})

test('重试保护：回传分支已并入合并稿后再次导入，跳过且不覆盖本地新改动', () => {
  const baseline = '{count, plural, =0 {Nothing} one {One} other {# many}}'
  // 首次合并：本地改 other，回传改 =0
  // 本地在合并稿基础上又改了 other（回传的 =0 内容仍逐字保留）
  const localLater = '{count, plural, =0 {外包零值} one {One} other {本地最新 many}}'
  const returnedAgain = '{count, plural, =0 {外包零值} one {One} other {# many}}'
  const plan = planMerge(localLater, returnedAgain, baseline, ICU)
  assert.equal(plan.outcome, 'skipped')
  assert.match(plan.detail, /已并入/)
})

test('重试保护不吞掉真正的同分支冲突（正文无分支结构）', () => {
  const baseline = 'Hello {name}'
  const local = '你好 {name}（本地）'
  const returned = '您好 {name}（外包）'
  const plan = planMerge(local, returned, baseline, ICU)
  assert.equal(plan.outcome, 'conflict')
})
