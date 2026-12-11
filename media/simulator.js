/* global acquireVsCodeApi */
'use strict'

const vscode = acquireVsCodeApi()
const rowHeight = 29
const memorySize = 65536
const registerNames = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'PC', 'PSR', 'MCR']
const windows = new Map()
const inputs = new Map()
const registers = document.querySelector('#registers')
const memory = document.querySelector('#memory')
const error = document.querySelector('#error')
let conditionCodes
let state
let nextId = 1

const hex = value => 'x' + value.toString(16).toUpperCase().padStart(4, '0')
const send = (type, fields = {}) => vscode.postMessage({ type, ...fields })

function element(tag, options = {}, parent) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(options)) {
    if (key.startsWith('aria-')) node.setAttribute(key, value)
    else node[key] = value
  }
  parent?.append(node)
  return node
}

function showError(text) {
  error.textContent = text
  error.hidden = !text
}

function editable(parent, id, label, submit) {
  const input = element('input', { type: 'text', 'aria-label': label, spellcheck: false, maxLength: 16 }, parent)
  inputs.set(id, input)
  input.addEventListener('input', () => {
    input.dataset.editing = 'true'
    input.removeAttribute('aria-invalid')
    showError('')
  })
  input.addEventListener('change', () => {
    delete input.dataset.editing
    submit(input.value, id)
  })
  input.addEventListener('blur', () => { delete input.dataset.editing })
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') input.blur()
    if (event.key === 'Escape') {
      input.value = input.defaultValue
      delete input.dataset.editing
      input.removeAttribute('aria-invalid')
      input.blur()
    }
  })
  return input
}

function displayValue(input, value, numberFormat) {
  const decimal = state?.numberView === 'unsigned' ? value : (value << 16) >> 16
  const text = numberFormat === 'decimal' ? String(decimal) : hex(value)
  input.defaultValue = text
  input.title = hex(value) + ' · ' + decimal
  if (!input.dataset.editing && !input.hasAttribute('aria-invalid')) input.value = text
  input.readOnly = Boolean(state?.running)
}

const registerInputs = registerNames.map(register => {
  const card = element('div', { className: 'register' }, registers)
  element('span', { textContent: register }, card)
  const inputs = [['HEX', 'hex'], ['DEC', 'decimal']].map(([caption, format]) => {
    const field = element('label', { className: 'register-field' }, card)
    element('span', { textContent: caption }, field)
    return editable(field, register + ':' + format, register + ' ' + format,
      (value, input) => send('register', { register, value, format, input }))
  })
  if (register === 'PSR') {
    const field = element('div', { className: 'register-field' }, card)
    element('span', { textContent: 'CC' }, field)
    conditionCodes = element('span', { className: 'condition-codes' }, field)
  }
  return inputs
})

function firstVisible(view) {
  // At fractional display scaling Chromium can land half a pixel before a row.
  return Math.min(memorySize - 1, Math.floor((view.viewport.scrollTop + 1) / rowHeight))
}

