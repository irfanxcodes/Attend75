// Dev-only: forwards http://127.0.0.1:8000 to the production API so the
// local Vite app (which hard-codes 127.0.0.1:8000 in DEV) can use real data.
// Usage: node scripts/dev-prod-proxy.mjs
import http from 'node:http'
import https from 'node:https'

const TARGET = 'api.attend75.xyz'
const PORT = 8000

http
  .createServer((req, res) => {
    const headers = { ...req.headers, host: TARGET }
    const upstream = https.request(
      { hostname: TARGET, port: 443, path: req.url, method: req.method, headers },
      (up) => {
        res.writeHead(up.statusCode || 502, up.headers)
        up.pipe(res)
      },
    )
    upstream.on('error', (err) => {
      res.writeHead(502, { 'content-type': 'text/plain' })
      res.end(`proxy error: ${err.message}`)
    })
    req.pipe(upstream)
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Forwarding 127.0.0.1:${PORT} -> https://${TARGET}`))
