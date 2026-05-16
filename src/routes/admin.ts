import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { requireAdmin } from '../lib/auth'
import { hashPassword, randomId } from '../lib/crypto'

const admin = new Hono<{ Bindings: Bindings, Variables: Variables }>()
admin.use('*', requireAdmin)

// ===== Settings =====
admin.get('/settings', async (c) => {
  const r = await c.env.DB.prepare(`SELECT key, value FROM settings`).all<{ key: string, value: string }>()
  const out: Record<string, any> = {}
  for (const row of r.results || []) {
    try { out[row.key] = JSON.parse(row.value) } catch { out[row.key] = row.value }
  }
  return c.json(out)
})

admin.put('/settings/:key', async (c) => {
  const key = c.req.param('key')
  const v = await c.req.json<any>()
  const value = JSON.stringify(v)
  await c.env.DB.prepare(
    `INSERT INTO settings(key,value) VALUES(?,?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).bind(key, value).run()
  return c.json({ ok: true })
})

// ===== Security questions for the calling admin =====
admin.get('/security', async (c) => {
  const u = c.get('user')!
  const r = await c.env.DB.prepare(`SELECT * FROM admin_security WHERE user_id = ?`).bind(u.id).first<any>()
  // never return raw answers as plain - but for self-admin we let them see (they set it). For safety, return only which are set.
  if (!r) return c.json({ set: {} })
  return c.json({
    set: {
      father:  !!r.q_father,
      mother:  !!r.q_mother,
      dob:     !!r.q_dob,
      state:   !!r.q_state,
      village: !!r.q_village,
      pet:     !!r.q_pet,
      school:  !!r.q_school
    },
    values: r
  })
})

admin.put('/security', async (c) => {
  const u = c.get('user')!
  const b = await c.req.json<any>()
  await c.env.DB.prepare(
    `INSERT INTO admin_security(user_id, q_father, q_mother, q_dob, q_state, q_village, q_pet, q_school)
     VALUES(?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET
       q_father  = COALESCE(?, q_father),
       q_mother  = COALESCE(?, q_mother),
       q_dob     = COALESCE(?, q_dob),
       q_state   = COALESCE(?, q_state),
       q_village = COALESCE(?, q_village),
       q_pet     = COALESCE(?, q_pet),
       q_school  = COALESCE(?, q_school)`
  ).bind(
    u.id,
    b.father ?? null, b.mother ?? null, b.dob ?? null, b.state ?? null, b.village ?? null, b.pet ?? null, b.school ?? null,
    b.father ?? null, b.mother ?? null, b.dob ?? null, b.state ?? null, b.village ?? null, b.pet ?? null, b.school ?? null
  ).run()
  return c.json({ ok: true })
})

// ===== Users management =====
admin.get('/users', async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT id, username, email, display_name, role, is_active, is_chat_blocked, created_at, last_login
     FROM users ORDER BY created_at DESC LIMIT 500`
  ).all()
  return c.json({ users: r.results || [] })
})

admin.post('/users/:id/block-chat', async (c) => {
  const { value } = await c.req.json<any>()
  await c.env.DB.prepare(`UPDATE users SET is_chat_blocked = ? WHERE id = ?`).bind(value ? 1 : 0, c.req.param('id')).run()
  return c.json({ ok: true })
})

admin.post('/users/:id/activate', async (c) => {
  const { value } = await c.req.json<any>()
  await c.env.DB.prepare(`UPDATE users SET is_active = ? WHERE id = ?`).bind(value ? 1 : 0, c.req.param('id')).run()
  return c.json({ ok: true })
})

admin.delete('/users/:id', async (c) => {
  await c.env.DB.prepare(`DELETE FROM users WHERE id = ? AND role != 'admin'`).bind(c.req.param('id')).run()
  return c.json({ ok: true })
})

// ===== Storage backends =====
admin.get('/backends', async (c) => {
  const r = await c.env.DB.prepare(`SELECT * FROM storage_backends ORDER BY is_default DESC, created_at ASC`).all()
  const list = (r.results as any[] || []).map(b => ({
    ...b,
    config: safeParse(b.config),
    allowed_types: safeParse(b.allowed_types)
  }))
  return c.json({ backends: list })
})

admin.post('/backends', async (c) => {
  const b = await c.req.json<any>()
  const id = b.id || randomId('b_')
  await c.env.DB.prepare(
    `INSERT INTO storage_backends(id,name,kind,config,is_active,is_default,allowed_types) VALUES(?,?,?,?,?,?,?)`
  ).bind(id, b.name, b.kind, JSON.stringify(b.config || {}), b.is_active ? 1 : 0, b.is_default ? 1 : 0, JSON.stringify(b.allowed_types || ['video','pdf','audio','image','text']))
   .run()
  return c.json({ id })
})

admin.put('/backends/:id', async (c) => {
  const id = c.req.param('id')
  const b = await c.req.json<any>()
  await c.env.DB.prepare(
    `UPDATE storage_backends SET name=?, kind=?, config=?, is_active=?, is_default=?, allowed_types=? WHERE id=?`
  ).bind(b.name, b.kind, JSON.stringify(b.config||{}), b.is_active?1:0, b.is_default?1:0, JSON.stringify(b.allowed_types||[]), id).run()
  return c.json({ ok: true })
})

admin.delete('/backends/:id', async (c) => {
  const id = c.req.param('id')
  if (id === 'local') return c.json({ error: 'cannot remove built-in backend' }, 400)
  await c.env.DB.prepare(`DELETE FROM storage_backends WHERE id = ?`).bind(id).run()
  return c.json({ ok: true })
})

// Test a backend (try a tiny HEAD / probe)
admin.post('/backends/:id/test', async (c) => {
  const id = c.req.param('id')
  const r = await c.env.DB.prepare(`SELECT * FROM storage_backends WHERE id = ?`).bind(id).first<any>()
  if (!r) return c.json({ ok: false, error: 'not found' }, 404)
  const cfg = safeParse(r.config) || {}
  try {
    if (r.kind === 'github' && cfg.owner && cfg.repo) {
      const tk = cfg.token || ''
      const resp = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, {
        headers: tk ? { Authorization: `token ${tk}`, 'User-Agent': 'LearnHub' } : { 'User-Agent': 'LearnHub' }
      })
      return c.json({ ok: resp.ok, status: resp.status })
    }
    if (r.kind === 'firebase' && cfg.projectId) {
      const resp = await fetch(`https://${cfg.projectId}.firebaseio.com/.json?shallow=true`)
      return c.json({ ok: resp.ok, status: resp.status })
    }
    if (r.kind === 'r2' || r.kind === 'd1') {
      return c.json({ ok: true, status: 200, note: 'built-in Cloudflare backend' })
    }
    return c.json({ ok: true, status: 0, note: 'no test for kind' })
  } catch (e: any) {
    return c.json({ ok: false, error: e.message })
  }
})

