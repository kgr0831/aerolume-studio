import { afterAll, beforeAll, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const dir = mkdtempSync(join(tmpdir(), 'aerolume-srv-'))
process.env.AEROLUME_DATA = dir
let base = ''
let close: () => void
let admin = '', editor = '', viewer = ''

beforeAll(async () => {
  // @ts-expect-error plain .mjs module without types
  const srv = await import('../../../server/aerolume-server.mjs')
  admin = await srv.addUser('관리자', 'admin')
  editor = await srv.addUser('엔지니어', 'editor')
  viewer = await srv.addUser('고객사', 'viewer')
  const s = srv.createServer().listen(0)
  await new Promise((r) => s.once('listening', r))
  base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  close = () => s.close()
})
afterAll(() => (close?.(), rmSync(dir, { recursive: true, force: true })))

const call = (token: string, path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
const project = (name: string) => ({ id: 'show-1', name, venueId: 'nodeul', droneCount: 300, keyframes: [] })

it('auth, roles, optimistic concurrency, history', async () => {
  expect((await call('nope', '/api/me')).status).toBe(401)
  expect(await (await call(editor, '/api/me')).json()).toEqual({ name: '엔지니어', role: 'editor' })

  // viewers can read but not write
  expect((await call(viewer, '/api/projects/show-1', { method: 'PUT', body: JSON.stringify({ project: project('x') }) })).status).toBe(403)

  const r1 = await (await call(editor, '/api/projects/show-1', { method: 'PUT', body: JSON.stringify({ project: project('v1') }) })).json()
  expect(r1.updatedBy).toBe('엔지니어')
  const r2 = await (await call(admin, '/api/projects/show-1', { method: 'PUT', body: JSON.stringify({ project: project('v2'), baseUpdatedAt: r1.updatedAt }) })).json()

  // editor still holds r1 as its base → conflict instead of silently overwriting the admin's save
  const stale = await call(editor, '/api/projects/show-1', { method: 'PUT', body: JSON.stringify({ project: project('v3'), baseUpdatedAt: r1.updatedAt }) })
  expect(stale.status).toBe(409)
  expect((await stale.json()).updatedBy).toBe('관리자')

  const list = await (await call(viewer, '/api/projects')).json()
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ name: 'v2', updatedBy: '관리자', updatedAt: r2.updatedAt })

  const hist = await (await call(viewer, '/api/projects/show-1/history')).json()
  expect(hist).toHaveLength(1)
  expect((await (await call(viewer, `/api/projects/show-1/versions/${hist[0].version}`)).json()).name).toBe('v1')

  expect((await call(editor, '/api/projects/show-1', { method: 'DELETE' })).status).toBe(403)
  expect((await call(admin, '/api/projects/..%2Fusers', {})).status).toBe(400)
  expect((await call(admin, '/api/projects/show-1', { method: 'DELETE' })).status).toBe(200)
})
