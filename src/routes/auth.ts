import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { hashPassword, verifyPassword, randomId, randomToken } from '../lib/crypto'

const auth = new Hono<{ Bindings: Bindings, Variables: Variables }>()

// Public config so frontend can render the right login form
auth.get('/config', async (c) => {
  const r = await c.env.DB.prepare(`SELECT value FROM settings WHERE key = 'login'`).first<{ value: string }>()
  const login = r ? JSON.parse(r.value) : { username_password: true }
  const appR = await c.env.DB.prepare(`SELECT value FROM settings WHERE key = 'app'`).first<{ value: string }>()
  const app = appR ? JSON.parse(appR.value) : { appName: 'LearnHub' }
  // If any provider is enabled, hide plain user/pass per user's spec
  const anyProvider = login.google || login.github || login.phone || login.email_password
  return c.json({
    app,
    login: {
      ...login,
      // effective: if any provider enabled, force-hide plain user/pass for normal users
      show_username_password: !anyProvider && login.username_password !== false
    }
  })
})

// Register a new user (normal user)
auth.post('/register', async (c) => {
  const body = await c.req.json<any>()
  const username = (body.username || '').trim()
  const password = body.password || ''
  const email    = body.email?.trim() || null
  const display  = body.displayName?.trim() || username
  if (username.length < 3 || password.length < 4) return c.json({ error: 'username/password too short' }, 400)

  const existing = await c.env.DB.prepare(`SELECT id FROM users WHERE username = ?`).bind(username).first()
  if (existing) return c.json({ error: 'username already taken' }, 409)

  const id = randomId('u_')
  const hash = await hashPassword(password)
  await c.env.DB.prepare(
    `INSERT INTO users(id,username,email,password_hash,display_name,role) VALUES(?,?,?,?,?,'user')`
  ).bind(id, username, email, hash, display).run()

  const token = randomToken()
  await c.env.DB.prepare(
    `INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?, datetime('now','+30 day'))`
  ).bind(token, id).run()
  return c.json({ token, user: { id, username, displayName: display, role: 'user' } })
})

// Login (username+password or email+password)
auth.post('/login', async (c) => {
  const body = await c.req.json<any>()
  const ident = (body.username || body.email || '').trim()
  const password = body.password || ''
  if (!ident || !password) return c.json({ error: 'missing credentials' }, 400)

  const row = await c.env.DB.prepare(
    `SELECT * FROM users WHERE username = ? OR email = ?`
  ).bind(ident, ident).first<any>()
  if (!row) return c.json({ error: 'invalid credentials' }, 401)
  if (!row.is_active) return c.json({ error: 'account disabled' }, 403)

  const ok = await verifyPassword(password, row.password_hash)
  if (!ok) return c.json({ error: 'invalid credentials' }, 401)

  // Admin needs the extra step: return a challenge token instead
  if (row.role === 'admin') {
    const sec = await c.env.DB.prepare(`SELECT * FROM admin_security WHERE user_id = ?`).bind(row.id).first<any>()
    if (sec) {
      // build challenge from a random subset of available questions
      const available: { key: string, label: string }[] = []
      if (sec.q_father)  available.push({ key: 'q_father',  label: "Father's name?" })
      if (sec.q_mother)  available.push({ key: 'q_mother',  label: "Mother's name?" })
      if (sec.q_dob)     available.push({ key: 'q_dob',     label: 'Date of birth (DD/MM/YY)?' })
      if (sec.q_state)   available.push({ key: 'q_state',   label: 'Home state?' })
      if (sec.q_village) available.push({ key: 'q_village', label: 'Village/town?' })
      if (sec.q_pet)     available.push({ key: 'q_pet',     label: 'Favourite pet?' })
      if (sec.q_school)  available.push({ key: 'q_school',  label: 'School name?' })

      if (available.length > 0) {
        const pick = available.sort(() => Math.random() - 0.5).slice(0, Math.min(3, available.length))
        const challenge = randomToken()
        await c.env.KV.put(`adminchallenge:${challenge}`, JSON.stringify({ uid: row.id, keys: pick.map(p => p.key) }), { expirationTtl: 300 })
        return c.json({ requiresAdminVerification: true, challenge, questions: pick })
      }
    }
  }

  const token = randomToken()
  await c.env.DB.prepare(
    `INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?, datetime('now','+30 day'))`
  ).bind(token, row.id).run()
  await c.env.DB.prepare(`UPDATE users SET last_login = datetime('now') WHERE id = ?`).bind(row.id).run()
  return c.json({
    token,
    user: {
      id: row.id, username: row.username, displayName: row.display_name,
      email: row.email, role: row.role, photoURL: row.photo_url
    }
  })
})

// Admin verification step
auth.post('/verify-admin', async (c) => {
  const body = await c.req.json<any>()
  const challenge = body.challenge
  const answers   = body.answers || {}
  if (!challenge) return c.json({ error: 'missing challenge' }, 400)

  const raw = await c.env.KV.get(`adminchallenge:${challenge}`)
  if (!raw) return c.json({ error: 'challenge expired' }, 401)
  const { uid, keys } = JSON.parse(raw) as { uid: string, keys: string[] }
  const sec = await c.env.DB.prepare(`SELECT * FROM admin_security WHERE user_id = ?`).bind(uid).first<any>()
  if (!sec) return c.json({ error: 'no security questions set' }, 500)

  for (const k of keys) {
    const provided = (answers[k] || '').trim().toLowerCase()
    const expected = (sec[k] || '').trim().toLowerCase()
    if (!provided || provided !== expected) return c.json({ error: 'verification failed' }, 401)
  }

  await c.env.KV.delete(`adminchallenge:${challenge}`)

  const u = await c.env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(uid).first<any>()
  const token = randomToken()
  await c.env.DB.prepare(
    `INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?, datetime('now','+1 day'))`
  ).bind(token, uid).run()
  await c.env.DB.prepare(`UPDATE users SET last_login = datetime('now') WHERE id = ?`).bind(uid).run()
  return c.json({ token, user: { id: u.id, username: u.username, displayName: u.display_name, role: u.role } })
})

// Logout
auth.post('/logout', async (c) => {
  const auth = c.req.header('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (token) await c.env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run()
  return c.json({ ok: true })
})

// Current user
auth.get('/me', async (c) => {
  const auth = c.req.header('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return c.json({ user: null })
  const row = await c.env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > datetime('now')`
  ).bind(token).first<any>()
  if (!row) return c.json({ user: null })
  return c.json({ user: {
    id: row.id, username: row.username, displayName: row.display_name,
    email: row.email, phone: row.phone, role: row.role,
    photoURL: row.photo_url, bio: row.bio,
    isChatBlocked: !!row.is_chat_blocked
  }})
})

export default auth
