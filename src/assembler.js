'use strict'

const traps = { GETC: 0x20, OUT: 0x21, PUTS: 0x22, IN: 0x23, PUTSP: 0x24, HALT: 0x25 }
const pcOps = { LD: 2, ST: 3, LDI: 10, STI: 11, LEA: 14 }
const baseOps = { LDR: 6, STR: 7 }
const directives = ['.ORIG', '.END', '.FILL', '.BLKW', '.STRINGZ']
const branches = ['BR', 'BRN', 'BRZ', 'BRP', 'BRNZ', 'BRNP', 'BRZP', 'BRNZP']
const mnemonics = ['ADD', 'AND', 'NOT', 'JMP', 'JSR', 'JSRR', 'RET', 'RTI', 'TRAP', 'NOP',
  ...Object.keys(pcOps), ...Object.keys(baseOps), ...Object.keys(traps), ...branches]
const operations = new Set([...directives, ...mnemonics])
const labelPattern = /^[A-Za-z_][A-Za-z0-9_]*$/
const lex = /"(?:\\.|[^"\\])*"|;.*$|,|[^\s,;"]+|"/g

class AssemblyError extends Error {
  constructor(line, message) {
    super(message)
    this.line = line
  }
}

function numberLiteral(token) {
  const match = /^([+-]?)(#|0?x|0?b)?([+-]?)([0-9a-f]+)$/i.exec(token ?? '')
  if (!match || (match[1] && match[3]) || (!match[2] && match[3])) return undefined
  const prefix = match[2]?.toLowerCase()
  const radix = prefix?.endsWith('x') ? 16 : prefix?.endsWith('b') ? 2 : 10
  const digits = match[4]
  if (radix === 10 && !/^\d+$/.test(digits) || radix === 2 && !/^[01]+$/.test(digits)) return undefined
  return (match[1] === '-' || match[3] === '-' ? -1 : 1) * Number.parseInt(digits, radix)
}

function tokenize(line) {
  return Array.from(line.matchAll(lex), match => ({ text: match[0], start: match.index }))
}

function scan(line, lessStrict = false) {
  const tokens = tokenize(line).map(token => token.text).filter(token => token !== ',' && !token.startsWith(';'))
  const first = tokens[0]
  let label
  if (first) {
    const candidate = first.replace(/:$/, '')
    const validLabel = labelPattern.test(candidate) || (lessStrict && /^\d+[A-Za-z_][A-Za-z0-9_]*$/.test(candidate))
    if (validLabel && !operations.has(candidate.toUpperCase()) &&
        numberLiteral(candidate) === undefined && !/^R[0-7]$/i.test(candidate)) {
      label = candidate
      tokens.shift()
    }
  }
  return { label, op: tokens.shift()?.toUpperCase(), args: tokens }
}

function assemble(source, binary = false, { lessStrict = false } = {}) {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/)
  const records = []
  const symbols = new Map()
  const warnings = []
  let line = 0
  const fail = message => { throw new AssemblyError(line, message) }
  const warn = (message, at = line) => warnings.push({ line: at, message })
  const record = (value, origin = false, text = lines[line]) => records.push({ value: value & 0xffff, origin, text, line })
  const limit = (value, min, max, name) => {
    if (!Number.isInteger(value) || value < min || value > max) fail(name + ' must be in ' + min + '…' + max)
    return value
  }
  if (binary) {
    for (line = 0; line < lines.length; line++) {
      const bits = lines[line].split(';')[0].replace(/\s/g, '')
      if (!bits) continue
      if (!/^[01]{16}$/.test(bits)) fail('Expected exactly 16 binary digits')
      if (records.length && records[0].value + records.length > 0x10000) fail('Program exceeds xFFFF')
      record(Number.parseInt(bits, 2), records.length === 0, bits)
    }
    if (!records.length) fail('Expected a 16-bit origin word')
    return { records, symbols, warnings }
  }

  const statements = lines.map(text => scan(text, lessStrict))
  let address
  let pending = []
  let foundOrigin = false
  for (line = 0; line < statements.length; line++) {
    const statement = statements[line]
    const { label, op, args } = statement
    if (!label && !op) continue
    if (label) pending.push({ label, line })
    if (!op) continue
    if (!operations.has(op)) {
      if (!lessStrict || !op.startsWith('.')) fail('Unknown instruction or directive ' + op)
      warn('Ignoring unknown directive ' + op)
      statement.op = undefined
      continue
    }
    if (op === '.ORIG') {
      if (address !== undefined) {
        if (!lessStrict) fail('Close the previous region with .END')
        warn('Starting a new .ORIG region without .END')
      }
      expect(args, 1, fail)
      const origin = numberLiteral(args[0])
      if (lessStrict && Number.isSafeInteger(origin) && (origin < 0 || origin > 65535)) {
        warn('Truncating .ORIG to a 16-bit address')
        address = origin & 0xffff
      } else {
        address = limit(origin, 0, 65535, 'Origin')
      }
      foundOrigin = true
    } else if (address === undefined) {
      if (!lessStrict) fail('Expected .ORIG before ' + op)
      warn('Ignoring statement outside a .ORIG region')
      statement.op = undefined
      pending = []
      continue
    }
    for (const definition of pending) {
      const key = definition.label.toUpperCase()
      if (symbols.has(key)) {
        if (!lessStrict) throw new AssemblyError(definition.line, 'Duplicate label ' + definition.label)
        warn('Redefining label ' + definition.label, definition.line)
      }
      if (address > 65535) throw new AssemblyError(definition.line, 'Label address exceeds xFFFF')
      symbols.set(key, { ...definition, address })
    }
    pending = []
    statement.address = address
    if (op === '.END') {
      expect(args, 0, fail)
      address = undefined
    } else if (op === '.BLKW') {
      expect(args, 1, fail)
      statement.count = limit(numberLiteral(args[0]), 0, 65535, 'Block size')
      address += statement.count
    } else if (op === '.STRINGZ') {
      expect(args, 1, fail)
      if (!/^"(?:\\.|[^"\\])*"$/.test(args[0])) fail('Expected a double-quoted string')
      const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', '"': '"', '\\': '\\' }
      const string = args[0].slice(1, -1).replace(/\\(.)/g, (_, character) => {
        if (!Object.hasOwn(escapes, character)) fail('Unknown escape \\' + character)
        return escapes[character]
      })
      statement.bytes = Buffer.from(string, 'utf8')
      address += statement.bytes.length + 1
    } else if (op !== '.ORIG') {
      address++
    }
    if (address > 0x10000) fail('Program exceeds xFFFF')
  }
  line = Math.max(0, lines.length - 1)
  if (!foundOrigin) fail('Missing .ORIG')
  if (address !== undefined) {
    if (!lessStrict) fail('Missing .END')
    warn('Missing .END')
  }
  if (pending.length) throw new AssemblyError(pending[0].line, 'Label has no address')

  for (line = 0; line < statements.length; line++) {
    const { op, args, address, count, bytes } = statements[line]
    if (!op || op === '.END') continue
    if (op === '.ORIG') record(address, true)
    else if (op === '.BLKW') {
      for (let index = 0; index < count; index++) record(0)
    } else if (op === '.STRINGZ') {
      for (const byte of bytes) record(byte, false, String.fromCharCode(byte))
      record(0)
    } else {
      record(encode(op, args, address, symbols, limit, fail))
    }
  }
  return { records, symbols, warnings }
}

