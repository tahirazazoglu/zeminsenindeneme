import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const expo = createRequire(import.meta.url).resolve('expo/bin/cli')
const cwd = fileURLToPath(new URL('../apps/mobile/', import.meta.url))
const output = fileURLToPath(new URL('../dist/demo/', import.meta.url))
const result = spawnSync(process.execPath, [expo, 'export', '--platform', 'web', '--output-dir', output], {
  cwd,
  stdio: 'inherit',
  env: { ...process.env, EXPO_NO_DOTENV: '1', EXPO_PUBLIC_DEMO_MODE: '1', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_KEY: '' },
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
