export type ChoiceBranch = { path: string; body: string; start: number; end: number }

// 提取 ICU 消息中 select / plural / selectordinal 的各分支正文（含正文切片位置）。
// printf 或无分支结构返回空数组，调用方将整条消息视为单一分支。
export function extractBranches(text: string, syntax: string): ChoiceBranch[] {
  if (syntax !== 'ICU MessageFormat' || !text) return []
  const branches: ChoiceBranch[] = []
  let index = 0

  function skipSpaces() {
    while (index < text.length && /\s/.test(text[index])) index++
  }

  function scanBody(path: string[], nestedChoices = 0): number {
    let quoted = false
    while (index < text.length) {
      const char = text[index]
      if (quoted) {
        if (char === "'") {
          if (text[index + 1] === "'") { index += 2; continue }
          quoted = false
        }
        index++
        continue
      }
      if (char === "'") { quoted = true; index++; continue }
      if (char === '}') { index++; return nestedChoices }
      if (char !== '{') { index++; continue }
      nestedChoices = scanArgument(path, nestedChoices)
    }
    return nestedChoices
  }

  function scanArgument(path: string[], nestedChoices: number): number {
    index++ // 跳过起始花括号
    let name = ''
    while (index < text.length && /[\p{L}\p{N}_.-]/u.test(text[index])) name += text[index++]
    skipSpaces()
    let kind = ''
    if (text[index] === ',') {
      index++
      skipSpaces()
      while (index < text.length && /[a-z]/.test(text[index])) kind += text[index++]
    }
    if (kind !== 'select' && kind !== 'plural' && kind !== 'selectordinal') {
      while (index < text.length && text[index] !== '}') index++
      if (text[index] === '}') index++
      return nestedChoices
    }
    nestedChoices += 1
    skipSpaces()
    if (text[index] === ',') { index++; skipSpaces() }
    if (kind !== 'select' && text.startsWith('offset:', index)) {
      index += 7
      while (index < text.length && /\d/.test(text[index])) index++
      skipSpaces()
    }
    const choiceRe = kind === 'select'
      ? /^[\p{L}\p{N}_.-]+/u
      : /^(?:=-?\d+(?:\.\d+)?|zero|one|two|few|many|other)/
    while (index < text.length && text[index] !== '}') {
      skipSpaces()
      if (text[index] === '}') break
      const match = text.slice(index).match(choiceRe)
      if (!match) break
      const choice = match[0]
      index += choice.length
      skipSpaces()
      if (text[index] !== '{') break
      const bodyStart = index + 1
      index++ // 跳过分支起始花括号
      const nextPath = [...path, `${name}:${choice}`]
      const childChoices = scanBody(nextPath, 0) // 结束时 index 位于分支收括号之后
      const bodyEnd = index - 1
      // 只有不再嵌套选择结构的叶子分支才参与逐分支比对
      if (childChoices === 0) {
        branches.push({ path: nextPath.join('/'), body: text.slice(bodyStart, bodyEnd), start: bodyStart, end: bodyEnd })
      }
      skipSpaces()
    }
    while (index < text.length && text[index] !== '}') index++
    if (text[index] === '}') index++
    return nestedChoices
  }

  scanBody([])
  return branches
}

export function branchMap(branches: ChoiceBranch[]): Map<string, ChoiceBranch> {
  return new Map(branches.map(branch => [branch.path, branch]))
}
