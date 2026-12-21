import { spawn } from 'node:child_process'

const children = [
  spawn(process.execPath, ['--watch', 'server/src/index.ts'], { stdio: 'inherit' }),
  spawn('npx', ['vite', 'web'], { stdio: 'inherit' }),
]
const stop = () => children.forEach(child => child.kill())
for (const child of children) child.on('exit', stop)
process.on('SIGINT', stop)
