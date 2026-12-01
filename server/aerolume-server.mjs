#!/usr/bin/env node
// Aerolume team server — self-hosted SaaS backend for Aerolume Studio (no dependencies, Node ≥ 20).
//
//   node aerolume-server.mjs add-user <name> <admin|editor|viewer>   → prints a one-time API token
//   node aerolume-server.mjs serve [port]                              → HTTP API (default 8787)
//
// Data dir: $AEROLUME_DATA (default ./data): users.json (sha256 token hashes), projects/<id>.json, history/<id>/<ts>.json
// API (Authorization: Bearer <token>):
//   GET  /api/me                          → { name, role }
//   GET  /api/projects                    → summaries
//   GET  /api/projects/:id                → project
//   PUT  /api/projects/:id                → editor+; body { project, baseUpdatedAt? }; 409 if someone saved since base
//   DELETE /api/projects/:id              → admin
//   GET  /api/projects/:id/history        → versions
//   GET  /api/projects/:id/versions/:v    → old project
// ponytail: JSON files + per-process write queue; move to Postgres/S3 when one node is not enough.
import http from 'node:http'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const DATA = path.resolve(process.env.AEROLUME_DATA ?? './data')
const MAX_BODY = 64 * 1024 * 1024
const HISTORY_KEEP = 50
const ROLES = { viewer: 0, editor: 1, admin: 2 }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const safeId = (id) => (/^[\w-]{1,64}$/.test(id) ? id : null)
const p = (...a) => path.join(DATA, ...a)

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}
async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file + '.tmp', data)
  await fs.rename(file + '.tmp', file)
}

export async function addUser(name, role) {
  if (!(role in ROLES)) throw new Error(`role must be one of ${Object.keys(ROLES).join(', ')}`)
  const token = 'aer_' + crypto.randomBytes(24).toString('base64url')
  const users = await readJson(p('users.json'), [])
  users.push({ name, role, tokenHash: sha(token), createdAt: Date.now() })
  await writeAtomic(p('users.json'), JSON.stringify(users, null, 2))
  return token
}

let queue = Promise.resolve() // serialize writes so concurrent saves see each other
const serialized = (fn) => (queue = queue.then(fn, fn))

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function body(req) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > MAX_BODY) throw Object.assign(new Error('payload too large'), { status: 413 })
    chunks.push(c)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('invalid JSON'), { status: 400 })
  }
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x')
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
  const users = await readJson(p('users.json'), [])
  const me = token && users.find((u) => crypto.timingSafeEqual(Buffer.from(u.tokenHash), Buffer.from(sha(token))))
  if (!me) return send(res, 401, { error: 'unauthorized' })
  const need = (role) => {
    if (ROLES[me.role] < ROLES[role]) throw Object.assign(new Error(`${role} role required`), { status: 403 })
  }
  const parts = url.pathname.split('/').filter(Boolean) // api, projects, id, ...
  if (parts[0] !== 'api') return send(res, 404, { error: 'not found' })

  if (parts[1] === 'me' && req.method === 'GET') return send(res, 200, { name: me.name, role: me.role })

  if (parts[1] !== 'projects') return send(res, 404, { error: 'not found' })
  if (parts.length === 2 && req.method === 'GET') {
    await fs.mkdir(p('projects'), { recursive: true })
    const out = []
    for (const f of (await fs.readdir(p('projects'))).filter((f) => f.endsWith('.json'))) {
      const x = await readJson(p('projects', f), null)
      if (x) out.push({ id: x.id, name: x.name, venueId: x.venueId, updatedAt: x.updatedAt, updatedBy: x.updatedBy, droneCount: x.droneCount, thumbnail: x.thumbnail })
    }
    return send(res, 200, out)
  }
  const id = safeId(parts[2] ?? '')
  if (!id) return send(res, 400, { error: 'invalid project id' })
  const file = p('projects', `${id}.json`)

  if (parts.length === 3 && req.method === 'GET') {
    const x = await readJson(file, null)
    return x ? send(res, 200, x) : send(res, 404, { error: 'not found' })
  }
  if (parts.length === 3 && req.method === 'PUT') {
    need('editor')
    const { project, baseUpdatedAt } = await body(req)
    if (!project || project.id !== id || !Array.isArray(project.keyframes)) return send(res, 400, { error: 'invalid project' })
    return serialized(async () => {
      const cur = await readJson(file, null)
      if (cur && baseUpdatedAt !== undefined && cur.updatedAt !== baseUpdatedAt)
        return send(res, 409, { error: 'conflict', updatedAt: cur.updatedAt, updatedBy: cur.updatedBy })
      if (cur) {
        await writeAtomic(p('history', id, `${Date.now()}.json`), JSON.stringify(cur))
        const old = (await fs.readdir(p('history', id))).sort().slice(0, -HISTORY_KEEP)
        await Promise.all(old.map((f) => fs.rm(p('history', id, f), { force: true })))
      }
      const saved = { ...project, updatedAt: Date.now(), updatedBy: me.name }
      await writeAtomic(file, JSON.stringify(saved))
      send(res, 200, { updatedAt: saved.updatedAt, updatedBy: saved.updatedBy })
    })
  }
  if (parts.length === 3 && req.method === 'DELETE') {
    need('admin')
    await fs.rm(file, { force: true })
    return send(res, 200, { ok: true })
  }
  if (parts[3] === 'history' && req.method === 'GET') {
    const files = await fs.readdir(p('history', id)).catch(() => [])
    const list = []
    for (const f of files.filter((f) => f.endsWith('.json')).sort().reverse()) {
      const x = await readJson(p('history', id, f), null)
      if (x) list.push({ version: f.slice(0, -5), updatedAt: x.updatedAt, updatedBy: x.updatedBy, droneCount: x.droneCount, scenes: x.keyframes?.length ?? 0 })
    }
    return send(res, 200, list)
  }
  if (parts[3] === 'versions' && /^\d+$/.test(parts[4] ?? '') && req.method === 'GET') {
    const x = await readJson(p('history', id, `${parts[4]}.json`), null)
    return x ? send(res, 200, x) : send(res, 404, { error: 'not found' })
  }
  return send(res, 404, { error: 'not found' })
}

export function createServer() {
  return http.createServer((req, res) =>
    handle(req, res).catch((e) => send(res, e.status ?? 500, { error: e.status ? e.message : 'internal error' }))
  )
}

const [cmd, a, b] = process.argv.slice(2)
if (cmd === 'add-user') {
  addUser(a, b).then((t) => console.log(`user "${a}" (${b}) token: ${t}\n(shown once — store it safely)`), (e) => (console.error(e.message), process.exit(1)))
} else if (cmd === 'serve') {
  const port = Number(a ?? process.env.PORT ?? 8787)
  createServer().listen(port, () => console.log(`Aerolume team server on :${port}, data ${DATA}`))
}
