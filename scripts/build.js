const path = require('path')
const ts = require('typescript')

// Runs Vite and the TypeScript declaration emit in the same Node.js process.
// This avoids spawning the `.cmd` shims (vite.cmd / tsc.cmd), which can crash
// on Windows with old toolchains under recent Node.js versions.
async function main() {
  const { build } = require('vite')
  await build()
  buildTypes()
}

function buildTypes() {
  const root = path.resolve(__dirname, '..')
  const configPath = path.join(root, 'tsconfig.json')
  const formatHost = {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine
  }

  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  if (config.error) {
    report([config.error], formatHost)
    process.exit(1)
  }

  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    path.dirname(configPath)
  )

  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    emitDeclarationOnly: true,
    declaration: true,
    rootDir: path.join(root, 'src'),
    outDir: path.join(root, 'dist', 'types')
  })

  const emitResult = program.emit()
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics)

  if (diagnostics.length) {
    report(diagnostics, formatHost)
  }

  if (
    emitResult.emitSkipped ||
    diagnostics.some((d) => d.category === ts.DiagnosticCategory.Error)
  ) {
    process.exit(1)
  }
}

function report(diagnostics, host) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, host))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
