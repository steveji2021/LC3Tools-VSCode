'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { assemble, scan, mnemonics } = require('./assembler')
const { records: system, symbols } = assemble(readFileSync(join(__dirname, 'system.asm'), 'utf8'))
const readChar = symbols.get('READCHAR').address
const badTrap = symbols.get('BADTRAP').address
const word = value => value & 0xffff
const sx = (value, bits) => (value << (32 - bits)) >> (32 - bits)
const hex = value => 'x' + word(value).toString(16).toUpperCase().padStart(4, '0')
const KBSR = 0xfe00, KBDR = 0xfe02, DSR = 0xfe04, DDR = 0xfe06, PSR = 0xfffc, MCR = 0xfffe
const accessFault = Symbol('access violation')
const instructionOps = new Set(mnemonics)

class Machine {
  constructor(print) {
    this.print = print
    this.memory = new Uint16Array(65536)
    this.registers = new Uint16Array(8)
    this.breakpoints = new Set()
    this.ignorePrivilegedMode = false
    this.records = []
    this.reset()
  }

  load(records) {
    this.records = records
    this.breakpoints.clear()
    this.reset()
  }

  reset(randomize = false) {
    this.memory.fill(0)
    this.registers.fill(0)
    if (randomize) {
      for (let address = 0x3000; address < 0xfe00; address++) this.memory[address] = Math.random() * 65536
      for (let index = 0; index < 8; index++) this.registers[index] = Math.random() * 65536
    }
    this.instructions = new Map()
    this.memory.fill(badTrap, 0, 256)
    this.install(system)
    this.pc = this.install(this.records) ?? 0x3000
    this.memory[PSR] = this.pc >= 0x3000 ? 0x8002 : 2
    this.memory[MCR] = this.memory[DSR] = 0x8000
    this.supervisorStack = 0x3000
    this.userStack = this.registers[6]
    if (!(this.memory[PSR] & 0x8000)) this.registers[6] = this.supervisorStack
    this.stack = []
    this.keys = []
    this.waiting = false
    this.executed = 0
  }

  install(records) {
    let start, address
    for (const record of records) {
      if (record.origin) {
        address = record.value
        start ??= address
      } else {
        this.memory[address] = record.value
        const text = record.text?.split(';')[0].trim() ?? ''
        if (instructionOps.has(scan(text).op)) this.instructions.set(address, { text, value: record.value })
        else this.instructions.delete(address)
        address++
      }
    }
    return start
  }

  get halted() { return !(this.memory[MCR] & 0x8000) }
  get priority() { return (this.memory[PSR] >> 8) & 7 }

  input(data) {
    for (const character of data) {
      if (this.keys.length >= 4096) break
      this.keys.push(character === '\r' ? 10 : character.codePointAt(0) & 0xff)
    }
  }

  peek(address) {
    if (address === KBSR) return (this.memory[KBSR] & 0x7fff) | (this.keys.length ? 0x8000 : 0)
    if (address === KBDR && this.keys.length) return this.keys[0]
    return this.memory[address]
  }

  checkAccess(address) {
    if (!this.ignorePrivilegedMode && (this.memory[PSR] & 0x8000) &&
        (address < 0x3000 || address >= 0xfe00)) throw accessFault
  }

  read(address) {
    address = word(address)
    this.checkAccess(address)
    if (address === KBDR && this.keys.length) this.memory[KBDR] = this.keys.shift()
    return address === KBDR ? this.memory[address] : this.peek(address)
  }

  write(address, value) {
    address = word(address)
    this.checkAccess(address)
    this.editMemory(address, value)
    if (address === DDR) this.print(String.fromCharCode(value & 255))
  }

  editMemory(address, value) {
    if (this.memory[address] !== word(value)) this.instructions.delete(address)
    if (address === PSR) this.setStatus(value)
    else this.memory[address] = value
  }

  instructionAt(address) {
    const instruction = this.instructions.get(address)
    return instruction?.value === this.peek(address) ? instruction.text : ''
  }

  setStatus(value) {
    if ((this.memory[PSR] ^ value) & 0x8000) {
      if (value & 0x8000) {
        this.supervisorStack = this.registers[6]
        this.registers[6] = this.userStack
      } else {
        this.userStack = this.registers[6]
        this.registers[6] = this.supervisorStack
      }
    }
    this.memory[PSR] = value
  }

  setResult(index, value) {
    value = word(value)
    this.registers[index] = value
    this.memory[PSR] = (this.memory[PSR] & ~7) | (value === 0 ? 2 : value & 0x8000 ? 4 : 1)
  }

