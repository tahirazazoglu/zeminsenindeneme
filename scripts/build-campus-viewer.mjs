import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { transform } from 'esbuild'

const resolve = createRequire(import.meta.url).resolve
const packageRoot = dirname(resolve('maplibre-gl/package.json'))
const dist = join(packageRoot, 'dist')
const viewer = new URL('../apps/mobile/campus/', import.meta.url)
const [moduleCode, workerCode, vendorCSS, license, app, css] = await Promise.all([
  readFile(join(dist, 'maplibre-gl.mjs'), 'utf8'),
  readFile(join(dist, 'maplibre-gl-worker.mjs'), 'utf8'),
  readFile(join(dist, 'maplibre-gl.css'), 'utf8'),
  readFile(join(packageRoot, 'LICENSE.txt'), 'utf8'),
  readFile(new URL('viewer.js', viewer), 'utf8'),
  readFile(new URL('viewer.css', viewer), 'utf8'),
])

// The viewer runs from bundled HTML in a sandboxed iframe or native WebView.
// Supply a self-contained classic worker so it can start without network fetches.
const options = { format: 'iife', define: { 'import.meta.url': '""' }, minify: true }
const [vendor, worker] = await Promise.all([
  transform(moduleCode, { ...options, globalName: 'maplibregl' }),
  transform(workerCode, options),
])

const payload = {
  vendor: vendor.code + `maplibregl.setWorkerUrl(URL.createObjectURL(new Blob([${JSON.stringify(worker.code)}], { type: 'text/javascript' })) + '#.cjs');`,
  css: vendorCSS + '\n' + css,
  app,
  license,
}
await writeFile(new URL('viewer.generated.json', viewer), JSON.stringify(payload) + '\n')
