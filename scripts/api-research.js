// Optional, interactive research tool. It never runs in the build, server or CI.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const binary = 'reverse-api-engineer'
const lookup = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [binary], {
  stdio: 'ignore'
})

if (lookup.status !== 0) {
  console.error('Reverse API Engineer is not installed. See docs/api-research.md for setup.')
  process.exitCode = 1
} else if (!process.stdin.isTTY) {
  console.error('Run npm run api:research in an interactive terminal.')
  process.exitCode = 1
} else {
  // The tool writes captures and generated clients relative to its working directory.
  // Keep unreviewed output out of the application, Docker build and Git history.
  const work = resolve('.local-api-research')
  mkdirSync(work, { recursive: true })
  const child = spawn(binary, [], {
    cwd: work,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
  child.on('error', (error) => {
    console.error(`Could not start Reverse API Engineer: ${error.message}`)
    process.exitCode = 1
  })
  child.on('exit', (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 1)
  })
}