function addressValue(text) {
  const value = text.trim()
  if (/^#\d+$/.test(value)) return Number(value.slice(1))
  if (/^(?:0?x)?[0-9a-f]{1,4}$/i.test(value)) return Number.parseInt(value.replace(/^0?x/i, ''), 16)
}

function requestRows(view) {
  const first = firstVisible(view)
  const start = Math.max(0, first - 4)
  const count = Math.min(120, Math.ceil(view.viewport.clientHeight / rowHeight) + 9)
  if (start === view.start && count === view.count) return
  view.start = start
  view.count = count
  view.revision++
  send('window', { id: view.id, start, count, revision: view.revision })
  if (document.activeElement !== view.address) view.address.value = hex(first)
}

function moveTo(view, address) {
  view.viewport.scrollTop = address * rowHeight
  requestRows(view)
  view.address.value = hex(firstVisible(view))
}

function memoryButton(parent, label, pathData) {
  const button = element('button', {
    type: 'button', className: 'memory-icon-button', title: label, 'aria-label': label
  }, parent)
  const ns = 'http://www.w3.org/2000/svg'
  const icon = document.createElementNS(ns, 'svg')
  icon.setAttribute('viewBox', '0 0 16 16')
  icon.setAttribute('aria-hidden', 'true')
  icon.setAttribute('focusable', 'false')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', pathData)
  icon.append(path)
  button.append(icon)
  return button
}

function addWindow(primary = false) {
  const id = nextId++
  const card = element('section', { className: 'memory-table', 'aria-label': 'Memory table ' + id }, memory)
  const toolbar = element('form', { className: 'table-tools' }, card)
  const address = element('input', { type: 'text', value: 'x3000', spellcheck: false, 'aria-label': 'Memory table ' + id + ' address' }, toolbar)
  element('button', { type: 'submit', textContent: 'Go' }, toolbar)
  const jump = element('button', { type: 'button', textContent: 'PC', title: 'Jump to program counter' }, toolbar)
  const followLabel = element('label', { className: 'follow' }, toolbar)
  const follow = element('input', { type: 'checkbox' }, followLabel)
  element('span', { textContent: 'Follow PC' }, followLabel)
  const actions = element('div', { className: 'memory-actions' }, toolbar)
  const navigation = element('div', { className: 'memory-navigation' }, actions)
  const headings = element('div', { className: 'row column-labels' }, card)
  for (const [text, title, className] of [
    ['', 'Breakpoint', 'breakpoint'], ['', 'Program counter', 'pc-button'],
    ['Addr'], ['HEX'], ['DEC'], ['Instruction']
  ]) {
    element('span', { textContent: text, title: title ?? text, className: className ?? '' }, headings)
  }
  const viewport = element('div', { className: 'viewport', tabIndex: 0, 'aria-label': 'Scrollable memory addresses' }, card)
  const space = element('div', {}, viewport)
  space.style.height = memorySize * rowHeight + 'px'
  const rows = element('div', { className: 'rows' }, viewport)
  const view = { id, address, follow, viewport, rows, revision: 0, cells: new Map() }
  windows.set(id, view)
  const observer = new ResizeObserver(() => requestRows(view))
  observer.observe(viewport)
  viewport.addEventListener('scroll', () => requestRows(view), { passive: true })
  // Padding after xFFFF makes the final word reachable as the first row.
  const endPadding = new ResizeObserver(() => { space.style.height = (memorySize - 1) * rowHeight + viewport.clientHeight + 1 + 'px' })
  endPadding.observe(viewport)
  if (!primary) {
    const close = memoryButton(actions, 'Close memory table ' + id, 'M4 4l8 8M12 4l-8 8')
    close.addEventListener('click', () => {
      observer.disconnect()
      endPadding.disconnect()
      for (const cell of view.cells.values()) forgetRow(cell)
      windows.delete(id)
      card.remove()
      send('closeWindow', { id })
    })
  }
  toolbar.addEventListener('submit', event => {
    event.preventDefault()
    const target = addressValue(address.value)
    if (!Number.isInteger(target) || target > 65535) {
      address.setAttribute('aria-invalid', 'true')
      showError('Enter an address from x0000 through xFFFF.')
      return
    }
    address.removeAttribute('aria-invalid')
    showError('')
    follow.checked = false
    moveTo(view, target)
  })
  jump.addEventListener('click', () => moveTo(view, state?.pc ?? 0x3000))
  follow.addEventListener('change', () => { if (follow.checked) moveTo(view, state?.pc ?? 0x3000) })
  for (const [path, label, direction, page] of [
    ['M7 4l-4 4 4 4M13 4l-4 4 4 4', 'Previous memory page', -1, true],
    ['M10 4l-4 4 4 4', 'Back five addresses', -1, false],
    ['M6 4l4 4-4 4', 'Forward five addresses', 1, false],
    ['M3 4l4 4-4 4M9 4l4 4-4 4', 'Next memory page', 1, true]
  ]) {
    const button = memoryButton(navigation, label, path)
    button.addEventListener('click', () => {
      const distance = page ? Math.max(1, Math.floor(viewport.clientHeight / rowHeight)) : 5
      follow.checked = false
      moveTo(view, Math.max(0, Math.min(memorySize - 1, firstVisible(view) + direction * distance)))
    })
  }
  moveTo(view, primary ? (state?.pc ?? 0x3000) : chooseAddress())
}

function chooseAddress() {
  const used = new Set([...windows.values()].map(firstVisible))
  for (const start of [0x4000, 0x5000, 0x6000, 0x7000, 0xfe00, 0x0000]) if (!used.has(start)) return start
  return (0x4000 + windows.size * 0x100) & 0xffff
}

function createRow(view, address) {
  const row = element('div', { className: 'row' })
  const point = element('button', { className: 'breakpoint', type: 'button',
    'aria-label': 'Breakpoint at ' + hex(address) }, row)
  point.addEventListener('click', () => send('breakpoint', { address }))
  const location = element('button', { className: 'pc-button', type: 'button',
    'aria-label': 'Set the program counter to ' + hex(address) }, row)
  location.addEventListener('click', () => send('register', { register: 'PC', value: hex(address) }))
  const addressLabel = element('span', { textContent: hex(address) }, row)
  const values = ['hex', 'decimal'].map(format => {
    const id = view.id + ':' + address + ':' + format
    const input = editable(row, id, format + ' value at ' + hex(address),
      (value, input) => send('memory', { address, value, format, input }))
    return { id, input, format }
  })
  const text = element('span', { className: 'assembly' }, row)
  return { row, point, values, text, location, addressLabel }
}

function forgetRow(cell) {
  for (const { id } of cell.values) inputs.delete(id)
}

function showRows(view, rows) {
  const addresses = new Set(rows.map(row => row.address))
  for (const [address, cell] of view.cells) {
    if (!addresses.has(address)) {
      cell.row.remove()
      view.cells.delete(address)
      forgetRow(cell)
    }
  }
  view.rows.style.top = (rows[0]?.address ?? view.start) * rowHeight + 'px'
  for (const [index, entry] of rows.entries()) {
    const { address, value, instruction, device, breakpoint } = entry
    let cell = view.cells.get(address)
    if (!cell) {
      cell = createRow(view, address)
      view.rows.insertBefore(cell.row, view.rows.children[index] ?? null)
      view.cells.set(address, cell)
    }
    cell.row.dataset.pc = String(address === state.pc)
    cell.point.setAttribute('aria-pressed', String(breakpoint))
    cell.location.disabled = state.running
    cell.location.setAttribute('aria-pressed', String(address === state.pc))
    for (const field of cell.values) displayValue(field.input, value, field.format)
    cell.addressLabel.title = device ?? hex(address)
    cell.location.title = 'Set the program counter to ' + hex(address)
    cell.text.textContent = instruction
    cell.text.title = instruction
  }
}

document.querySelector('.controls').addEventListener('click', event => {
  const action = event.target.closest('button[data-action]')?.dataset.action
  if (action) { showError(''); send(action) }
})
document.querySelector('#add').addEventListener('click', () => addWindow())
document.querySelector('#settings').addEventListener('click', () => send('settings'))
window.addEventListener('message', event => {
  const message = event.data
  if (message.type === 'error') {
    showError(message.text)
    inputs.get(message.input)?.setAttribute('aria-invalid', 'true')
    return
  }
  if (message.type === 'state') renderState(message)
})

function renderState(message) {
  const previousPC = state?.pc
  const firstProgram = !state?.loaded && message.loaded
  state = message
  document.querySelector('#program').textContent = state.title
  const status = state.status + ' · PC ' + hex(state.pc) + ' · ' + state.count.toLocaleString() + ' instructions'
  const statusElement = document.querySelector('#status')
  if (statusElement.textContent !== status) statusElement.textContent = status
  for (const button of document.querySelectorAll('[data-action]')) {
    const action = button.dataset.action
    if (['run', 'into', 'over', 'out'].includes(action)) {
      button.disabled = !state.loaded || state.running || state.halted || (action === 'out' && !state.depth)
    } else if (action === 'pause') button.disabled = !state.running
    else if (['reload', 'reset', 'randomize'].includes(action)) button.disabled = !state.loaded
  }
  registerInputs.forEach(([hexInput, decInput], index) => {
    displayValue(hexInput, state.registers[index], 'hex')
    displayValue(decInput, state.registers[index], 'decimal')
  })
  const flags = state.registers[9] & 7
  conditionCodes.textContent = (flags & 4 ? 'N' : '') + (flags & 2 ? 'Z' : '') + (flags & 1 ? 'P' : '') || '—'
  if (firstProgram) moveTo(windows.get(1), state.pc)
  else if (previousPC !== state.pc) {
    for (const view of windows.values()) {
      if (view.follow.checked) {
        const first = firstVisible(view)
        const last = first + Math.floor(view.viewport.clientHeight / rowHeight) - 1
        if (state.pc < first || state.pc > last) moveTo(view, state.pc)
      }
    }
  }
  for (const snapshot of state.windows) {
    const view = windows.get(snapshot.id)
    if (view?.revision === snapshot.revision) showRows(view, snapshot.rows)
  }
}

addWindow(true)
send('ready')
