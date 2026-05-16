import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { requireAuth } from '../lib/auth'
import { hashPassword, verifyPassword } from '../lib/crypto'

const users = new Hono<{ Bindings: Bindings, Variables: Variables }>()

users.use('*', requireAuth)

// Update profile (display name, email, phone, bio, photoURL)
users.put('/me', async (c) => {
  const u = c.get('user')!
  const b = await c.req.json<any>()
  await c.env.DB.prepare(
    `UPDATE users SET
       display_name = COALESCE(?, display_name),
       email        = COALESCE(?, email),
       phone        = COALESCE(?, phone),
       bio          = COALESCE(?, bio),
       photo_url    = COALESCE(?, photo_url)
     WHERE id = ?`
  ).bind(b.displayName ?? null, b.email ?? null, b.phone ?? null, b.bio ?? null, b.photoURL ?? null, u.id).run()
  return c.json({ ok: true })
})

// Change username
users.put('/me/username', async (c) => {
  const u = c.get('user')!
  const { username } = await c.req.json<any>()
  if (!username || username.length < 3) return c.json({ error: 'too short' }, 400)
  const exists = await c.env.DB.prepare(`SELECT id FROM users WHERE username = ? AND id != ?`).bind(username, u.id).first()
  if (exists) return c.json({ error: 'username taken' }, 409)
  await c.env.DB.prepare(`UPDATE users SET username = ? WHERE id = ?`).bind(username, u.id).run()
  return c.json({ ok: true })
})

// Change password
users.put('/me/password', async (c) => {
  const u = c.get('user')!
  const { current, next } = await c.req.json<any>()
  if (!next || next.length < 4) return c.json({ error: 'password too short' }, 400)
  const row = await c.env.DB.prepare(`SELECT password_hash FROM users WHERE id = ?`).bind(u.id).first<any>()
  if (!row) return c.json({ error: 'not found' }, 404)
  if (!await verifyPassword(current || '', row.password_hash)) return c.json({ error: 'wrong current password' }, 401)
  const h = await hashPassword(next)
  await c.env.DB.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).bind(h, u.id).run()
  // invalidate other sessions
  return c.json({ ok: true })
})

export default users
