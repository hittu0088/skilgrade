import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { requireAuth } from '../lib/auth'
import { hashPassword, verifyPassword, randomId } from '../lib/crypto'
import { jarvisRespond, tokenize, ingestConcepts } from '../lib/ai'

const groups = new Hono<{ Bindings: Bindings, Variables: Variables }>()
groups.use('*', requireAuth)

// List groups (public + ones I'm a member of)
groups.get('/', async (c) => {
  const u = c.get('user')!
  const r = await c.env.DB.prepare(
    `SELECT g.id, g.name, g.description, g.is_public, g.owner_id, g.ai_enabled, g.chat_locked, g.chat_hidden,
            (g.password_hash IS NOT NULL) AS has_password,
            (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
            EXISTS(SELECT 1 FROM group_members WHERE group_id = g.id AND user_id = ?) AS is_member
       FROM groups g
       WHERE g.is_public = 1
          OR g.owner_id = ?
          OR EXISTS(SELECT 1 FROM group_members WHERE group_id = g.id AND user_id = ?)
       ORDER BY g.created_at DESC LIMIT 200`
  ).bind(u.id, u.id, u.id).all()
  return c.json({ groups: r.results || [] })
})

// Create a group
groups.post('/', async (c) => {
  const u = c.get('user')!
  const b = await c.req.json<any>()
  const id = randomId('g_')
  let pwHash: string | null = null
  if (b.password) pwHash = await hashPassword(b.password)
  await c.env.DB.prepare(
    `INSERT INTO groups(id,name,description,is_public,password_hash,owner_id,ai_enabled)
     VALUES(?,?,?,?,?,?,?)`
  ).bind(id, b.name || 'New Group', b.description || '', b.is_public ? 1 : 0, pwHash, u.id, b.ai_enabled ? 1 : 0).run()
  await c.env.DB.prepare(
    `INSERT INTO group_members(group_id,user_id,role) VALUES(?,?, 'owner')`
  ).bind(id, u.id).run()
  return c.json({ id })
})

// Join group (with password if needed)
groups.post('/:id/join', async (c) => {
  const u = c.get('user')!
  const id = c.req.param('id')
  const { password } = await c.req.json<any>().catch(() => ({}))
  const g = await c.env.DB.prepare(`SELECT * FROM groups WHERE id = ?`).bind(id).first<any>()
  if (!g) return c.json({ error: 'not found' }, 404)
  if (g.password_hash) {
    if (!password) return c.json({ error: 'password required' }, 401)
    if (!await verifyPassword(password, g.password_hash)) return c.json({ error: 'wrong password' }, 401)
  }
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO group_members(group_id,user_id,role) VALUES(?,?, 'member')`
  ).bind(id, u.id).run()
  return c.json({ ok: true })
})

// Leave
groups.post('/:id/leave', async (c) => {
  const u = c.get('user')!
  await c.env.DB.prepare(
    `DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND role != 'owner'`
  ).bind(c.req.param('id'), u.id).run()
  return c.json({ ok: true })
})

// Group details
groups.get('/:id', async (c) => {
  const u = c.get('user')!
  const id = c.req.param('id')
  const g = await c.env.DB.prepare(
    `SELECT g.*, (g.password_hash IS NOT NULL) AS has_password FROM groups g WHERE id = ?`
  ).bind(id).first<any>()
  if (!g) return c.json({ error: 'not found' }, 404)
  const m = await c.env.DB.prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`).bind(id, u.id).first()
  if (!g.is_public && !m && g.owner_id !== u.id && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  delete g.password_hash
  const members = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.photo_url, gm.role
       FROM group_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? LIMIT 100`
  ).bind(id).all()
  return c.json({ group: g, members: members.results || [], is_member: !!m })
})

// Update group (owner only)
groups.put('/:id', async (c) => {
  const u = c.get('user')!
  const id = c.req.param('id')
  const g = await c.env.DB.prepare(`SELECT owner_id FROM groups WHERE id = ?`).bind(id).first<any>()
  if (!g) return c.json({ error: 'not found' }, 404)
  if (g.owner_id !== u.id && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  const b = await c.req.json<any>()
  let pwHashUpdate = ''
  let pwBind: any[] = []
  if (b.password !== undefined) {
    if (b.password === null || b.password === '') {
      pwHashUpdate = ', password_hash = NULL'
    } else {
      pwHashUpdate = ', password_hash = ?'
      pwBind = [await hashPassword(b.password)]
    }
  }
  await c.env.DB.prepare(
    `UPDATE groups SET
       name        = COALESCE(?, name),
       description = COALESCE(?, description),
       is_public   = COALESCE(?, is_public),
       ai_enabled  = COALESCE(?, ai_enabled)
       ${pwHashUpdate}
     WHERE id = ?`
  ).bind(b.name ?? null, b.description ?? null, b.is_public === undefined ? null : (b.is_public?1:0), b.ai_enabled === undefined ? null : (b.ai_enabled?1:0), ...pwBind, id).run()
  return c.json({ ok: true })
})

// Messages
groups.get('/:id/messages', async (c) => {
  const u = c.get('user')!
  const id = c.req.param('id')
  const g = await c.env.DB.prepare(`SELECT * FROM groups WHERE id = ?`).bind(id).first<any>()
  if (!g) return c.json({ error: 'not found' }, 404)
  const m = await c.env.DB.prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`).bind(id, u.id).first()
  if (!g.is_public && !m && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  if (g.chat_hidden && u.role !== 'admin') return c.json({ messages: [], hidden: true })

  const limit = Math.min(parseInt(c.req.query('limit') || '100'), 300)
  const r = await c.env.DB.prepare(
    `SELECT id, user_id, username, content, is_ai, attachment_id, created_at
       FROM messages WHERE group_id = ? ORDER BY created_at DESC LIMIT ?`
  ).bind(id, limit).all()
  return c.json({ messages: (r.results || []).reverse() })
})