function expect(args, count, fail) {
  if (args.length !== count) fail('Expected ' + count + (count === 1 ? ' operand' : ' operands'))
}

function encode(op, args, address, symbols, limit, fail) {
  const operands = count => expect(args, count, fail)
  const reg = index => {
    if (!/^R[0-7]$/i.test(args[index])) fail('Expected register R0…R7, got ' + args[index])
    return Number(args[index][1])
  }
  const symbol = token => {
    const entry = symbols.get(token.toUpperCase())
    if (!entry) fail('Unknown label ' + token)
    return entry.address
  }
  const unsigned = (token, bits) => limit(numberLiteral(token), 0, (1 << bits) - 1, 'Unsigned ' + bits + '-bit value')
  const signed = (token, bits, pcRelative = false) => {
    let value = numberLiteral(token)
    if (value === undefined && pcRelative) {
      value = ((symbol(token) - address - 1 + 0x8000) & 0xffff) - 0x8000
    }
    const range = 1 << (bits - 1)
    return limit(value, -range, range - 1, 'Signed ' + bits + '-bit value') & (2 * range - 1)
  }
  if (op === '.FILL') {
    operands(1)
    return limit(numberLiteral(args[0]) ?? symbol(args[0]), -32768, 65535, 'Word')
  }
  if (op in traps) { operands(0); return 0xf000 | traps[op] }
  if (op === 'TRAP') { operands(1); return 0xf000 | unsigned(args[0], 8) }
  if (op === 'NOP') { operands(0); return 0 }
  if (op === 'RET' || op === 'RTI') { operands(0); return op === 'RET' ? 0xc1c0 : 0x8000 }
  if (op === 'JMP' || op === 'JSRR') { operands(1); return (op === 'JMP' ? 0xc000 : 0x4000) | reg(0) << 6 }
  if (op === 'JSR') { operands(1); return 0x4800 | signed(args[0], 11, true) }
  if (op.startsWith('BR')) {
    operands(1)
    const mask = op === 'BR' ? 7 : (op.includes('N') ? 4 : 0) | (op.includes('Z') ? 2 : 0) | (op.includes('P') ? 1 : 0)
    return mask << 9 | signed(args[0], 9, true)
  }
  if (Object.hasOwn(pcOps, op)) { operands(2); return pcOps[op] << 12 | reg(0) << 9 | signed(args[1], 9, true) }
  if (Object.hasOwn(baseOps, op)) { operands(3); return baseOps[op] << 12 | reg(0) << 9 | reg(1) << 6 | signed(args[2], 6) }
  if (op === 'NOT') { operands(2); return 0x903f | reg(0) << 9 | reg(1) << 6 }
  operands(3)
  const third = /^R[0-7]$/i.test(args[2]) ? reg(2) : 32 | signed(args[2], 5)
  return (op === 'ADD' ? 0x1000 : 0x5000) | reg(0) << 9 | reg(1) << 6 | third
}

module.exports = { assemble, AssemblyError, scan, tokenize, numberLiteral, mnemonics, directives }