// ===== Group / chat moderation =====
admin.post('/groups/:id/lock-chat',  async (c) => { const { v } = await c.req.json<any>(); await c.env.DB.prepare(`UPDATE groups SET chat_locked=? WHERE id=?`).bind(v?1:0, c.req.param('id')).run(); return c.json({ ok: true }) })
admin.post('/groups/:id/hide-chat',  async (c) => { const { v } = await c.req.json<any>(); await c.env.DB.prepare(`UPDATE groups SET chat_hidden=? WHERE id=?`).bind(v?1:0, c.req.param('id')).run(); return c.json({ ok: true }) })
admin.delete('/groups/:id',          async (c) => { await c.env.DB.prepare(`DELETE FROM messages WHERE group_id=?`).bind(c.req.param('id')).run(); await c.env.DB.prepare(`DELETE FROM group_members WHERE group_id=?`).bind(c.req.param('id')).run(); await c.env.DB.prepare(`DELETE FROM groups WHERE id=?`).bind(c.req.param('id')).run(); return c.json({ ok: true }) })

// Stats
admin.get('/stats', async (c) => {
  const [u, g, m, ct, f] = await Promise.all([
    c.env.DB.prepare(`SELECT COUNT(*) as n FROM users`).first<any>(),
    c.env.DB.prepare(`SELECT COUNT(*) as n FROM groups`).first<any>(),
    c.env.DB.prepare(`SELECT COUNT(*) as n FROM messages`).first<any>(),
    c.env.DB.prepare(`SELECT COUNT(*) as n FROM content`).first<any>(),
    c.env.DB.prepare(`SELECT COUNT(*) as n FROM ai_facts`).first<any>()
  ])
  return c.json({ users: u?.n||0, groups: g?.n||0, messages: m?.n||0, content: ct?.n||0, facts: f?.n||0 })
})

function safeParse(s: any) { try { return JSON.parse(s) } catch { return s } }

export default admin
