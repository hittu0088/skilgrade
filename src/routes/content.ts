import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { requireAuth } from '../lib/auth'
import { randomId } from '../lib/crypto'

const content = new Hono<{ Bindings: Bindings, Variables: Variables }>()
content.use('*', requireAuth)

// List content (public + own + group's)
content.get('/', async (c) => {
  const u = c.get('user')!
  const type = c.req.query('type')
  const gid  = c.req.query('group_id')
  let sql = `SELECT c.*, u.username AS owner_name, sb.name AS backend_name, sb.kind AS backend_kind
             FROM content c
             LEFT JOIN users u ON u.id = c.owner_id
             LEFT JOIN storage_backends sb ON sb.id = c.backend_id
             WHERE (c.is_public = 1 OR c.owner_id = ?)`
  const binds: any[] = [u.id]
  if (type) { sql += ` AND c.type = ?`; binds.push(type) }
  if (gid)  { sql += ` AND c.group_id = ?`; binds.push(gid) }
  sql += ` ORDER BY c.created_at DESC LIMIT 500`
  const r = await c.env.DB.prepare(sql).bind(...binds).all()
  return c.json({ content: r.results || [] })
})

// Get one
content.get('/:id', async (c) => {
  const u = c.get('user')!
  const r = await c.env.DB.prepare(`SELECT * FROM content WHERE id = ?`).bind(c.req.param('id')).first<any>()
  if (!r) return c.json({ error: 'not found' }, 404)
  if (!r.is_public && r.owner_id !== u.id && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  return c.json({ content: r })
})

// Create (already-uploaded) content record with a URL.
// (For "local" backend we upload via the /upload route below.)
content.post('/', async (c) => {
  const u = c.get('user')!
  const b = await c.req.json<any>()
  const id = randomId('c_')
  const backendId = b.backend_id || 'local'
  const back = await c.env.DB.prepare(`SELECT allowed_types, is_active FROM storage_backends WHERE id = ?`).bind(backendId).first<any>()
  if (!back || !back.is_active) return c.json({ error: 'backend invalid or inactive' }, 400)
  const allowed: string[] = JSON.parse(back.allowed_types || '[]')
  if (allowed.length && !allowed.includes(b.type)) return c.json({ error: `backend doesn't accept ${b.type}` }, 400)

  await c.env.DB.prepare(
    `INSERT INTO content(id, owner_id, title, description, type, url, size_bytes, backend_id, group_id, is_public)
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, u.id, b.title || 'Untitled', b.description || '', b.type, b.url, b.size_bytes || 0, backendId, b.group_id || null, b.is_public === false ? 0 : 1).run()
  return c.json({ id, url: b.url })
})

// Delete
content.delete('/:id', async (c) => {
  const u = c.get('user')!
  const r = await c.env.DB.prepare(`SELECT * FROM content WHERE id = ?`).bind(c.req.param('id')).first<any>()
  if (!r) return c.json({ error: 'not found' }, 404)
  if (r.owner_id !== u.id && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  // Best-effort cleanup on R2
  if (r.backend_id === 'local' && r.url.startsWith('/api/files/')) {
    const key = r.url.replace('/api/files/', '')
    try { await c.env.R2.delete(key) } catch {}
  }
  await c.env.DB.prepare(`DELETE FROM content WHERE id = ?`).bind(c.req.param('id')).run()
  return c.json({ ok: true })
})

// --- Direct upload to local R2 backend ---
content.post('/upload', async (c) => {
  const u = c.get('user')!
  const ct = c.req.header('Content-Type') || ''
  if (!ct.startsWith('multipart/form-data')) return c.json({ error: 'multipart required' }, 400)
  const form = await c.req.formData()
  const file = form.get('file') as File | null
  const title = (form.get('title') as string) || file?.name || 'Untitled'
  const description = (form.get('description') as string) || ''
  const type = (form.get('type') as string) || guessType(file?.type || file?.name || '')
  const backendId = (form.get('backend_id') as string) || 'local'
  const groupId = (form.get('group_id') as string) || null
  const isPublic = (form.get('is_public') as string) !== '0'
  if (!file) return c.json({ error: 'no file' }, 400)

  const back = await c.env.DB.prepare(`SELECT allowed_types, is_active, kind FROM storage_backends WHERE id = ?`).bind(backendId).first<any>()
  if (!back || !back.is_active) return c.json({ error: 'backend invalid' }, 400)
  const allowed: string[] = JSON.parse(back.allowed_types || '[]')
  if (allowed.length && !allowed.includes(type)) return c.json({ error: `backend doesn't accept ${type}` }, 400)

  // For local kind, save into R2 and produce a /api/files/* URL
  let url = ''
  let key = ''
  if (back.kind === 'r2' || backendId === 'local') {
    key = `${type}/${Date.now()}-${randomId('').slice(0,8)}-${(file.name || 'file').replace(/[^\w.\-]+/g,'_')}`
    const buf = await file.arrayBuffer()
    try {
      await c.env.R2.put(key, buf, { httpMetadata: { contentType: file.type || 'application/octet-stream' } })
      url = `/api/files/${key}`
    } catch (e: any) {
      // R2 not bound locally? fall back to data URL stored in D1 (small files only)
      if (buf.byteLength > 1_500_000) return c.json({ error: 'R2 not available and file too large for inline storage' }, 500)
      const b64 = bufferToBase64(buf)
      url = `data:${file.type || 'application/octet-stream'};base64,${b64}`
    }
  } else {
    return c.json({ error: 'this backend kind does not support direct upload via this endpoint; configure externally and POST /api/content with a url' }, 400)
  }

  const id = randomId('c_')
  await c.env.DB.prepare(
    `INSERT INTO content(id, owner_id, title, description, type, url, size_bytes, backend_id, group_id, is_public)
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, u.id, title, description, type, url, file.size || 0, backendId, groupId, isPublic ? 1 : 0).run()
  return c.json({ id, url, type })
})

function guessType(s: string): string {
  s = s.toLowerCase()
  if (s.includes('video') || /\.(mp4|webm|mov|mkv)$/.test(s)) return 'video'
  if (s.includes('pdf')   || /\.pdf$/.test(s)) return 'pdf'
  if (s.includes('audio') || /\.(mp3|wav|m4a|ogg)$/.test(s)) return 'audio'
  if (s.includes('image') || /\.(png|jpe?g|gif|webp|svg)$/.test(s)) return 'image'
  return 'text'
}
function bufferToBase64(buf: ArrayBuffer) {
  let bin = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

export default content
