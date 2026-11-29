import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, resolve, sep } from 'node:path'

const root = resolve(process.argv[2] ?? 'dist/demo')
const port = Number(process.argv[3] ?? 4174)
const types = {
  '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
}

statSync(resolve(root, 'index.html'))
createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  let path
  try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname) }
  catch { response.writeHead(400).end(); return }
  const extension = extname(path)
  const asset = extension ? resolve(root, '.' + path) : resolve(root, 'index.html')
  if (!asset.startsWith(root + sep)) { response.writeHead(404).end(); return }
  try {
    const info = statSync(asset)
    if (!info.isFile()) { response.writeHead(404).end(); return }
    response.writeHead(200, { 'Content-Type': types[extname(asset)] ?? 'application/octet-stream',
      'Content-Length': info.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    if (request.method === 'HEAD') response.end()
    else createReadStream(asset).pipe(response)
  } catch {
    response.writeHead(404).end()
  }
}).listen(port, '0.0.0.0', () => {
  console.log(`Zemin Senin demo: http://localhost:${port}`)
  for (const address of Object.values(networkInterfaces()).flat()) {
    if (address?.family === 'IPv4' && !address.internal) console.log(`Aynı Wi-Fi üzerindeki telefon: http://${address.address}:${port}`)
  }
})
