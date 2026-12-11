'use strict'

const { directives, mnemonics, scan, tokenize } = require('./assembler')

const instructions = new Set(mnemonics)
const commands = new Set([...mnemonics, ...directives])
const registers = Array.from({ length: 8 }, (_, index) => 'R' + index)
const signature = {}
for (const op of ['LD', 'LDI', 'LEA', 'ST', 'STI']) signature[op] = ['register', 'offset']
for (const op of ['LDR', 'STR']) signature[op] = ['register', 'register', 'number']
for (const op of ['ADD', 'AND']) signature[op] = ['register', 'register', 'registerOrNumber']
for (const op of ['JMP', 'JSRR']) signature[op] = ['register']
for (const op of mnemonics.filter(name => name.startsWith('BR') || name === 'JSR')) signature[op] = ['offset']
Object.assign(signature, {
  NOT: ['register', 'register'], TRAP: ['trap'], '.ORIG': ['origin'],
  '.FILL': ['offset'], '.BLKW': ['size'], '.STRINGZ': ['string']
})
const immediates = ['#0', '#1', '#-1']
const trapVectors = ['GETC', 'OUT', 'PUTS', 'IN', 'PUTSP', 'HALT'].map((name, index) => ({
  label: 'x' + (32 + index).toString(16), kind: 'value', detail: name
}))
const items = (labels, kind) => labels.map(label => ({ label, kind }))

function completionContext(line, column, lessStrict) {
  const tokens = tokenize(line)
  for (const { text, start } of tokens) {
    if (start > column) break
    if (text.startsWith(';') || text === '"' || (text.startsWith('"') && column < start + text.length)) return
  }
  const current = tokens.find(({ text, start }) => text !== ',' && !text.startsWith('"') &&
    !text.endsWith(':') && start <= column && start + text.length >= column)
  if (current?.text.includes(':')) return
  const start = current?.start ?? column
  const end = current ? start + current.text.length : column
  const { op, args } = scan(line.slice(0, start), lessStrict)
  return { start, end, op, argument: args.length }
}

function completionItems(context, labels = () => []) {
  if (!context) return []
  if (!context.op) return [...items(mnemonics, 'instruction'), ...items(directives, 'directive')]
  const type = Object.hasOwn(signature, context.op) ? signature[context.op][context.argument] : undefined
  switch (type) {
    case 'register': return items(registers, 'register')
    case 'registerOrNumber': return [...items(registers, 'register'), ...items(immediates, 'value')]
    case 'offset': return [...items(labels(), 'label'), ...items(immediates, 'value')]
    case 'number': return items(immediates, 'value')
    case 'size': return items(['#1'], 'value')
    case 'origin': return items(['x3000'], 'value')
    case 'string': return [{ label: '""', kind: 'value', snippet: '"$0"' }]
    case 'trap': return trapVectors
    default: return []
  }
}

function formatLines(lines, { tabSize = 4, lessStrict = false } = {}) {
  const statements = lines.map(line => {
    const { label, op, args } = scan(line, lessStrict)
    const tokens = tokenize(line)
    if ((!label && !op) || (op && !commands.has(op)) || tokens.some(token => token.text === '"')) return
    return { label: label ? tokens[0].text : '', op, args, comment: tokens.find(token => token.text.startsWith(';'))?.text }
  })
  const indent = Number.isInteger(tabSize) && tabSize > 0 ? tabSize : 4
  let labelWidth = indent
  for (const statement of statements) {
    if (statement?.label) labelWidth = Math.max(labelWidth, Math.min(24, statement.label.length + 2))
  }
  labelWidth = Math.ceil(labelWidth / indent) * indent
  return lines.map((line, index) => {
    const statement = statements[index]
    if (!statement) return line
    const { label, op, args, comment } = statement
    let code = label
    if (op) {
      code = label.padEnd(Math.max(labelWidth, label.length + 2)) + op
      if (args.length) {
        const operands = instructions.has(op) ? args.map(arg => /^r[0-7]$/i.test(arg) ? arg.toUpperCase() : arg) : args
        code += ' '.repeat(Math.max(2, 9 - op.length)) + operands.join(', ')
      }
    }
    return comment ? code + '  ' + comment : code
  })
}

module.exports = { completionContext, completionItems, formatLines }
