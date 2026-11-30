// Arranca el build de producción con una carpeta de datos vacía para los tests E2E.
import { rmSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
rmSync('.e2e-data', { recursive: true, force: true })
mkdirSync('.e2e-data', { recursive: true })
const child = spawn(process.execPath, ['.output/server/index.mjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: '3100',
    TASCA_DATA_DIR: '.e2e-data',
    NODE_ENV: 'test',
  },
})
process.on('SIGTERM', () => child.kill('SIGTERM'))
process.on('SIGINT', () => child.kill('SIGINT'))
child.on('exit', (code) => process.exit(code ?? 0))