  enterSystem(vector, priority, kind) {
    const status = this.memory[PSR]
    this.setStatus((status & 0x78ff) | (priority << 8))
    const sp = word(this.registers[6] - 2)
    this.registers[6] = sp
    this.memory[sp] = this.pc
    this.memory[word(sp + 1)] = status
    this.stack.push(kind)
    this.pc = this.memory[vector]
  }

  step() {
    if (this.halted) return 'halted'
    this.waiting = false
    const start = this.pc
    if (this.keys.length && (this.memory[KBSR] & 0x4000) && this.priority < 4) {
      this.enterSystem(0x180, 4, 'system')
      return 'stepped'
    }
    if (start === readChar && !(this.memory[PSR] & 0x8000) && !this.keys.length &&
        this.memory[start] === readCharWord) {
      this.waiting = true
      return 'waiting'
    }
    try {
      const instruction = this.read(start)
      this.pc = word(start + 1)
      this.execute(instruction, start)
      this.executed++
    } catch (error) {
      if (error !== accessFault) throw error
      this.pc = start
      this.enterSystem(0x102, this.priority, 'system')
    }
    return this.halted ? 'halted' : 'stepped'
  }

  execute(instruction, start) {
    const r = this.registers
    const a = (instruction >> 9) & 7, b = (instruction >> 6) & 7
    const relative = word(this.pc + sx(instruction, 9))
    const indexed = word(r[b] + sx(instruction, 6))
    const operand = instruction & 32 ? sx(instruction, 5) : r[instruction & 7]
    switch (instruction >>> 12) {
      case 0: if (a & this.memory[PSR]) this.pc = relative; break
      case 1: this.setResult(a, r[b] + operand); break
      case 2: this.setResult(a, this.read(relative)); break
      case 3: this.write(relative, r[a]); break
      case 4: {
        const target = instruction & 0x800 ? word(this.pc + sx(instruction, 11)) : r[b]
        r[7] = this.pc
        this.stack.push('call')
        this.pc = target
        break
      }
      case 5: this.setResult(a, r[b] & operand); break
      case 6: this.setResult(a, this.read(indexed)); break
      case 7: this.write(indexed, r[a]); break
      case 8:
        if (this.memory[PSR] & 0x8000) {
          this.pc = start
          this.enterSystem(0x100, this.priority, 'system')
        } else {
          this.pc = this.read(r[6])
          const status = this.read(r[6] + 1)
          r[6] += 2
          this.setStatus(status)
          if (this.stack.at(-1) === 'system') this.stack.pop()
        }
        break
      case 9: this.setResult(a, ~r[b]); break
      case 10: this.setResult(a, this.read(this.read(relative))); break
      case 11: this.write(this.read(relative), r[a]); break
      case 12:
        this.pc = r[b]
        if (b === 7 && this.stack.at(-1) === 'call') this.stack.pop()
        break
      case 13:
        this.pc = start
        this.enterSystem(0x101, this.priority, 'system')
        break
      case 14: r[a] = relative; break
      case 15: this.enterSystem(instruction & 255, this.priority, 'system'); break
    }
  }
}

const readCharWord = new Machine(() => {}).memory[readChar]

function disassemble(value) {
  const op = value >>> 12, a = (value >> 9) & 7, b = (value >> 6) & 7
  const signed = bits => '#' + sx(value, bits)
  const third = value & 32 ? signed(5) : 'R' + (value & 7)
  const pcOps = { 2: 'LD', 3: 'ST', 10: 'LDI', 11: 'STI', 14: 'LEA' }
  if (Object.hasOwn(pcOps, op)) return pcOps[op] + ' R' + a + ', ' + signed(9)
  switch (op) {
    case 0: return a ? 'BR' + (a & 4 ? 'n' : '') + (a & 2 ? 'z' : '') + (a & 1 ? 'p' : '') + ' ' + signed(9) : 'NOP'
    case 1:
    case 5: return (op === 1 ? 'ADD' : 'AND') + ' R' + a + ', R' + b + ', ' + third
    case 4: return value & 0x800 ? 'JSR ' + signed(11) : 'JSRR R' + b
    case 6:
    case 7: return (op === 6 ? 'LDR' : 'STR') + ' R' + a + ', R' + b + ', ' + signed(6)
    case 8: return 'RTI'
    case 9: return 'NOT R' + a + ', R' + b
    case 12: return b === 7 ? 'RET' : 'JMP R' + b
    case 15: return ['GETC', 'OUT', 'PUTS', 'IN', 'PUTSP', 'HALT'][(value & 255) - 0x20] ?? ('TRAP ' + hex(value & 255))
    default: return '.FILL ' + hex(value)
  }
}

module.exports = { Machine, disassemble, hex }
