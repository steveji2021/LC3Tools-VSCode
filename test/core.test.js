'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { assemble } = require('../src/assembler')
const { encodeObject, decodeObject } = require('../src/object')
const { Machine } = require('../src/machine')

function setup(source, binary) {
  let output = ''
  const machine = new Machine(text => { output += text })
  machine.load(assemble(source, binary).records)
  const run = () => {
    for (let index = 0; index < 5000; index++) {
      const status = machine.step()
      if (status !== 'stepped') return status
    }
    assert.fail('Execution did not stop')
  }
  return { machine, run, output: () => output }
}

test('assembles two regions and writes the LC3Tools object stream', () => {
  const { records, symbols } = assemble('.ORIG x3000\nLEA R1, data\nBR START\nStart: HALT\nData .FILL Start\n.END\n.ORIG x4000\n.BLKW #2\n.END')
  assert.equal(symbols.get('DATA').address, 0x3003)
  assert.deepEqual(records.map(record => record.value), [0x3000, 0xe202, 0x0e00, 0xf025, 0x3002, 0x4000, 0, 0])
  const encoded = encodeObject([{ value: 0x3000, origin: true, text: '' }, { value: 0xf025, origin: false, text: 'HALT' }])
  assert.equal(encoded.toString('hex'), '1c3015c00101010030010000000025f0000400000048414c54')
  assert.deepEqual(decodeObject(encodeObject(records)), records.map(({ value, origin, text }) => ({ value, origin, text })))
  assert.throws(() => decodeObject(encoded.subarray(0, -1)), /Invalid object record/)
})

test('binary conversion honors comments and spacing and rejects incomplete words', () => {
  const { machine, run } = setup('0011 0000 0000 0000 ; origin\n1111 0000 0010 0101', true)
  assert.equal(machine.pc, 0x3000)
  assert.equal(run(), 'halted')
  assert.throws(() => assemble('0011', true), /16 binary digits/)
})

test('memory shows source for instructions and drops it when the word is overwritten', () => {
  const { machine } = setup([
    '.ORIG x3000', 'ST R0, TARGET', 'TARGET HALT ; original instruction',
    'VALUE .FILL xF025', 'TEXT .STRINGZ "A"', '.END'
  ].join('\n'))
  assert.equal(machine.instructionAt(0x3001), 'TARGET HALT')
  assert.equal(machine.instructionAt(0x3002), '')
  assert.equal(machine.instructionAt(0x3003), '')
  assert.equal(machine.instructionAt(0x3100), '')
  machine.editMemory(0x3001, 0xf025)
  assert.equal(machine.instructionAt(0x3001), 'TARGET HALT')
  machine.step()
  assert.equal(machine.peek(0x3001), 0)
  assert.equal(machine.instructionAt(0x3001), '')
  machine.editMemory(0x3001, 0xf025)
  assert.equal(machine.instructionAt(0x3001), '')
  machine.reset()
  assert.equal(machine.instructionAt(0x3001), 'TARGET HALT')
})

test('rejects duplicate labels, bad registers, out-of-range signed offsets and missing .END', () => {
  assert.throws(() => assemble('.ORIG x3000\nFoo HALT\nfoo HALT\n.END'), /Duplicate label/)
  assert.throws(() => assemble('.ORIG x3000\nADD R8,R0,#0\n.END'), /register/)
  assert.throws(() => assemble('.ORIG x3000\nBR #256\n.END'), /Signed 9-bit/)
  assert.throws(() => assemble('.ORIG x3000\nHALT'), /Missing .END/)
})

test('executes arithmetic, indirect load, stores, and subroutine return with mutable memory', () => {
  const { machine, run } = setup([
    '.ORIG x3000', 'LDI R0, POINTER', 'JSR UPDATE', 'STI R0, POINTER', 'HALT',
    'UPDATE ADD R0,R0,#-1', 'RET', 'POINTER .FILL x4000', '.END', '.ORIG x4000', '.FILL #10', '.END'
  ].join('\n'))
  machine.editMemory(0x4000, 17)
  machine.step()
  machine.step()
  assert.equal(machine.stack.length, 1)
  machine.step()
  machine.step()
  assert.equal(machine.stack.length, 0)
  assert.equal(run(), 'halted')
  assert.equal(machine.peek(0x4000), 16)
  machine.reset()
  assert.equal(machine.peek(0x4000), 10)
})

test('GETC blocks and resumes, PUTS supports semicolons, and PUTSP emits low then high byte', () => {
  const { machine, run, output } = setup([
    '.ORIG x3000', 'GETC', 'OUT', 'LEA R0, MSG', 'PUTS', 'LEA R0, PACKED', 'PUTSP', 'HALT',
    'MSG .STRINGZ "; ok\\n"', 'PACKED .FILL x4241', '.FILL x0043', '.FILL #0', '.END'
  ].join('\n'))
  assert.equal(run(), 'waiting')
  assert.equal(machine.stack.length, 1)
  machine.input('Z')
  assert.equal(run(), 'halted')
  assert.match(output(), /^Z; ok\nABC[\s\S]+Halting the LC-3/)
})

test('IN prompts and echoes and privilege violations dispatch through system vectors', () => {
  const echo = setup('.ORIG x3000\nIN\nHALT\n.END')
  assert.equal(echo.run(), 'waiting')
  assert.match(echo.output(), /Input a character> /)
  echo.machine.input('q')
  assert.equal(echo.run(), 'halted')
  assert.match(echo.output(), /> q/)
  const violation = setup('.ORIG x3000\nRTI\n.END')
  assert.equal(violation.run(), 'halted')
  assert.match(violation.output(), /Privilege violation/)
})

test('a user-supplied TRAP vector dispatches to an assembled supervisor handler', () => {
  const { machine } = setup([
    '.ORIG x3000', 'TRAP x26', 'HALT', '.END',
    '.ORIG x0026', '.FILL Handler', '.END', '.ORIG x0400', 'Handler ADD R2,R2,#4', 'RTI', '.END'
  ].join('\n'))
  machine.step()
  assert.equal(machine.pc, 0x400)
  machine.step()
  machine.step()
  assert.equal(machine.pc, 0x3001)
  assert.equal(machine.registers[2], 4)
  assert.equal(machine.peek(0xfffc), 0x8002)
})

test('less strict assembly reports deviations and still rejects invalid instructions', () => {
  const source = 'HALT\n.ORIG x13000\n1label HALT\n.ORIG x4000\n1label .FILL 1label'
  assert.throws(() => assemble(source), /Expected .ORIG/)
  const result = assemble(source, false, { lessStrict: true })
  assert.deepEqual(result.records.map(({ value }) => value), [0x3000, 0xf025, 0x4000, 0x4000])
  assert.deepEqual(result.warnings.map(({ line }) => line), [0, 1, 3, 4, 4])
  assert.throws(() => assemble('.ORIG x3000\nADD R9, R0, #0', false, { lessStrict: true }), /Expected register/)
})

test('ignore privileged mode permits LC-3 user-mode memory access while RTI still traps', () => {
  const { machine } = setup('.ORIG x3000\nLDI R0, KBSR_ADDR\nRTI\nKBSR_ADDR .FILL xFE00\n.END')
  machine.input('A')
  machine.step()
  assert.notEqual(machine.pc, 0x3001)
  machine.ignorePrivilegedMode = true
  machine.reset()
  machine.input('A')
  machine.step()
  assert.equal(machine.pc, 0x3001)
  assert.equal(machine.registers[0], 0x8000)
  machine.step()
  assert.notEqual(machine.pc, 0x3002)
})
