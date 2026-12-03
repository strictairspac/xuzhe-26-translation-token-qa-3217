// 手动工作流演练（node 直接运行）：发包 → 本地改稿 → 回传合并 → 中断续传 → 重试保护。
const memory = new Map()
globalThis.localStorage = {
  getItem: key => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
  clear: () => memory.clear(),
}
const { createWorkspace } = await import('../dist-test/core/state.js')

const ws = createWorkspace()
const state0 = ws.state()
console.log('初始词条数:', state0.items.length, '| 身份:', state0.role)

// 1. 选前 4 条发包
const ids = state0.items.slice(0, 4).map(item => item.id)
const dispatch = ws.dispatch(ids)
console.log('\n[发包] 编号:', dispatch.package.packageId.slice(0, 8), '| 词条:', dispatch.package.entries.length, '| 底稿已留存:', ws.state().dispatches.length === 1)

// 2. 本地修改 E14-01（无分支 ICU，单分支正文）
const e01 = ws.state().items.find(i => i.id === 'E14-01')
ws.save({ ...e01, values: { ...e01.values, target: '【本地版】风口泊位确认 {pilot} 于 {time, time, short} 签到。' } })

// 3. 构造外包回传：
//    E14-01 回传也改正文（同分支两版 → 冲突）
//    E14-02 回传补回 receiver（本地没改 → 直接采用），词槽应合格
//    E14-03 本地改 other、回传改 =0（不同分支 → 合并，两边都保留）
//    E14-04 回传改 engineer/other（本地没改 → 采用）
const e03 = ws.state().items.find(i => i.id === 'E14-03')
const e03Baseline = e03.values.target
const e03Local = e03Baseline.replace('交付给{owner} #箱', '本地改 other：为 {owner} 交付 # 箱')
ws.save({ ...e03, values: { ...e03.values, target: e03Local } })

const e04Local = ws.state().items.find(i => i.id === 'E14-04')
const e04Return = e04Local.values.target.replace('{tool}旁有#件工具', '【外包】{tool} 旁边放着 # 件工具')

const returnPkg = {
  kind: 'translation-return',
  packageId: dispatch.package.packageId,
  entries: [
    { id: 'E14-01', target: '【外包版】泊位确认 {pilot} 时间 {time, time, short}' },
    { id: 'E14-02', target: '把信件{letter}交给{receiver}，送到{pier}。' },
    { id: 'E14-03', target: e03Baseline.replace('没有可交付的货箱', '【外包 =0】无货可交') },
    { id: 'E14-04', target: e04Return },
  ],
  baseline: dispatch.package.baseline,
}
ws.openReturn(returnPkg)
console.log('[打开回传] 待处理:', ws.state().importSession.pending.length)

// 4. 中断：只处理 2 条就停
ws.importNext(1)
ws.importNext(1)
console.log('[中断] 已处理:', ws.state().importSession.done.length, '| 剩余:', ws.state().importSession.pending.length)

// 5. 重新加载（模拟刷新/重开页面），接着处理
const resumed = createWorkspace()
console.log('[恢复] 剩余:', resumed.state().importSession.pending.length)
resumed.importNext() // 全部处理完
const session = resumed.state().importSession
console.log('[续传完成] 结果:')
for (const entry of session.done) console.log('  ', entry.id, '→', entry.status, '|', entry.detail)

console.log('\n[词条核对]')
const s = resumed.state()
console.log('E14-01 译文（应保留本地版）:', s.items.find(i => i.id === 'E14-01').values.target.startsWith('【本地版】'))
console.log('E14-01 备注含冲突标记:', s.items.find(i => i.id === 'E14-01').note.includes('【回传冲突】'))
console.log('E14-02 已采用回传:', s.items.find(i => i.id === 'E14-02').values.target.includes('{receiver}'))
const e03Final = s.items.find(i => i.id === 'E14-03').values.target
console.log('E14-03 含本地 other 改动:', e03Final.includes('本地改 other'))
console.log('E14-03 含外包 =0 改动:', e03Final.includes('【外包 =0】'))
const e04Final = s.items.find(i => i.id === 'E14-04').values.target
console.log('E14-04 含外包 other 改动:', e04Final.includes('【外包】'))

// 6. 重试同一回传包：已入库的后来改动不能被覆盖
resumed.openReturn(returnPkg)
resumed.importNext()
const retry = resumed.state().importSession
console.log('\n[重试同包] 各条结果:', retry.done.map(e => `${e.id}:${e.status}`).join(' '))
console.log('E14-02 未被重复改动:', resumed.state().items.find(i => i.id === 'E14-02').values.target === '把信件{letter}交给{receiver}，送到{pier}。')
console.log('E14-01 仍是本地版:', resumed.state().items.find(i => i.id === 'E14-01').values.target.startsWith('【本地版】'))
