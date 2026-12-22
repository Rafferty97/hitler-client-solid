const { spawn } = require('node:child_process')
const { mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const REPO_DIR = resolve(__dirname, '../..')

const SERVER_DIR = resolve(REPO_DIR, process.env.HITLER_SERVER_DIR ?? '../hitler-server-rs')

const EXE = join(SERVER_DIR, 'target/debug', process.platform === 'win32' ? 'hitler-server-rs.exe' : 'hitler-server-rs')

/**
 * Runs the (already built) server. It keeps its database in `./data`, so the working directory is what
 * separates test games from your real ones. It starts empty unless `keepData` is set, as after a restart.
 *
 * @param {{ port: number, apiPort?: number, keepData?: boolean }} options
 */
function launchServer({ port, apiPort, keepData = false }) {
  const dataDir = join(REPO_DIR, 'e2e/.data', String(port))
  if (!keepData) rmSync(dataDir, { recursive: true, force: true })
  mkdirSync(dataDir, { recursive: true })

  // The server searches parent directories for a .env file; an empty one here ends that search.
  writeFileSync(join(dataDir, '.env'), '')

  const env = { ...process.env, PORT: String(port), RUST_LOG: 'error' }
  // QUICK_MODE lets the game proceed after a single vote, which isn't what real players get.
  delete env.QUICK_MODE
  delete env.API_PORT
  if (apiPort) env.API_PORT = String(apiPort)

  return spawn(EXE, { cwd: dataDir, env, stdio: 'inherit' })
}

module.exports = { launchServer, SERVER_DIR }