// Send message
groups.post('/:id/messages', async (c) => {
  const u = c.get('user')!
  const id = c.req.param('id')
  const b = await c.req.json<any>()
  const text: string = (b.content || '').trim()
  if (!text) return c.json({ error: 'empty' }, 400)

  // Block chat?
  const me = await c.env.DB.prepare(`SELECT is_chat_blocked FROM users WHERE id = ?`).bind(u.id).first<any>()
  if (me?.is_chat_blocked) return c.json({ error: 'you are blocked from chat' }, 403)

  const g = await c.env.DB.prepare(`SELECT * FROM groups WHERE id = ?`).bind(id).first<any>()
  if (!g) return c.json({ error: 'not found' }, 404)
  if (g.chat_locked) return c.json({ error: 'chat is locked' }, 403)
  if (g.chat_hidden && u.role !== 'admin') return c.json({ error: 'chat hidden' }, 403)
  const m = await c.env.DB.prepare(`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`).bind(id, u.id).first()
  if (!g.is_public && !m && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)

  const userRow = await c.env.DB.prepare(`SELECT username, display_name FROM users WHERE id = ?`).bind(u.id).first<any>()
  const username = userRow?.display_name || userRow?.username || u.username

  const msgId = randomId('m_')
  await c.env.DB.prepare(
    `INSERT INTO messages(id,group_id,user_id,username,content,is_ai,attachment_id) VALUES(?,?,?,?,?,0,?)`
  ).bind(msgId, id, u.id, username, text, b.attachment_id || null).run()

  // Learn from PUBLIC groups only (AI training rule)
  if (g.is_public) {
    const tokens = tokenize(text)
    await ingestConcepts(c.env.DB, tokens)
  }

  // AI responds when:
  //  - group has ai_enabled = 1 AND
  //  - message starts with @ai / @jarvis OR ends with '?'
  let aiMsg: any = null
  if (g.ai_enabled) {
    const triggers = /^@(ai|jarvis)\b/i.test(text) || text.trim().endsWith('?')
    if (triggers) {
      const cleaned = text.replace(/^@(ai|jarvis)\s*/i, '')
      const settingsR = await c.env.DB.prepare(`SELECT value FROM settings WHERE key='ai'`).first<any>()
      const aiCfg = settingsR ? JSON.parse(settingsR.value) : {}
      const resp = await jarvisRespond({ env: c.env, text: cleaned, userName: username, canSearchWeb: aiCfg.searchWeb !== false })
      const aId = randomId('m_')
      await c.env.DB.prepare(
        `INSERT INTO messages(id,group_id,user_id,username,content,is_ai) VALUES(?,?, 'ai', 'Jarvis', ?, 1)`
      ).bind(aId, id, resp.reply).run()
      aiMsg = { id: aId, user_id: 'ai', username: 'Jarvis', content: resp.reply, is_ai: 1, created_at: new Date().toISOString() }
    }
  }

  return c.json({ id: msgId, ai: aiMsg })
})

// Delete a message (owner of message or group owner or admin)
groups.delete('/:gid/messages/:mid', async (c) => {
  const u = c.get('user')!
  const gid = c.req.param('gid'); const mid = c.req.param('mid')
  const msg = await c.env.DB.prepare(`SELECT user_id FROM messages WHERE id = ? AND group_id = ?`).bind(mid, gid).first<any>()
  if (!msg) return c.json({ error: 'not found' }, 404)
  const g = await c.env.DB.prepare(`SELECT owner_id FROM groups WHERE id = ?`).bind(gid).first<any>()
  if (msg.user_id !== u.id && g?.owner_id !== u.id && u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  await c.env.DB.prepare(`DELETE FROM messages WHERE id = ?`).bind(mid).run()
  return c.json({ ok: true })
})

export default groups
