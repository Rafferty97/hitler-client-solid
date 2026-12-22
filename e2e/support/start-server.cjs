// Builds the Rust server with its test-only API, then runs it with an empty throwaway database.
// Set HITLER_SERVER_DIR if the server isn't checked out next to this repo.
const { spawnSync } = require('node:child_process')
const { launchServer, SERVER_DIR } = require('./server-process.cjs')

// Offline, so that running the tests never uses the network.
const build = spawnSync('cargo', ['build', '--quiet', '--offline', '--features', 'test-api'], { cwd: SERVER_DIR, stdio: 'inherit' })
if (build.error || build.status !== 0) {
  console.error(`Could not build the game server in ${SERVER_DIR}. If crates are missing, run "cargo fetch" there.`, build.error ?? '')
  process.exit(1)
}

const server = launchServer({ port: 8898, apiPort: 8899 })
server.on('exit', code => process.exit(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.kill())
}
