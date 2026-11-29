import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const resolve = createRequire(import.meta.url).resolve
const dist = join(dirname(resolve('maplibre-gl/package.json')), 'dist')
const viewer = new URL('../apps/mobile/campus/', import.meta.url)
const [vendor, vendorCSS, license, app, css] = await Promise.all([
  readFile(join(dist, 'maplibre-gl.js'), 'utf8'),
  readFile(join(dist, 'maplibre-gl.css'), 'utf8'),
  readFile(join(dist, 'LICENSE.txt'), 'utf8'),
  readFile(new URL('viewer.js', viewer), 'utf8'),
  readFile(new URL('viewer.css', viewer), 'utf8'),
])

const payload = {
  vendor: vendor.replace(/^\/\/# sourceMappingURL=.*$/gm, ''),
  css: vendorCSS + '\n' + css,
  app,
  license,
}
await writeFile(new URL('viewer.generated.json', viewer), JSON.stringify(payload) + '\n')
