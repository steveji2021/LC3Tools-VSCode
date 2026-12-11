'use strict'

const vscode = require('vscode')
const path = require('node:path')
const { assemble, AssemblyError, scan } = require('./assembler')
const { completionContext, completionItems, formatLines } = require('./editor')
const { decodeObject, encodeObject } = require('./object')
const { SimulatorPanel } = require('./simulator-panel')

const sourceLanguages = ['lc3-assembly', 'lc3-binary']
const completionKinds = {
  instruction: vscode.CompletionItemKind.Keyword, directive: vscode.CompletionItemKind.Keyword,
  register: vscode.CompletionItemKind.Variable, label: vscode.CompletionItemKind.Reference,
  value: vscode.CompletionItemKind.Value
}
const lessStrictAssembly = doc => vscode.workspace.getConfiguration('lc3tools', doc.uri).get('lessStrictAssembly', false)

function activate(context) {
  const output = vscode.window.createOutputChannel('LC3Tools')
  const diagnostics = vscode.languages.createDiagnosticCollection('LC3Tools')
  const builds = new Map()
  let simulator
  const report = error => vscode.window.showErrorMessage('LC3Tools: ' + error.message)
  const guarded = command => async (...args) => {
    try { await command(...args) } catch (error) { report(error) }
  }

  function editorSource(uri) {
    const editor = vscode.window.activeTextEditor
    const doc = uri ? vscode.workspace.textDocuments.find(document => document.uri.toString() === uri.toString()) : editor?.document
    if (!doc || !sourceLanguages.includes(doc.languageId)) throw new Error('Open an LC-3 source file first.')
    return doc
  }

  async function ensureSaved(doc) {
    if (doc.isUntitled && !(await doc.save())) throw new Error('Save the source file before assembling.')
    if (doc.isUntitled) {
      const saved = vscode.window.activeTextEditor?.document
      if (!saved || saved.isUntitled) throw new Error('Open the saved source file before assembling.')
      return saved
    }
    return doc
  }

  async function build(document) {
    const doc = await ensureSaved(document)
    const binary = doc.languageId === 'lc3-binary' || /\.bin$/i.test(doc.uri.path)
    const obj = doc.uri.with({ path: doc.uri.path.replace(/(?:\.[^/.]+)?$/, '.obj') })
    if (obj.toString() === doc.uri.toString()) throw new Error('Choose a source filename other than .obj.')
    const key = obj.toString()
    const previous = builds.get(key)
    const source = doc.getText()
    const version = doc.version
    const sourceName = doc.uri.fsPath
    const lessStrict = lessStrictAssembly(doc)
    const task = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
      output.appendLine('attempting to ' + (binary ? 'convert ' : 'assemble ') + sourceName + ' into ' + obj.fsPath)
      try {
        const { records, warnings } = assemble(source, binary, { lessStrict })
        await vscode.workspace.fs.writeFile(obj, encodeObject(records))
        const notices = warnings.map(({ line, message }) => {
          output.appendLine(sourceName + ':' + (line + 1) + ': warning: ' + message)
          const diagnostic = new vscode.Diagnostic(doc.lineAt(Math.min(line, doc.lineCount - 1)).range, message, vscode.DiagnosticSeverity.Warning)
          diagnostic.source = 'LC3Tools'
          return diagnostic
        })
        if (doc.version === version) diagnostics.set(doc.uri, notices)
        output.appendLine(binary ? 'conversion successful' : 'assembly successful')
        return records
      } catch (error) {
        if (error instanceof AssemblyError) {
          const line = Math.max(0, Math.min(error.line, doc.lineCount - 1))
          if (doc.version === version) {
            const diagnostic = new vscode.Diagnostic(doc.lineAt(line).range, error.message, vscode.DiagnosticSeverity.Error)
            diagnostic.source = 'LC3Tools'
            diagnostics.set(doc.uri, [diagnostic])
          }
          output.appendLine(sourceName + ':' + (line + 1) + ': ' + error.message)
        } else {
          output.appendLine(error.message)
        }
        output.appendLine(binary ? 'conversion failed' : 'assembly failed')
        output.show(true)
        throw error
      }
    })
    builds.set(key, task)
    try { return await task } finally { if (builds.get(key) === task) builds.delete(key) }
  }

  const objects = async uris => {
    const records = await Promise.all(uris.map(async uri => decodeObject(Buffer.from(await vscode.workspace.fs.readFile(uri)))))
    return records.flat()
  }
  const chooseObjects = () => vscode.window.showOpenDialog({
    canSelectMany: true, filters: { 'LC-3 Object': ['obj'] }, openLabel: 'Load Objects'
  })

  function show(title, records, reload) {
    if (simulator) simulator.reveal()
    else simulator = new SimulatorPanel(context.extensionUri, chooseObjects, objects, () => { simulator = undefined })
    simulator.setProgram(title, records, reload)
  }

  const openObjects = guarded(async uri => {
    const selected = uri ? [uri] : await chooseObjects()
    if (!selected?.length) return
    const read = () => objects(selected)
    show(selected.map(item => path.posix.basename(item.path)).join(', '), await read(), read)
  })

  context.subscriptions.push(
    output, diagnostics, { dispose: () => simulator?.dispose() },
    vscode.workspace.onDidChangeTextDocument(({ document }) => diagnostics.delete(document.uri)),
    vscode.workspace.onDidCloseTextDocument(document => diagnostics.delete(document.uri)),
    vscode.commands.registerCommand('lc3tools.assemble', guarded(async uri => {
      output.show(true)
      await build(editorSource(uri))
    })),
    vscode.commands.registerCommand('lc3tools.simulate', guarded(async uri => {
      const doc = await ensureSaved(editorSource(uri))
      const reload = async () => build(await vscode.workspace.openTextDocument(doc.uri))
      show(path.posix.basename(doc.uri.path), await reload(), reload)
    })),
    vscode.commands.registerCommand('lc3tools.openObject', openObjects),
    vscode.commands.registerCommand('lc3tools.format', () => vscode.commands.executeCommand('editor.action.formatDocument')),
    vscode.languages.registerDocumentFormattingEditProvider('lc3-assembly', {
      provideDocumentFormattingEdits(doc, options) {
        const lines = Array.from({ length: doc.lineCount }, (_, index) => doc.lineAt(index))
        const formatted = formatLines(lines.map(line => line.text), {
          tabSize: options.tabSize, lessStrict: lessStrictAssembly(doc)
        })
        return lines.flatMap((line, index) => line.text === formatted[index] ?
          [] : [vscode.TextEdit.replace(line.range, formatted[index])])
      }
    }),
    vscode.languages.registerCompletionItemProvider('lc3-assembly', {
      provideCompletionItems(doc, position) {
        const line = doc.lineAt(position.line).text
        const lessStrict = lessStrictAssembly(doc)
        const site = completionContext(line, position.character, lessStrict)
        if (!site) return []
        const range = new vscode.Range(position.line, site.start, position.line, site.end)
        const labels = () => [...new Map(definitions(doc, lessStrict)
          .map(def => [def.label.toUpperCase(), def.label])).values()]
        return completionItems(site, labels).map(({ label, kind, detail, snippet }) => {
          const item = new vscode.CompletionItem(label, completionKinds[kind])
          item.range = range
          if (detail) item.detail = detail
          if (snippet) item.insertText = new vscode.SnippetString(snippet)
          return item
        })
      }
    }, '.', ',', ' ', '#'),
    vscode.languages.registerDefinitionProvider('lc3-assembly', {
      provideDefinition(doc, position) {
        const lessStrict = lessStrictAssembly(doc)
        const range = doc.getWordRangeAtPosition(position, lessStrict ? /[A-Za-z0-9_]+/ : /[A-Za-z_][A-Za-z0-9_]*/)
        if (!range) return
        const name = doc.getText(range).toUpperCase()
        const target = definitions(doc, lessStrict).find(def => def.label.toUpperCase() === name)
        if (target) return new vscode.Location(doc.uri, target.range)
      }
    }),
    vscode.languages.registerDocumentSymbolProvider('lc3-assembly', {
      provideDocumentSymbols(doc) {
        return definitions(doc).map(({ label, range }) =>
          new vscode.DocumentSymbol(label, '', vscode.SymbolKind.Key, range, range))
      }
    })
  )
}

function definitions(doc, lessStrict = lessStrictAssembly(doc)) {
  const result = []
  for (let line = 0; line < doc.lineCount; line++) {
    const text = doc.lineAt(line).text
    const { label } = scan(text, lessStrict)
    if (label) {
      const start = text.indexOf(label)
      result.push({ label, range: new vscode.Range(line, start, line, start + label.length) })
    }
  }
  return result
}

module.exports = { activate }
