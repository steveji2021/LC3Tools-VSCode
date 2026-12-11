'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { assemble } = require('../src/assembler')
const { completionContext, completionItems, formatLines } = require('../src/editor')

function suggestions(line, column = line.length) {
  return completionItems(completionContext(line, column), () => ['LOOP']).map(item => item.label)
}

test('instructions and directives are available after indentation or a label', () => {
  for (const line of ['  AD', 'LOOP: AD', 'LOOP  ', '  .STR']) {
    assert.ok(suggestions(line).includes('ADD'))
    assert.ok(suggestions(line).includes('.STRINGZ'))
  }
  assert.deepEqual(completionContext('LOOP: ADD', 7), { start: 6, end: 9, op: undefined, argument: 0 })
  assert.deepEqual(suggestions('LOOP:ADD'), [])
})

test('completion uses the opcode and operand index', () => {
  assert.deepEqual(suggestions('ADD R0, R'), ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'])
  assert.ok(suggestions('ADD R0,R1,#').includes('#-1'))
  assert.ok(suggestions('BRn LO').includes('LOOP'))
  assert.ok(suggestions('TRAP x2').includes('x25'))
  assert.ok(!suggestions('LDR R0, R1, ').includes('LOOP'))
  assert.deepEqual(suggestions('HALT '), [])
})

test('completion respects strings and comments', () => {
  assert.deepEqual(suggestions('HALT ; BR'), [])
  assert.deepEqual(suggestions('.STRINGZ "a; BR'), [])
  assert.deepEqual(suggestions('.STRINGZ "a\\\\b; BR"', 17), [])
  assert.deepEqual(suggestions('.STRINGZ '), ['""'])
})

test('formatting is idempotent and preserves assembled words, labels, comments and strings', () => {
  const lines = [
    ' .orig x3000',
    'Loop: add r0 r0 #-1; preserve  spaces',
    '   BRp Loop',
    '   halt',
    'Message .stringz "a; b, c \\"quoted\\""',
    ' .end',
    ''
  ]
  const formatted = formatLines(lines)
  assert.match(formatted[1], /^Loop: +ADD +R0, R0, #-1  ; preserve  spaces$/)
  assert.ok(formatted[4].endsWith('"a; b, c \\"quoted\\""'))
  assert.equal(formatted[1].indexOf('ADD'), formatted[2].indexOf('BRP'))
  assert.deepEqual(formatLines(formatted), formatted)
  assert.deepEqual(assemble(formatted.join('\n')).records.map(record => record.value),
    assemble(lines.join('\n')).records.map(record => record.value))
  assert.deepEqual(formatLines(['UNKNOWN?', '  ; comment', '.STRINGZ "unfinished']),
    ['UNKNOWN?', '  ; comment', '.STRINGZ "unfinished'])
})
