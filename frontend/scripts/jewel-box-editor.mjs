#!/usr/bin/env node
// The Jewel Box editor: a small local page for adding pieces and photos.
//
//   cd frontend && npm run jewel-box
//
// It only listens on this computer (127.0.0.1) and only writes two places:
// src/constants/jewelBox.json and public/shop/.
import http from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { exec } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanJewelBox, slugify } from './jewelBoxData.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA_FILE = path.join(ROOT, 'src/constants/jewelBox.json')
const PHOTO_DIR = path.join(ROOT, 'public/shop')
const PAGE_FILE = path.join(ROOT, 'scripts/jewel-box-editor.html')
const HOST = '127.0.0.1'
const PORT = Number(process.env.JEWEL_BOX_PORT) || 5199
const MAX_BODY = 12 * 1024 * 1024 // one photo as base64 stays well under this
const MAX_PHOTO = 6 * 1024 * 1024
const ALLOWED_HOSTS = new Set([`${HOST}:${PORT}`, `localhost:${PORT}`])
const PHOTO_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

const photoExists = (p) => existsSync(path.join(PHOTO_DIR, path.basename(p)))
// Names the editor gives uploads, e.g. oxidised-jhumka-3fa9c1.jpg
const UPLOAD_NAME = /-[0-9a-f]{6}\.jpg$/

// Photos uploaded for a piece that was then cancelled or deleted are no longer
// used. Remove those (only files this editor created) when it starts.
async function removeUnusedUploads() {
  const used = new Set((await loadData()).items.flatMap((item) => item.images || []).map((p) => path.basename(p)))
  const files = existsSync(PHOTO_DIR) ? await readdir(PHOTO_DIR) : []
  const unused = files.filter((f) => UPLOAD_NAME.test(f) && !used.has(f))
  await Promise.all(unused.map((f) => unlink(path.join(PHOTO_DIR, f))))
  return unused.length
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('That upload is too large.'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      } catch {
        reject(Object.assign(new Error('The request was not valid JSON.'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

async function writeAtomic(file, contents) {
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, contents)
  await rename(tmp, file)
}

async function loadData() {
  return JSON.parse(await readFile(DATA_FILE, 'utf8'))
}

async function savePhoto(body) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.dataUrl || ''))
  if (!match) throw Object.assign(new Error('Only JPEG photos from the editor are accepted.'), { status: 400 })
  const bytes = Buffer.from(match[1], 'base64')
  // JPEG files start with FF D8 FF
  if (bytes.length > MAX_PHOTO || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw Object.assign(new Error('That photo could not be saved.'), { status: 400 })
  }
  await mkdir(PHOTO_DIR, { recursive: true })
  const name = `${slugify(body?.name) || 'piece'}-${randomBytes(3).toString('hex')}.jpg`
  await writeFile(path.join(PHOTO_DIR, name), bytes)
  return { path: `/shop/${name}` }
}

async function servePhoto(res, urlPath) {
  const file = path.basename(decodeURIComponent(urlPath))
  const type = PHOTO_TYPES[path.extname(file).toLowerCase()]
  const full = path.join(PHOTO_DIR, file)
  if (!type || !existsSync(full)) return send(res, 404, { error: 'Not found' })
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
  res.end(await readFile(full))
}

const server = http.createServer(async (req, res) => {
  try {
    // Only answer pages opened on this computer (blocks DNS-rebinding tricks)
    if (!ALLOWED_HOSTS.has(req.headers.host)) return send(res, 403, { error: 'Forbidden' })
    const url = new URL(req.url, `http://${req.headers.host}`)

    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, await readFile(PAGE_FILE, 'utf8'), 'text/html; charset=utf-8')
    if (req.method === 'GET' && url.pathname.startsWith('/shop/')) return servePhoto(res, url.pathname)
    if (req.method === 'GET' && url.pathname === '/api/data') return send(res, 200, await loadData())

    if (url.pathname.startsWith('/api/')) {
      // A custom header can't be sent by other websites without a CORS preflight, which we never allow
      if (req.headers['x-jewel-box'] !== '1') return send(res, 403, { error: 'Forbidden' })
      if (req.method === 'POST' && url.pathname === '/api/photo') return send(res, 200, await savePhoto(await readBody(req)))
      if (req.method === 'PUT' && url.pathname === '/api/data') {
        const { data, errors } = cleanJewelBox(await readBody(req), { photoExists })
        if (errors.length) return send(res, 422, { error: errors[0], errors })
        await writeAtomic(DATA_FILE, `${JSON.stringify(data, null, 2)}\n`)
        return send(res, 200, data)
      }
    }
    return send(res, 404, { error: 'Not found' })
  } catch (error) {
    return send(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' })
  }
})

server.listen(PORT, HOST, async () => {
  const removed = await removeUnusedUploads().catch(() => 0)
  if (removed) console.log(`  Removed ${removed} unused photo${removed === 1 ? '' : 's'}.`)
  const link = `http://${HOST}:${PORT}`
  console.log(`\n  The Jewel Box editor is open at ${link}\n  Press Ctrl+C here to stop it.\n`)
  if (process.platform === 'darwin' && !process.env.JEWEL_BOX_NO_OPEN) exec(`open ${link}`)
})
