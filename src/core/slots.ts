import { checkArgs, parseMessage } from '../domain/parser'

export type SlotCheck = { ok: boolean; detail: string }

// 以当前源文为准核对译文中的词槽：语法必须可解析，参数签名与分支结构不得对不上。
// 简中允许复数字类并入 other，与演算页默认口径一致；printf 与 select 仍逐项核对。
export function checkTargetSlots(source: string, target: string, syntax: string): SlotCheck {
  const parsedSource = parseMessage(source, syntax)
  const parsedTarget = parseMessage(target, syntax)
  if (parsedSource.error) return { ok: false, detail: `当前源文无法解析（${parsedSource.error}），词槽无法核对。` }
  if (parsedTarget.error) return { ok: false, detail: `译文语法无法解析（${parsedTarget.error}），保留本地稿。` }
  const preservePlural = false
  const differences = checkArgs(parsedSource.args, parsedTarget.args, preservePlural)
  if (differences.length) return { ok: false, detail: '合并稿词槽对不上当前源文：' + differences.slice(0, 2).join('；') + '，保留本地稿。' }
  return { ok: true, detail: '词槽与当前源文一致。' }
}
