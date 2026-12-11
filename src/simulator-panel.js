'use strict'

const vscode = require('vscode')
const { randomBytes } = require('node:crypto')
const { Machine, hex } = require('./machine')
const { numberLiteral } = require('./assembler')

const devices = new Map([[0xfe00, 'KBSR'], [0xfe02, 'KBDR'], [0xfe04, 'DSR'], [0xfe06, 'DDR'],
  [0xfffa, 'BSP'], [0xfffc, 'PSR'], [0xfffe, 'MCR']])
const isAddress = value => Number.isInteger(value) && value >= 0 && value <= 65535

class SimulatorPanel {
  constructor(extensionUri, chooseObjects, readObjects, closed) {
    this.chooseObjects = chooseObjects
    this.readObjects = readObjects
    this.windows = new Map()
    this.output = ''
    this.status = 'Ready'
    this.machine = new Machine(text => { this.output += text })
    this.readSettings()
    this.panel = vscode.window.createWebviewPanel('lc3tools.simulator', 'LC-3 Simulator', vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
    })
    this.disposables = [
      this.panel.webview.onDidReceiveMessage(message => this.receive(message)),
      vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('lc3tools')) {
          this.readSettings()
          this.publish()
        }
      }),
      this.panel.onDidDispose(() => {
        this.disposed = true
        this.stop()
        this.terminal?.dispose()
        this.writer?.dispose()
        for (const disposable of this.disposables) disposable.dispose()
        closed()
      })
    ]
    this.panel.webview.html = html(this.panel.webview, extensionUri)
  }

  dispose() { this.panel.dispose() }
  reveal() { this.panel.reveal() }

  readSettings() {
    const settings = vscode.workspace.getConfiguration('lc3tools')
    this.numberView = settings.get('numberView', 'signed')
    this.machine.ignorePrivilegedMode = settings.get('ignorePrivilegedMode', false)
  }

  setProgram(title, records, reload) {
    this.stop()
    this.generation = (this.generation ?? 0) + 1
    this.title = title
    this.reload = reload
    this.machine.load(records)
    this.status = 'Ready'
    this.lastBreakpoint = undefined
    this.publish()
  }

  showTerminal() {
    if (!this.terminal) {
      const writer = new vscode.EventEmitter()
      this.writer = writer
      this.terminalReady = false
      this.terminal = vscode.window.createTerminal({
        name: 'LC-3 Console',
        pty: {
          onDidWrite: writer.event,
          open: () => {
            this.terminalReady = true
            this.flush()
          },
          close: () => {
            writer.dispose()
            if (this.writer === writer) {
              this.writer = undefined
              this.terminal = undefined
              this.terminalReady = false
            }
          },
          handleInput: data => {
            if (data === '\x03') {
              this.pause()
              return
            }
            if (/\x1b/.test(data)) return
            this.machine.input(data)
            if (this.execution && this.machine.waiting) this.tick()
          }
        }
      })
    }
    this.terminal.show(!this.machine.waiting)
  }

  flush() {
    if (!this.terminalReady || !this.writer) {
      if (this.output.length > 65536) this.output = this.output.slice(-65536)
      return
    }
    if (!this.output) return
    const printable = this.output.replace(/[^\x08\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '')
    this.writer.fire(printable.replace(/(?<!\r)\n/g, '\r\n'))
    this.output = ''
  }

  async receive(message) {
    try {
      switch (message.type) {
        case 'ready': break
        case 'settings':
          await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:SteveLabz.lc3tools-vscode')
          return
        case 'window':
          if (Number.isInteger(message.id) && isAddress(message.start) && Number.isInteger(message.count) &&
              message.count > 0 && message.count <= 120) {
            this.windows.set(message.id, { start: message.start, count: message.count, revision: message.revision })
          }
          break
        case 'closeWindow': this.windows.delete(message.id); break
        case 'run':
        case 'over':
        case 'into':
        case 'out': this.start(message.type); return
        case 'pause': this.pause(); return
        case 'console': this.showTerminal(); return
        case 'clearConsole': this.output = ''; this.writer?.fire('\x1b[2J\x1b[3J\x1b[H'); return
        case 'reset':
        case 'randomize':
          this.stop()
          this.machine.reset(message.type === 'randomize')
          this.lastBreakpoint = undefined
          this.status = message.type === 'randomize' ? 'Randomized' : 'Ready'
          break
        case 'load':
        case 'reload': {
          this.pause()
          const generation = this.generation
          if (message.type === 'load') {
            const selection = await this.chooseObjects()
            if (!selection?.length) return
            const load = () => this.readObjects(selection)
            const records = await load()
            if (this.disposed || generation !== this.generation) return
            this.setProgram(selection.map(uri => uri.path.split('/').pop()).join(', '), records, load)
          } else if (this.reload) {
            const records = await this.reload()
            if (this.disposed || generation !== this.generation) return
            const breakpoints = [...this.machine.breakpoints]
            this.setProgram(this.title, records, this.reload)
            for (const address of breakpoints) this.machine.breakpoints.add(address)
          }
          break
        }
        case 'breakpoint':
          if (isAddress(message.address)) {
            const points = this.machine.breakpoints
            if (points.has(message.address)) points.delete(message.address)
            else points.add(message.address)
          }
          break
        case 'memory':
        case 'register':
          if (this.execution) throw new Error('Pause execution before editing the machine.')
          this.edit(message)
          this.status = this.machine.halted ? 'Halted' : 'Paused'
          break
        default: return
      }
      this.publish()
    } catch (error) {
      this.panel.webview.postMessage({ type: 'error', text: error.message, input: message.input })
      this.publish()
    }
  }

  edit(message) {
    const text = String(message.value).trim()
    let value
    if (message.format === 'hex') {
      if (!/^(?:0?x)?[0-9a-f]{1,4}$/i.test(text)) throw new Error('Enter a hexadecimal word from x0000 to xFFFF.')
      value = Number.parseInt(text.replace(/^0?x/i, ''), 16)
    } else if (message.format === 'decimal') {
      if (!/^#?[+-]?\d+$/.test(text)) throw new Error('Enter a decimal integer from -32768 to 65535.')
      value = Number(text.replace(/^#/, ''))
      if (value < -32768 || value > 65535) throw new Error('Enter a decimal integer from -32768 to 65535.')
    } else {
      value = numberLiteral(text)
    }
    if (!Number.isInteger(value) || value < -32768 || value > 65535) {
      throw new Error('Enter a 16-bit value such as x3000, #12 or #-1.')
    }
    if (message.type === 'memory' && isAddress(message.address)) this.machine.editMemory(message.address, value)
    if (message.type === 'register') {
      if (message.register === 'PC') {
        this.machine.pc = value & 0xffff
        this.lastBreakpoint = undefined
      } else if (/^R[0-7]$/.test(message.register)) {
        this.machine.registers[Number(message.register[1])] = value
      } else {
        const address = [...devices].find(([, name]) => name === message.register)?.[0]
        if (address !== undefined) this.machine.editMemory(address, value)
      }
    }
  }

  start(mode) {
    if (this.execution || this.machine.halted || !this.reload) return
    this.execution = {
      mode, depth: this.machine.stack.length, first: true, skip: this.lastBreakpoint === this.machine.pc
    }
    this.lastBreakpoint = undefined
    this.status = 'Running'
    if (mode === 'run') this.showTerminal()
    this.tick()
  }

  tick() {
    const execution = this.execution
    if (!execution) return
    const { machine } = this
    try {
      for (let index = 0; index < 2048; index++) {
        if (machine.breakpoints.has(machine.pc) &&
            !(execution.first && (execution.skip || execution.mode !== 'run'))) {
          this.lastBreakpoint = machine.pc
          this.finish('Breakpoint at ' + hex(machine.pc))
          return
        }
        const result = machine.step()
        if (result === 'waiting') {
          this.status = 'Waiting for keyboard input'
          this.showTerminal()
          this.flush()
          this.publish()
          return
        }
        this.status = 'Running'
        execution.first = false
        if (result === 'halted') { this.finish('Halted'); return }
        if (execution.mode === 'into' ||
            (execution.mode === 'over' && machine.stack.length <= execution.depth) ||
            (execution.mode === 'out' && machine.stack.length < execution.depth)) {
          this.finish('Paused')
          return
        }
      }
      this.flush()
      const now = Date.now()
      if (now - (this.lastRender ?? 0) >= 70) {
        this.lastRender = now
        this.publish()
      }
      this.timer = setTimeout(() => this.tick(), 8)
    } catch (error) {
      this.finish('Error: ' + error.message)
    }
  }

  stop() {
    clearTimeout(this.timer)
    this.execution = undefined
    this.machine.waiting = false
  }

  finish(status) {
    this.stop()
    this.status = status
    if (this.output && !this.writer) this.showTerminal()
    this.flush()
    this.publish()
  }

  pause() { if (this.execution) this.finish('Paused') }

  publish() {
    const { machine } = this
    this.panel.webview.postMessage({
      type: 'state', title: this.title ?? 'LC-3 Simulator', status: this.status,
      pc: machine.pc, depth: machine.stack.length, count: machine.executed, running: Boolean(this.execution),
      halted: machine.halted, loaded: Boolean(this.reload), numberView: this.numberView,
      registers: [...machine.registers, machine.pc, machine.peek(0xfffc), machine.peek(0xfffe)],
      windows: [...this.windows].map(([id, window]) => {
        const end = Math.min(65536, window.start + window.count)
        const rows = []
        for (let address = window.start; address < end; address++) {
          const value = machine.peek(address)
          rows.push({ address, value, instruction: machine.instructionAt(address), breakpoint: machine.breakpoints.has(address),
            device: devices.get(address) })
        }
        return { id, revision: window.revision, rows }
      })
    })
  }
}

function toolbar() {
  const groups = [
    ['Execution', [
      ['run', 'Run', 'M5 3l10 5-10 5z'],
      ['pause', 'Pause', 'M5 3v10m6-10v10']
    ]],
    ['Stepping', [
      ['into', 'Step In', 'M8 2v8m-3-3 3 3 3-3m-7 7h8'],
      ['over', 'Step Over', 'M2 10V8a6 6 0 0 1 12 0v2m-3-3 3 3 1.5-3M7 14h2'],
      ['out', 'Step Out', 'M8 11V3m-3 3 3-3 3 3m-7 8h8']
    ]],
    ['Program', [
      ['reset', 'Reset', 'M4 2v4H0m4 0a5.5 5.5 0 1 1-.5 5', 'Restart from the currently loaded program image'],
      ['reload', 'Reload', 'M13 6A5.5 5.5 0 0 0 3 5m10-3v4H9M3 10a5.5 5.5 0 0 0 10 1m-10 3v-4h4', 'Reassemble the source or reread the selected object files'],
      ['load', 'Load New .OBJ File', 'M2 4h5l2 2h5v7H2zM6 9h4m-2-2v4', 'Select compiled object files to replace the current program'],
      ['randomize', 'Randomize', 'M2 4h2c3 0 5 8 8 8h2M2 12h2c3 0 5-8 8-8h2m-2-2 2 2-2 2m0 4 2 2-2 2']
    ]],
    ['Terminal', [
      ['console', 'Console', 'M1.5 3h13v10h-13zm3 3 2 2-2 2m4 0h3'],
      ['clearConsole', 'Clear Console', 'M3 4h10M6 4V2h4v2M4 4l.7 10h6.6L12 4M7 7v4m2-4v4']
    ]]
  ]
  return groups.map(([name, buttons]) =>
    '<div class="control-group" role="group" aria-label="' + name + '">' +
    buttons.map(([action, label, icon, title]) =>
      '<button type="button" data-action="' + action + '"' + (action === 'run' ? ' class="primary"' : '') +
      (title ? ' title="' + title + '"' : '') + '>' +
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="' + icon + '"/></svg>' +
      '<span>' + label + '</span></button>'
    ).join('') + '</div>'
  ).join('')
}

function html(webview, extensionUri) {
  const asset = file => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', file))
  const nonce = randomBytes(18).toString('base64')
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src ' + webview.cspSource +
    '; script-src \'nonce-' + nonce + '\';">' +
    '<link rel="stylesheet" href="' + asset('simulator.css') + '"><title>LC-3 Simulator</title></head>' +
    '<body><header class="bar"><div class="program"><div class="program-title"><h1 id="program">LC-3 Simulator</h1>' +
    '<button id="settings" type="button" title="LC3Tools Settings" aria-label="LC3Tools Settings">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M10 2.5h4l.5 2.7 1.9 1.1L19 5.4l2 3.5-2.1 1.8v2.6l2.1 1.8-2 3.5-2.6-.9-1.9 1.1-.5 2.7h-4l-.5-2.7-1.9-1.1-2.6.9-2-3.5 2.1-1.8v-2.6L3 8.9l2-3.5 2.6.9 1.9-1.1z"/>' +
    '<circle cx="12" cy="12" r="3.1"/></svg></button></div>' +
    '<span id="status" role="status">Ready</span></div>' +
    '<div class="controls">' + toolbar() + '</div></header>' +
    '<main><section aria-labelledby="registerHeading"><div class="section-heading"><h2 id="registerHeading">Registers</h2></div>' +
    '<div id="registers"></div></section><section aria-labelledby="memoryHeading">' +
    '<div class="section-heading"><h2 id="memoryHeading">Memory</h2>' +
    '<button id="add" type="button" title="Add independent memory view" aria-label="Add memory table">+ Add table</button></div>' +
    '<div id="error" role="alert" hidden></div><div id="memory"></div></section></main>' +
    '<script nonce="' + nonce + '" src="' + asset('simulator.js') + '"></script></body></html>'
}

module.exports = { SimulatorPanel }
