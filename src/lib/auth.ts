import type { Context, MiddlewareHandler } from 'hono'
import type { Bindings, Variables, UserRow } from './types'

export async function getUserFromToken(c: Context<{ Bindings: Bindings, Variables: Variables }>) {
  const auth = c.req.header('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : c.req.query('token') || ''
  if (!token) return null
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.role FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > datetime('now') AND u.is_active = 1`
  ).bind(token).first<{ id: string, username: string, role: 'admin'|'user' }>()
  return row || null
}

export const requireAuth: MiddlewareHandler<{ Bindings: Bindings, Variables: Variables }> = async (c, next) => {
  const u = await getUserFromToken(c)
  if (!u) return c.json({ error: 'unauthorized' }, 401)
  c.set('user', u)
  await next()
}

export const requireAdmin: MiddlewareHandler<{ Bindings: Bindings, Variables: Variables }> = async (c, next) => {
  const u = await getUserFromToken(c)
  if (!u) return c.json({ error: 'unauthorized' }, 401)
  if (u.role !== 'admin') return c.json({ error: 'forbidden' }, 403)
  c.set('user', u)
  await next()
}
