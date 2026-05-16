import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import { renderer } from './renderer'
import type { Bindings, Variables } from './lib/types'
import { hashPassword, randomId } from './lib/crypto'

import authRoutes    from './routes/auth'
import usersRoutes   from './routes/users'
import adminRoutes   from './routes/admin'
import groupsRoutes  from './routes/groups'
import aiRoutes      from './routes/ai'
import contentRoutes from './routes/content'

const app = new Hono<{ Bindings: Bindings, Variables: Variables }>()

app.use('*', logger())
app.use('/api/*', cors({ origin: '*', allowMethods: ['GET','POST','PUT','DELETE','OPTIONS'] }))

// First-boot bootstrap: ensure default admin exists.
// Username: admin   Password: admin1234  (admin is forced to change pw + set security questions after first login)
app.use('/api/*', async (c, next) => {
  try {
    const r = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin'`).first<any>()
    if (!r || r.n === 0) {
      const id = randomId('u_')
      const pw = await hashPassword('admin1234')
      await c.env.DB.prepare(
        `INSERT INTO users(id,username,password_hash,display_name,role) VALUES(?, 'admin', ?, 'Administrator', 'admin')`
      ).bind(id, pw).run()
      // seed default security questions matching legacy expectation
      await c.env.DB.prepare(
        `INSERT OR REPLACE INTO admin_security(user_id,q_father,q_mother,q_dob,q_state,q_village)
         VALUES(?, 'devender', 'shashi', '30/01/10', 'haryana', 'home')`
      ).bind(id).run()
    }
  } catch {}
  await next()
})

app.route('/api/auth',    authRoutes)
app.route('/api/users',   usersRoutes)
app.route('/api/admin',   adminRoutes)
app.route('/api/groups',  groupsRoutes)
app.route('/api/ai',      aiRoutes)
app.route('/api/content', contentRoutes)

// R2 file serve
app.get('/api/files/:type/:rest', async (c) => {
  const key = `${c.req.param('type')}/${c.req.param('rest')}`
  try {
    const obj = await c.env.R2.get(key)
    if (!obj) return c.notFound()
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000'
      }
    })
  } catch {
    return c.notFound()
  }
})

// Health
app.get('/api/health', (c) => c.json({ ok: true, time: new Date().toISOString() }))

app.use(renderer)

// Render the SPA shell
app.get('*', (c) => {
  return c.render(<App />)
})

function App() {
  return (
    <div id="app">
      <div id="loading-screen">
        <div class="splash">
          <div class="spinner"></div>
          <h1>LearnHub</h1>
          <p>Loading your dashboard…</p>
        </div>
      </div>
    </div>
  )
}

export default app
