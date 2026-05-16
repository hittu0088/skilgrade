import { Hono } from 'hono'
import type { Bindings, Variables } from '../lib/types'
import { requireAuth } from '../lib/auth'
import { jarvisRespond } from '../lib/ai'

const ai = new Hono<{ Bindings: Bindings, Variables: Variables }>()

ai.use('*', requireAuth)

ai.post('/chat', async (c) => {
  const u = c.get('user')!
  const { text } = await c.req.json<any>()
  if (!text || typeof text !== 'string') return c.json({ error: 'text required' }, 400)

  const settingsR = await c.env.DB.prepare(`SELECT value FROM settings WHERE key='ai'`).first<any>()
  const cfg = settingsR ? JSON.parse(settingsR.value) : { enabled: true, searchWeb: true }
  if (cfg.enabled === false) return c.json({ error: 'AI is disabled by admin' }, 403)

  const userRow = await c.env.DB.prepare(`SELECT username, display_name FROM users WHERE id = ?`).bind(u.id).first<any>()
  const name = userRow?.display_name || userRow?.username

  const resp = await jarvisRespond({ env: c.env, text, userName: name, canSearchWeb: cfg.searchWeb !== false })
  return c.json(resp)
})

// Brain status (admin or self curiosity)
ai.get('/brain', async (c) => {
  const concepts = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ai_concepts`).first<any>()
  const facts    = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ai_facts`).first<any>()
  const assoc    = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ai_associations`).first<any>()
  const top      = await c.env.DB.prepare(`SELECT token, freq FROM ai_concepts ORDER BY freq DESC LIMIT 20`).all()
  return c.json({ concepts: concepts?.n||0, facts: facts?.n||0, associations: assoc?.n||0, topTokens: top.results || [] })
})

export default ai
