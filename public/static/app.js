// =====================================================================
// LearnHub SPA — single-file vanilla JS
// =====================================================================

const API = (path, opts = {}) => {
  const token = localStorage.getItem('lh_token')
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) }
  if (token) headers['Authorization'] = `Bearer ${token}`
  return fetch(`/api${path}`, { ...opts, headers })
    .then(async (r) => {
      const ct = r.headers.get('Content-Type') || ''
      const body = ct.includes('application/json') ? await r.json() : await r.text()
      if (!r.ok) throw Object.assign(new Error(body?.error || `HTTP ${r.status}`), { status: r.status, body })
      return body
    })
}
const UPLOAD = (path, formData) => {
  const token = localStorage.getItem('lh_token')
  return fetch(`/api${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData
  }).then(async (r) => {
    const ct = r.headers.get('Content-Type') || ''
    const body = ct.includes('application/json') ? await r.json() : await r.text()
    if (!r.ok) throw Object.assign(new Error(body?.error || `HTTP ${r.status}`), { status: r.status })
    return body
  })
}

const state = {
  user: null,
  loginConfig: null,
  route: 'login',
  toastTimer: null,
  groups: [],
  currentGroup: null,
  pollTimer: null,
}

const $app = () => document.getElementById('app')

// ---------- toast ----------
function toast(msg, type = 'info') {
  let t = document.querySelector('.toast')
  if (!t) {
    t = document.createElement('div')
    t.className = 'toast'
    document.body.appendChild(t)
  }
  t.textContent = msg
  t.className = `toast show ${type}`
  clearTimeout(state.toastTimer)
  state.toastTimer = setTimeout(() => { t.className = 'toast' }, 2800)
}

// ---------- helpers ----------
function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v
    else if (k === 'html') e.innerHTML = v
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null) e.setAttribute(k, v)
  }
  for (const c of [].concat(children)) {
    if (c == null) continue
    if (typeof c === 'string') e.appendChild(document.createTextNode(c))
    else e.appendChild(c)
  }
  return e
}
function clear($) { while ($.firstChild) $.removeChild($.firstChild) }
function escapeHtml(s) { return (s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) }
function fmtTime(s) {
  if (!s) return ''
  const d = new Date(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z'))
  return d.toLocaleString()
}
function initials(name) {
  return (name || '?').split(/\s+/).map(s => s[0]).slice(0,2).join('').toUpperCase()
}

// ---------- boot ----------
window.addEventListener('DOMContentLoaded', boot)
async function boot() {
  try {
    state.loginConfig = await API('/auth/config')
    document.title = (state.loginConfig.app?.appName || 'LearnHub') + ' — Smart Learning'
    if (localStorage.getItem('lh_token')) {
      try {
        const me = await API('/auth/me')
        if (me.user) {
          state.user = me.user
          state.route = me.user.role === 'admin' ? 'admin' : 'home'
        }
      } catch { localStorage.removeItem('lh_token') }
    }
  } catch (e) {
    console.warn('config failed', e)
  } finally {
    const ls = document.getElementById('loading-screen')
    if (ls) ls.remove()
    render()
  }
}

// ============================ RENDER ============================
function render() {
  const $ = $app()
  clear($)
  if (!state.user) return renderLogin($)
  if (state.user.role === 'admin' && state.route === 'admin') return renderAdmin($)
  return renderUserApp($)
}

// ============================ LOGIN ============================
function renderLogin($) {
  const cfg = state.loginConfig?.login || { username_password: true, show_username_password: true }
  const app = state.loginConfig?.app || { appName: 'LearnHub' }

  const card = el('div', { class: 'card p-8 w-full max-w-md mx-4' })
  card.appendChild(el('div', { class: 'text-center mb-6' }, [
    el('div', { class: 'text-3xl font-extrabold bg-gradient-to-r from-indigo-400 to-fuchsia-400 bg-clip-text text-transparent' }, app.appName),
    el('p', { class: 'text-slate-400 mt-1' }, 'Smart learning + community + Jarvis AI'),
  ]))

  // Tabs: sign in / sign up
  const tabs = el('div', { class: 'tabbar mb-5' }, [
    el('button', { class: 'flex-1 active', id: 'tab-signin', onclick: () => switchTab('signin') }, 'Sign in'),
    el('button', { class: 'flex-1', id: 'tab-signup', onclick: () => switchTab('signup') }, 'Sign up')
  ])
  card.appendChild(tabs)

  // Sign in form
  const signin = el('div', { id: 'pane-signin' })
  const oauthRow = el('div', { class: 'grid grid-cols-1 gap-2 mb-3' })
  let hasProvider = false
  if (cfg.google) {
    hasProvider = true
    oauthRow.appendChild(el('button', { class: 'btn btn-ghost', onclick: () => toast('Configure Firebase web app in admin → Settings → Login providers.', 'info') }, [
      el('i', { class: 'fab fa-google text-red-400' }), 'Continue with Google'
    ]))
  }
  if (cfg.github) {
    hasProvider = true
    oauthRow.appendChild(el('button', { class: 'btn btn-ghost', onclick: () => toast('Configure GitHub OAuth in admin → Settings → Login providers.', 'info') }, [
      el('i', { class: 'fab fa-github' }), 'Continue with GitHub'
    ]))
  }
  if (cfg.phone) {
    hasProvider = true
    oauthRow.appendChild(el('button', { class: 'btn btn-ghost', onclick: () => toast('Configure Phone Auth in admin → Settings → Login providers.', 'info') }, [
      el('i', { class: 'fas fa-mobile-screen-button' }), 'Continue with phone'
    ]))
  }
  if (cfg.email_password) {
    hasProvider = true
    oauthRow.appendChild(el('button', { class: 'btn btn-ghost', onclick: () => focusEmail() }, [
      el('i', { class: 'far fa-envelope' }), 'Continue with email + password'
    ]))
  }
  if (oauthRow.childElementCount > 0) signin.appendChild(oauthRow)

  if (cfg.show_username_password) {
    signin.appendChild(el('div', { class: 'mt-3' }, [
      el('label', { class: 'label' }, 'Username or email'),
      el('input', { class: 'input', id: 'login-ident', placeholder: 'e.g. admin' }),
      el('label', { class: 'label mt-3' }, 'Password'),
      el('input', { class: 'input', id: 'login-pw', type: 'password', placeholder: '••••••••' }),
      el('button', { class: 'btn btn-primary w-full mt-4', onclick: doLogin }, [el('i',{class:'fas fa-arrow-right-to-bracket'}), 'Sign in']),
      el('p', { class: 'text-xs text-slate-500 mt-3 text-center' }, 'Default admin → admin / admin1234 (please change after first login).')
    ]))
  } else if (!hasProvider) {
    signin.appendChild(el('p', { class: 'text-amber-300 text-sm' }, 'No sign-in providers are enabled. Ask the administrator to enable at least one in the admin panel.'))
  }

  // Sign up form (hidden by default)
  const signup = el('div', { id: 'pane-signup', class: 'hidden' }, [
    el('label', { class: 'label' }, 'Choose username'),
    el('input', { class: 'input', id: 'reg-username', placeholder: 'your_username' }),
    el('label', { class: 'label mt-3' }, 'Email (optional)'),
    el('input', { class: 'input', id: 'reg-email', type: 'email', placeholder: 'you@example.com' }),
    el('label', { class: 'label mt-3' }, 'Display name'),
    el('input', { class: 'input', id: 'reg-display', placeholder: 'How others see you' }),
    el('label', { class: 'label mt-3' }, 'Password'),
    el('input', { class: 'input', id: 'reg-pw', type: 'password', placeholder: 'min 4 characters' }),
    el('button', { class: 'btn btn-primary w-full mt-4', onclick: doRegister }, [el('i',{class:'fas fa-user-plus'}), 'Create account'])
  ])

  card.appendChild(signin)
  card.appendChild(signup)

  const root = el('div', { class: 'min-h-screen flex items-center justify-center' }, card)
  $.appendChild(root)

  function switchTab(t) {
    document.getElementById('tab-signin').classList.toggle('active', t === 'signin')
    document.getElementById('tab-signup').classList.toggle('active', t === 'signup')
    document.getElementById('pane-signin').classList.toggle('hidden', t !== 'signin')
    document.getElementById('pane-signup').classList.toggle('hidden', t !== 'signup')
  }
  function focusEmail() {
    if (cfg.show_username_password) document.getElementById('login-ident')?.focus()
  }
}

async function doLogin() {
  const ident = document.getElementById('login-ident').value.trim()
  const pw = document.getElementById('login-pw').value
  if (!ident || !pw) return toast('Enter username and password', 'error')
  try {
    const r = await API('/auth/login', { method: 'POST', body: JSON.stringify({ username: ident, email: ident, password: pw }) })
    if (r.requiresAdminVerification) return showAdminVerify(r)
    localStorage.setItem('lh_token', r.token)
    state.user = r.user
    state.route = r.user.role === 'admin' ? 'admin' : 'home'
    toast('Welcome ' + (r.user.displayName || r.user.username), 'success')
    render()
  } catch (e) { toast(e.message, 'error') }
}

async function doRegister() {
  const username = document.getElementById('reg-username').value.trim()
  const email = document.getElementById('reg-email').value.trim()
  const displayName = document.getElementById('reg-display').value.trim()
  const password = document.getElementById('reg-pw').value
  try {
    const r = await API('/auth/register', { method: 'POST', body: JSON.stringify({ username, email, displayName, password }) })
    localStorage.setItem('lh_token', r.token)
    state.user = r.user
    state.route = 'home'
    toast('Account created — welcome!', 'success')
    render()
  } catch (e) { toast(e.message, 'error') }
}

function showAdminVerify(r) {
  const $ = $app(); clear($)
  const card = el('div', { class: 'card p-8 w-full max-w-md mx-4' })
  card.appendChild(el('h2', { class: 'text-xl font-bold mb-1' }, 'Admin verification'))
  card.appendChild(el('p', { class: 'text-slate-400 text-sm mb-4' }, 'Answer the following security questions to continue.'))
  const answers = {}
  r.questions.forEach(q => {
    card.appendChild(el('label', { class: 'label' }, q.label))
    const inp = el('input', { class: 'input mb-3', placeholder: '' })
    inp.addEventListener('input', () => { answers[q.key] = inp.value })
    card.appendChild(inp)
  })
  card.appendChild(el('button', { class: 'btn btn-primary w-full', onclick: async () => {
    try {
      const v = await API('/auth/verify-admin', { method: 'POST', body: JSON.stringify({ challenge: r.challenge, answers }) })
      localStorage.setItem('lh_token', v.token)
      state.user = v.user
      state.route = 'admin'
      toast('Welcome admin', 'success')
      render()
    } catch (e) { toast(e.message, 'error') }
  } }, 'Verify and continue'))
  card.appendChild(el('button', { class: 'btn btn-ghost w-full mt-2', onclick: () => render() }, 'Cancel'))
  const root = el('div', { class: 'min-h-screen flex items-center justify-center' }, card)
  $.appendChild(root)
}

// ============================ USER APP ============================
function shell($, title, actions = []) {
  const top = el('header', { class: 'sticky top-0 z-20 backdrop-blur bg-slate-950/80 border-b border-white/5' }, [
    el('div', { class: 'max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3' }, [
      el('div', { class: 'flex items-center gap-3' }, [
        el('div', { class: 'avatar' }, '🎓'),
        el('div', {}, [
          el('div', { class: 'font-bold' }, state.loginConfig?.app?.appName || 'LearnHub'),
          el('div', { class: 'text-xs text-slate-400' }, title || '')
        ])
      ]),
      el('div', { class: 'flex items-center gap-2' }, [
        ...actions,
        el('div', { class: 'flex items-center gap-2 ml-2' }, [
          el('div', { class: 'hidden sm:block text-right' }, [
            el('div', { class: 'text-sm font-semibold' }, state.user?.displayName || state.user?.username),
            el('div', { class: 'text-xs text-slate-400' }, state.user?.role === 'admin' ? 'Administrator' : 'Member')
          ]),
          el('button', { class: 'btn btn-ghost', onclick: openProfileDrawer, title: 'Profile' }, [
            el('div', { class: 'avatar' }, initials(state.user?.displayName || state.user?.username))
          ])
        ])
      ])
    ])
  ])
  $.appendChild(top)
}

function renderUserApp($) {
  const actions = []
  if (state.user.role === 'admin') {
    actions.push(el('button', { class: 'btn btn-ghost', onclick: () => { state.route = 'admin'; render() } }, [el('i',{class:'fas fa-shield-halved'}), 'Admin']))
  }
  actions.push(el('button', { class: 'btn btn-ghost', onclick: openAIDrawer, title: 'Jarvis AI' }, [el('i',{class:'fas fa-robot'}), 'Jarvis']))
  shell($, 'Welcome back', actions)

  const main = el('main', { class: 'max-w-7xl mx-auto px-4 py-6' })

  // Tab nav
  const tabs = el('div', { class: 'tabbar mb-5 w-fit' }, [
    tab('home',    'Home',    'fa-house'),
    tab('groups',  'Groups',  'fa-people-group'),
    tab('library', 'Library', 'fa-book-open'),
  ])
  function tab(id, label, icon) {
    return el('button', { class: state.route === id ? 'active' : '', onclick: () => { state.route = id; render() } }, [
      el('i', { class: 'fas ' + icon }), label
    ])
  }
  main.appendChild(tabs)

  if (state.route === 'groups')  renderGroups(main)
  else if (state.route === 'library') renderLibrary(main)
  else renderHome(main)

  $.appendChild(main)
}

// ----- Home -----
async function renderHome(main) {
  const hero = el('section', { class: 'card p-6 mb-6' }, [
    el('h2', { class: 'text-2xl font-bold' }, `Hello, ${escapeHtml(state.user.displayName || state.user.username)} 👋`),
    el('p',  { class: 'text-slate-400 mt-1' }, 'Join a group, chat with Jarvis, or open the library.'),
    el('div', { class: 'flex flex-wrap gap-2 mt-4' }, [
      el('button', { class: 'btn btn-primary', onclick: () => { state.route='groups'; render() } }, [el('i',{class:'fas fa-people-group'}), 'Explore groups']),
      el('button', { class: 'btn btn-ghost',   onclick: openAIDrawer }, [el('i',{class:'fas fa-robot'}), 'Chat with Jarvis']),
      el('button', { class: 'btn btn-ghost',   onclick: () => { state.route='library'; render() } }, [el('i',{class:'fas fa-book-open'}), 'Browse library']),
    ])
  ])
  main.appendChild(hero)

  // Recent groups
  const wrap = el('section', { class: 'grid md:grid-cols-2 gap-4' })
  try {
    const r = await API('/groups')
    const gs = (r.groups || []).slice(0, 6)
    if (gs.length === 0) {
      wrap.appendChild(el('div', { class: 'card p-6 text-slate-400 col-span-full text-center' }, 'No groups yet. Click "Explore groups" to create one.'))
    } else {
      gs.forEach(g => wrap.appendChild(groupCard(g)))
    }
  } catch (e) {
    wrap.appendChild(el('div', { class: 'card p-6 text-red-300' }, 'Error: ' + e.message))
  }
  main.appendChild(wrap)
}

// ----- Groups list/create -----
function groupCard(g) {
  return el('div', { class: 'card card-hover p-5 cursor-pointer', onclick: () => openGroup(g.id) }, [
    el('div', { class: 'flex items-start justify-between gap-3' }, [
      el('div', {}, [
        el('div', { class: 'flex items-center gap-2 mb-1' }, [
          el('div', { class: 'font-bold text-lg' }, g.name),
          g.is_public ? el('span', { class: 'badge badge-public' }, 'public') : el('span', { class: 'badge badge-private' }, 'private'),
          g.has_password ? el('span', { class: 'badge' }, [el('i',{class:'fas fa-lock mr-1'}),'pw']) : null,
          g.ai_enabled ? el('span', { class: 'badge badge-ai' }, [el('i',{class:'fas fa-robot mr-1'}),'AI']) : null,
        ]),
        el('div', { class: 'text-sm text-slate-400 line-clamp-2' }, g.description || 'No description'),
      ]),
      el('div', { class: 'text-right text-xs text-slate-500' }, [
        el('div', {}, `${g.member_count || 0} members`),
        g.is_member ? el('div', { class: 'mt-1 text-emerald-400' }, 'joined') : null
      ])
    ])
  ])
}

async function renderGroups(main) {
  const head = el('div', { class: 'flex items-center justify-between mb-4' }, [
    el('h2', { class: 'section-title' }, 'Groups'),
    el('button', { class: 'btn btn-primary', onclick: showCreateGroup }, [el('i',{class:'fas fa-plus'}), 'Create group'])
  ])
  main.appendChild(head)

  const grid = el('div', { class: 'grid md:grid-cols-2 lg:grid-cols-3 gap-4' })
  try {
    const r = await API('/groups')
    if (!r.groups.length) grid.appendChild(el('div', { class: 'card p-6 col-span-full text-center text-slate-400' }, 'No groups yet — create the first one!'))
    r.groups.forEach(g => grid.appendChild(groupCard(g)))
  } catch (e) {
    grid.appendChild(el('div', { class: 'card p-6 text-red-300' }, 'Error: ' + e.message))
  }
  main.appendChild(grid)
}

function showCreateGroup() {
  showModal('Create a group', body => {
    const f = el('div', {}, [
      el('label', { class: 'label' }, 'Group name'),
      el('input', { class: 'input', id: 'g-name' }),
      el('label', { class: 'label mt-3' }, 'Description'),
      el('textarea', { class: 'textarea', id: 'g-desc', rows: 3 }),
      el('div', { class: 'flex items-center gap-4 mt-3' }, [
        el('label', { class: 'flex items-center gap-2' }, [el('input', { type: 'checkbox', id: 'g-public', checked: 'checked' }), 'Public']),
        el('label', { class: 'flex items-center gap-2' }, [el('input', { type: 'checkbox', id: 'g-ai' }), 'Allow Jarvis AI in chat']),
      ]),
      el('label', { class: 'label mt-3' }, 'Password (optional, gates joining)'),
      el('input', { class: 'input', id: 'g-pw', type: 'password', placeholder: 'leave empty for no password' }),
    ])
    body.appendChild(f)
  }, async () => {
    const payload = {
      name: document.getElementById('g-name').value.trim() || 'New Group',
      description: document.getElementById('g-desc').value.trim(),
      is_public: document.getElementById('g-public').checked,
      ai_enabled: document.getElementById('g-ai').checked,
      password: document.getElementById('g-pw').value || null
    }
    try {
      const r = await API('/groups', { method: 'POST', body: JSON.stringify(payload) })
      toast('Group created', 'success')
      openGroup(r.id)
    } catch (e) { toast(e.message, 'error') }
  })
}

async function openGroup(id) {
  try {
    let r = await API('/groups/' + id)
    if (!r.is_member && r.group.has_password) {
      const pw = prompt('This group requires a password to join. Enter password:')
      if (!pw) return
      await API('/groups/' + id + '/join', { method: 'POST', body: JSON.stringify({ password: pw }) })
      r = await API('/groups/' + id)
    } else if (!r.is_member && r.group.is_public) {
      // auto-join public group when opening (lightweight)
      await API('/groups/' + id + '/join', { method: 'POST', body: JSON.stringify({}) })
      r = await API('/groups/' + id)
    }
    state.currentGroup = r
    showGroupView()
  } catch (e) { toast(e.message, 'error') }
}

function showGroupView() {
  const $ = $app(); clear($)
  const actions = [
    el('button', { class: 'btn btn-ghost', onclick: openAIDrawer }, [el('i',{class:'fas fa-robot'}), 'Jarvis']),
    el('button', { class: 'btn btn-ghost', onclick: () => { state.currentGroup = null; state.route = 'groups'; render() } }, [el('i',{class:'fas fa-arrow-left'}), 'Back'])
  ]
  shell($, 'Group: ' + state.currentGroup.group.name, actions)
  const main = el('main', { class: 'max-w-7xl mx-auto px-4 py-6 grid lg:grid-cols-3 gap-4' })

  const g = state.currentGroup.group
  const leftCol = el('div', { class: 'lg:col-span-2 space-y-4' })

  // Chat panel
  const chat = el('div', { class: 'card flex flex-col', style: 'height: 70vh' }, [
    el('div', { class: 'p-3 border-b border-white/5 flex items-center justify-between' }, [
      el('div', {}, [
        el('div', { class: 'font-bold' }, g.name),
        el('div', { class: 'text-xs text-slate-400' }, [
          g.is_public ? 'public ' : 'private ',
          g.ai_enabled ? '· AI enabled' : '',
          g.chat_locked ? ' · LOCKED' : '',
        ].join(''))
      ]),
      el('div', { class: 'flex gap-2' }, [
        g.owner_id === state.user.id ? el('button', { class: 'btn btn-ghost', onclick: showGroupSettings }, [el('i',{class:'fas fa-gear'}), 'Settings']) : null
      ])
    ]),
    el('div', { class: 'flex-1 overflow-y-auto p-3 scroll-hide', id: 'chat-msgs' }),
    el('div', { class: 'p-3 border-t border-white/5' }, [
      el('div', { class: 'flex gap-2' }, [
        el('input', { class: 'input', id: 'chat-input', placeholder: g.chat_locked ? 'Chat is locked' : (g.ai_enabled ? 'Type a message… (end with "?" or @ai to talk to Jarvis)' : 'Type a message…'), onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } } }),
        el('button', { class: 'btn btn-primary', onclick: sendMessage }, [el('i',{class:'fas fa-paper-plane'}), 'Send'])
      ])
    ])
  ])
  leftCol.appendChild(chat)
  main.appendChild(leftCol)

  // Members + content
  const rightCol = el('div', { class: 'space-y-4' }, [
    el('div', { class: 'card p-4' }, [
      el('div', { class: 'font-semibold mb-2' }, `Members (${state.currentGroup.members.length})`),
      el('div', { class: 'space-y-1' }, state.currentGroup.members.map(m => el('div', { class: 'flex items-center gap-2 text-sm' }, [
        el('div', { class: 'avatar', style: 'width:24px;height:24px;font-size:.65rem' }, initials(m.display_name || m.username)),
        el('div', {}, m.display_name || m.username),
        m.role !== 'member' ? el('span', { class: 'badge ml-auto' }, m.role) : null
      ])))
    ]),
    el('div', { class: 'card p-4' }, [
      el('div', { class: 'flex items-center justify-between mb-2' }, [
        el('div', { class: 'font-semibold' }, 'Shared content'),
        el('button', { class: 'btn btn-ghost text-sm', onclick: () => showUploadModal(g.id) }, [el('i',{class:'fas fa-upload'}), 'Upload'])
      ]),
      el('div', { id: 'group-content', class: 'space-y-2 text-sm text-slate-300' })
    ])
  ])
  main.appendChild(rightCol)
  $.appendChild(main)

  loadMessages()
  loadGroupContent()
  if (state.pollTimer) clearInterval(state.pollTimer)
  state.pollTimer = setInterval(() => { if (state.currentGroup) loadMessages(true) }, 4000)
}

async function loadMessages(silent) {
  try {
    const id = state.currentGroup.group.id
    const r = await API('/groups/' + id + '/messages?limit=200')
    const box = document.getElementById('chat-msgs')
    if (!box) return
    const wasAtBottom = box.scrollTop + box.clientHeight + 60 >= box.scrollHeight
    clear(box)
    for (const m of r.messages) box.appendChild(renderMessage(m))
    if (wasAtBottom || !silent) box.scrollTop = box.scrollHeight
  } catch (e) { if (!silent) toast(e.message, 'error') }
}
function renderMessage(m) {
  const mine = m.user_id === state.user.id
  const isAI = !!m.is_ai
  const row = el('div', { class: `chat-row ${mine ? 'mine' : ''} ${isAI ? 'ai' : ''}` })
  row.appendChild(el('div', { class: 'avatar ' + (isAI ? 'ai' : '') }, isAI ? 'AI' : initials(m.username)))
  const bubble = el('div', {}, [
    el('div', { class: 'text-xs text-slate-400 mb-0.5' }, `${m.username} · ${fmtTime(m.created_at)}`),
    el('div', { class: 'chat-bubble', html: linkify(escapeHtml(m.content)) })
  ])
  row.appendChild(bubble)
  return row
}
function linkify(s) { return s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br/>') }

async function sendMessage() {
  const inp = document.getElementById('chat-input')
  const v = inp.value.trim()
  if (!v) return
  inp.value = ''
  try {
    await API('/groups/' + state.currentGroup.group.id + '/messages', { method: 'POST', body: JSON.stringify({ content: v }) })
    await loadMessages()
  } catch (e) { toast(e.message, 'error'); inp.value = v }
}

async function loadGroupContent() {
  try {
    const r = await API('/content?group_id=' + state.currentGroup.group.id)
    const box = document.getElementById('group-content')
    if (!box) return
    clear(box)
    if (!r.content.length) { box.appendChild(el('div', { class: 'text-slate-500 text-sm' }, 'No shared content yet.')); return }
    for (const c of r.content) {
      box.appendChild(el('div', { class: 'flex items-center gap-2 p-2 rounded-lg bg-white/5' }, [
        el('i', { class: 'fas ' + typeIcon(c.type) + ' text-indigo-300' }),
        el('a', { href: c.url, target: '_blank' }, c.title),
        el('span', { class: 'badge ml-auto' }, c.type)
      ]))
    }
  } catch {}
}
function typeIcon(t) { return ({ video:'fa-video', pdf:'fa-file-pdf', audio:'fa-music', image:'fa-image', text:'fa-file-lines' }[t] || 'fa-file') }

function showGroupSettings() {
  const g = state.currentGroup.group
  showModal('Group settings', body => {
    body.appendChild(el('label', { class: 'label' }, 'Name'))
    body.appendChild(el('input', { class: 'input', id: 'gs-name', value: g.name }))
    body.appendChild(el('label', { class: 'label mt-3' }, 'Description'))
    body.appendChild(el('textarea', { class: 'textarea', id: 'gs-desc', rows: 3 }, g.description || ''))
    body.appendChild(el('div', { class: 'flex items-center gap-4 mt-3' }, [
      el('label', { class: 'flex items-center gap-2' }, [el('input', { type: 'checkbox', id: 'gs-public', ...(g.is_public ? { checked: 'checked' } : {}) }), 'Public']),
      el('label', { class: 'flex items-center gap-2' }, [el('input', { type: 'checkbox', id: 'gs-ai', ...(g.ai_enabled ? { checked: 'checked' } : {}) }), 'Allow Jarvis AI']),
    ]))
    body.appendChild(el('label', { class: 'label mt-3' }, 'Password (leave empty to remove)'))
    body.appendChild(el('input', { class: 'input', id: 'gs-pw', type: 'password', placeholder: g.has_password ? '(set)' : 'no password' }))
  }, async () => {
    const payload = {
      name: document.getElementById('gs-name').value.trim() || g.name,
      description: document.getElementById('gs-desc').value.trim(),
      is_public: document.getElementById('gs-public').checked,
      ai_enabled: document.getElementById('gs-ai').checked,
      password: document.getElementById('gs-pw').value === '' ? null : document.getElementById('gs-pw').value
    }
    try {
      await API('/groups/' + g.id, { method: 'PUT', body: JSON.stringify(payload) })
      toast('Saved', 'success')
      openGroup(g.id)
    } catch (e) { toast(e.message, 'error') }
  })
}

// ----- Library -----
async function renderLibrary(main) {
  const head = el('div', { class: 'flex items-center justify-between mb-4' }, [
    el('h2', { class: 'section-title' }, 'Library'),
    el('button', { class: 'btn btn-primary', onclick: () => showUploadModal(null) }, [el('i',{class:'fas fa-upload'}), 'Upload content'])
  ])
  main.appendChild(head)

  const filterRow = el('div', { class: 'tabbar mb-4 w-fit' }, ['all','video','pdf','audio','image','text'].map(t =>
    el('button', { class: state._libType === (t==='all'?undefined:t) || (!state._libType && t==='all') ? 'active' : '', onclick: () => { state._libType = t==='all' ? null : t; render() } }, t)
  ))
  main.appendChild(filterRow)

  const grid = el('div', { class: 'grid md:grid-cols-2 lg:grid-cols-3 gap-4' })
  try {
    const q = state._libType ? '?type=' + state._libType : ''
    const r = await API('/content' + q)
    if (!r.content.length) grid.appendChild(el('div', { class: 'card p-6 col-span-full text-center text-slate-400' }, 'Nothing here yet. Upload something!'))
    for (const c of r.content) grid.appendChild(contentCard(c))
  } catch (e) { grid.appendChild(el('div', { class: 'card p-6 text-red-300' }, e.message)) }
  main.appendChild(grid)
}
function contentCard(c) {
  const isMine = c.owner_id === state.user.id || state.user.role === 'admin'
  return el('div', { class: 'card p-4 card-hover' }, [
    el('div', { class: 'flex items-start gap-3 mb-2' }, [
      el('div', { class: 'avatar' }, el('i', { class: 'fas ' + typeIcon(c.type) })),
      el('div', { class: 'flex-1 min-w-0' }, [
        el('div', { class: 'font-semibold truncate' }, c.title),
        el('div', { class: 'text-xs text-slate-400' }, `${c.type} · by ${c.owner_name || 'unknown'}`)
      ]),
      el('span', { class: 'badge' }, c.backend_name || c.backend_kind || 'local')
    ]),
    c.description ? el('div', { class: 'text-sm text-slate-300 line-clamp-3 mb-2' }, c.description) : null,
    el('div', { class: 'flex gap-2 mt-2' }, [
      el('a', { class: 'btn btn-ghost', href: c.url, target: '_blank' }, [el('i',{class:'fas fa-up-right-from-square'}), 'Open']),
      isMine ? el('button', { class: 'btn btn-danger', onclick: async () => { if(confirm('Delete this item?')){ try{ await API('/content/'+c.id,{method:'DELETE'}); toast('Deleted','success'); render() } catch(e){ toast(e.message,'error') } } } }, [el('i',{class:'fas fa-trash'}), 'Delete']) : null
    ])
  ])
}

async function showUploadModal(groupId) {
  // Fetch active backends
  let backends = []
  try {
    if (state.user.role === 'admin') backends = (await API('/admin/backends')).backends.filter(b => b.is_active)
    else backends = [{ id: 'local', name: 'Built-in storage', kind: 'r2', allowed_types: ['video','pdf','audio','image','text'] }]
  } catch {}
  showModal('Upload content', body => {
    body.appendChild(el('label', { class: 'label' }, 'Title'))
    body.appendChild(el('input', { class: 'input', id: 'up-title' }))
    body.appendChild(el('label', { class: 'label mt-3' }, 'Description'))
    body.appendChild(el('textarea', { class: 'textarea', id: 'up-desc', rows: 2 }))
    body.appendChild(el('label', { class: 'label mt-3' }, 'Save to backend'))
    const sel = el('select', { class: 'select', id: 'up-backend' })
    backends.forEach(b => sel.appendChild(el('option', { value: b.id }, `${b.name} (${b.kind})`)))
    body.appendChild(sel)
    body.appendChild(el('label', { class: 'label mt-3' }, 'File'))
    body.appendChild(el('input', { type: 'file', id: 'up-file', class: 'input' }))
    body.appendChild(el('label', { class: 'flex items-center gap-2 mt-3' }, [el('input', { type: 'checkbox', id: 'up-public', checked: 'checked' }), 'Make public']))
  }, async () => {
    const file = document.getElementById('up-file').files[0]
    if (!file) return toast('Pick a file', 'error')
    const fd = new FormData()
    fd.append('file', file)
    fd.append('title', document.getElementById('up-title').value.trim() || file.name)
    fd.append('description', document.getElementById('up-desc').value.trim())
    fd.append('backend_id', document.getElementById('up-backend').value)
    if (groupId) fd.append('group_id', groupId)
    fd.append('is_public', document.getElementById('up-public').checked ? '1' : '0')
    try {
      const r = await UPLOAD('/content/upload', fd)
      toast('Uploaded ✓', 'success')
      if (state.currentGroup) loadGroupContent(); else render()
    } catch (e) { toast(e.message, 'error') }
  }, 'Upload')
}

// ============================ AI DRAWER ============================
function openAIDrawer() {
  let d = document.getElementById('ai-drawer')
  if (!d) {
    d = el('div', { class: 'drawer', id: 'ai-drawer' })
    d.appendChild(el('div', { class: 'p-3 border-b border-white/5 flex items-center justify-between' }, [
      el('div', { class: 'flex items-center gap-2' }, [el('div', { class: 'avatar ai' }, 'AI'), el('div', { class: 'font-bold' }, 'Jarvis')]),
      el('button', { class: 'btn btn-ghost', onclick: closeAIDrawer }, [el('i',{class:'fas fa-xmark'})])
    ]))
    d.appendChild(el('div', { class: 'flex-1 overflow-y-auto p-3 scroll-hide', id: 'ai-msgs' }))
    d.appendChild(el('div', { class: 'p-3 border-t border-white/5' }, [
      el('div', { class: 'flex gap-2' }, [
        el('input', { class: 'input', id: 'ai-input', placeholder: 'Ask Jarvis anything…', onkeydown: (e) => { if (e.key === 'Enter') sendAI() } }),
        el('button', { class: 'btn btn-primary', onclick: sendAI }, [el('i',{class:'fas fa-paper-plane'})])
      ]),
      el('p', { class: 'text-[11px] text-slate-500 mt-2' }, 'Jarvis researches Wikipedia, Wiktionary & DuckDuckGo. It learns concepts from public group chats (never your private chats).')
    ]))
    document.body.appendChild(d)
    document.body.appendChild(el('div', { class: 'modal-back hidden', id: 'ai-back', onclick: closeAIDrawer }))
    aiGreet()
  }
  document.getElementById('ai-back').classList.remove('hidden')
  d.classList.add('open')
}
function closeAIDrawer() {
  document.getElementById('ai-drawer')?.classList.remove('open')
  document.getElementById('ai-back')?.classList.add('hidden')
}
function aiGreet() {
  const box = document.getElementById('ai-msgs')
  const greet = `Hello ${state.user.displayName || state.user.username}! I'm **Jarvis**. Ask me anything — definitions, concepts, or live facts. I'll fetch from public free sources and remember what we learn.`
  box.appendChild(aiBubble(greet, false))
}
function aiBubble(text, mine) {
  return el('div', { class: 'chat-row ' + (mine ? 'mine' : 'ai') }, [
    el('div', { class: 'avatar ' + (mine ? '' : 'ai') }, mine ? initials(state.user.username) : 'AI'),
    el('div', { class: 'chat-bubble', html: linkify(escapeHtml(text)).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/_([^_]+)_/g,'<em>$1</em>') })
  ])
}
async function sendAI() {
  const inp = document.getElementById('ai-input')
  const v = inp.value.trim()
  if (!v) return
  inp.value = ''
  const box = document.getElementById('ai-msgs')
  box.appendChild(aiBubble(v, true))
  const thinking = aiBubble('…thinking', false)
  box.appendChild(thinking); box.scrollTop = box.scrollHeight
  try {
    const r = await API('/ai/chat', { method: 'POST', body: JSON.stringify({ text: v }) })
    thinking.remove()
    box.appendChild(aiBubble(r.reply, false))
  } catch (e) {
    thinking.remove()
    box.appendChild(aiBubble('Sorry — ' + e.message, false))
  }
  box.scrollTop = box.scrollHeight
}

// ============================ PROFILE DRAWER ============================
function openProfileDrawer() {
  const d = el('div', { class: 'drawer open', id: 'profile-drawer' }, [
    el('div', { class: 'p-3 border-b border-white/5 flex items-center justify-between' }, [
      el('div', { class: 'font-bold' }, 'Your profile'),
      el('button', { class: 'btn btn-ghost', onclick: () => { d.remove(); document.getElementById('profile-back')?.remove() } }, [el('i',{class:'fas fa-xmark'})])
    ]),
    el('div', { class: 'flex-1 overflow-y-auto p-4 space-y-3 scroll-hide' }, [
      el('div', { class: 'text-center mb-2' }, [
        el('div', { class: 'avatar mx-auto', style: 'width:64px;height:64px;font-size:1.5rem' }, initials(state.user.displayName || state.user.username)),
        el('div', { class: 'mt-2 font-semibold' }, state.user.displayName || state.user.username),
        el('div', { class: 'text-xs text-slate-400' }, state.user.role)
      ]),
      el('label', { class: 'label' }, 'Display name'),
      el('input', { class: 'input', id: 'p-display', value: state.user.displayName || '' }),
      el('label', { class: 'label' }, 'Email'),
      el('input', { class: 'input', id: 'p-email', value: state.user.email || '' }),
      el('label', { class: 'label' }, 'Phone'),
      el('input', { class: 'input', id: 'p-phone', value: state.user.phone || '' }),
      el('label', { class: 'label' }, 'Bio'),
      el('textarea', { class: 'textarea', id: 'p-bio', rows: 3 }, state.user.bio || ''),
      el('button', { class: 'btn btn-primary w-full', onclick: saveProfile }, 'Save profile'),
      el('hr', { class: 'border-white/10 my-2' }),
      el('div', { class: 'font-semibold' }, 'Change username'),
      el('input', { class: 'input', id: 'p-username', value: state.user.username }),
      el('button', { class: 'btn btn-ghost w-full', onclick: changeUsername }, 'Update username'),
      el('hr', { class: 'border-white/10 my-2' }),
      el('div', { class: 'font-semibold' }, 'Change password'),
      el('input', { class: 'input', id: 'p-curpw', type: 'password', placeholder: 'current password' }),
      el('input', { class: 'input', id: 'p-newpw', type: 'password', placeholder: 'new password' }),
      el('button', { class: 'btn btn-ghost w-full', onclick: changePassword }, 'Update password'),
      el('hr', { class: 'border-white/10 my-2' }),
      el('button', { class: 'btn btn-danger w-full', onclick: signOut }, [el('i',{class:'fas fa-arrow-right-from-bracket'}), 'Sign out'])
    ])
  ])
  document.body.appendChild(d)
  document.body.appendChild(el('div', { class: 'modal-back', id: 'profile-back', onclick: () => { d.remove(); document.getElementById('profile-back')?.remove() } }))
}
async function saveProfile() {
  try {
    await API('/users/me', { method: 'PUT', body: JSON.stringify({
      displayName: document.getElementById('p-display').value.trim() || null,
      email: document.getElementById('p-email').value.trim() || null,
      phone: document.getElementById('p-phone').value.trim() || null,
      bio: document.getElementById('p-bio').value.trim() || null
    })})
    const me = await API('/auth/me'); state.user = me.user
    toast('Saved', 'success')
  } catch (e) { toast(e.message, 'error') }
}
async function changeUsername() {
  const username = document.getElementById('p-username').value.trim()
  try { await API('/users/me/username', { method: 'PUT', body: JSON.stringify({ username }) }); const me = await API('/auth/me'); state.user = me.user; toast('Username updated', 'success'); render() } catch (e) { toast(e.message, 'error') }
}
async function changePassword() {
  const cur = document.getElementById('p-curpw').value
  const nxt = document.getElementById('p-newpw').value
  try { await API('/users/me/password', { method: 'PUT', body: JSON.stringify({ current: cur, next: nxt }) }); toast('Password updated', 'success') } catch (e) { toast(e.message, 'error') }
}
async function signOut() {
  try { await API('/auth/logout', { method: 'POST' }) } catch {}
  localStorage.removeItem('lh_token')
  state.user = null; state.route = 'login'
  render()
}

// ============================ ADMIN PANEL ============================
async function renderAdmin($) {
  const actions = [
    el('button', { class: 'btn btn-ghost', onclick: () => { state.route = 'home'; render() } }, [el('i',{class:'fas fa-arrow-left'}), 'User view']),
    el('button', { class: 'btn btn-ghost', onclick: openAIDrawer }, [el('i',{class:'fas fa-robot'}), 'Jarvis']),
  ]
  shell($, 'Admin control panel', actions)
  const main = el('main', { class: 'max-w-7xl mx-auto px-4 py-6' })

  const tabs = el('div', { class: 'tabbar mb-5 w-fit' }, [
    atab('dashboard','Overview','fa-gauge-high'),
    atab('settings','Settings','fa-sliders'),
    atab('login','Login providers','fa-fingerprint'),
    atab('backends','Storage backends','fa-database'),
    atab('users','Users','fa-users'),
    atab('groups','Groups','fa-people-group'),
    atab('security','Admin security','fa-shield-halved'),
    atab('ai','AI brain','fa-brain'),
  ])
  function atab(id, label, icon) {
    return el('button', { class: state._atab === id || (!state._atab && id==='dashboard') ? 'active' : '', onclick: () => { state._atab = id; render() } }, [el('i',{class:'fas '+icon}), label])
  }
  main.appendChild(tabs)

  const area = el('div', {})
  main.appendChild(area)
  $.appendChild(main)

  const tab = state._atab || 'dashboard'
  if (tab === 'dashboard') await adminDashboard(area)
  else if (tab === 'settings') await adminSettings(area)
  else if (tab === 'login') await adminLogin(area)
  else if (tab === 'backends') await adminBackends(area)
  else if (tab === 'users') await adminUsers(area)
  else if (tab === 'groups') await adminGroups(area)
  else if (tab === 'security') await adminSecurity(area)
  else if (tab === 'ai') await adminAI(area)
}

async function adminDashboard(area) {
  try {
    const s = await API('/admin/stats')
    area.appendChild(el('div', { class: 'grid sm:grid-cols-2 lg:grid-cols-5 gap-4' }, [
      stat('Users', s.users, 'fa-users'),
      stat('Groups', s.groups, 'fa-people-group'),
      stat('Messages', s.messages, 'fa-comments'),
      stat('Content', s.content, 'fa-folder-open'),
      stat('AI facts', s.facts, 'fa-brain'),
    ]))
  } catch (e) { area.appendChild(el('div', { class: 'card p-6 text-red-300' }, e.message)) }
}
function stat(label, n, icon) { return el('div', { class: 'card p-5' }, [
  el('div', { class: 'flex items-center justify-between' }, [
    el('div', { class: 'text-sm text-slate-400' }, label),
    el('i', { class: 'fas ' + icon + ' text-indigo-300' })
  ]),
  el('div', { class: 'text-3xl font-extrabold mt-2' }, String(n))
]) }

async function adminSettings(area) {
  const all = await API('/admin/settings')
  const app = all.app || {}
  const aiCfg = all.ai || {}
  const chat = all.chat || {}
  const card = el('div', { class: 'card p-6 space-y-4 max-w-2xl' })
  card.appendChild(el('div', { class: 'section-title' }, 'App appearance'))
  card.appendChild(el('label', { class: 'label' }, 'App name'))
  card.appendChild(el('input', { class: 'input', id: 'set-appname', value: app.appName || 'LearnHub' }))
  card.appendChild(el('label', { class: 'label mt-3' }, 'Primary color'))
  card.appendChild(el('input', { class: 'input', id: 'set-color', value: app.primaryColor || '#6366f1' }))
  card.appendChild(el('button', { class: 'btn btn-primary mt-3', onclick: async () => {
    await API('/admin/settings/app', { method: 'PUT', body: JSON.stringify({ ...app, appName: document.getElementById('set-appname').value, primaryColor: document.getElementById('set-color').value }) })
    state.loginConfig = await API('/auth/config'); toast('Saved', 'success'); render()
  } }, 'Save app settings'))
  area.appendChild(card)

  // Chat
  const c2 = el('div', { class: 'card p-6 space-y-2 max-w-2xl mt-4' })
  c2.appendChild(el('div', { class: 'section-title' }, 'Chat / Community'))
  c2.appendChild(toggleRow('chat-enabled', 'Allow group chat globally', chat.enabled !== false))
  c2.appendChild(toggleRow('chat-ai',      'Allow Jarvis AI inside groups (per-group toggle still applies)', chat.allowAIInGroups !== false))
  c2.appendChild(toggleRow('chat-profan',  'Profanity filter', chat.profanityFilter !== false))
  c2.appendChild(el('button', { class: 'btn btn-primary mt-2', onclick: async () => {
    await API('/admin/settings/chat', { method: 'PUT', body: JSON.stringify({
      enabled: document.getElementById('chat-enabled').checked,
      allowAIInGroups: document.getElementById('chat-ai').checked,
      profanityFilter: document.getElementById('chat-profan').checked
    })})
    toast('Saved', 'success')
  } }, 'Save chat settings'))
  area.appendChild(c2)

  // AI
  const c3 = el('div', { class: 'card p-6 space-y-2 max-w-2xl mt-4' })
  c3.appendChild(el('div', { class: 'section-title' }, 'Jarvis AI'))
  c3.appendChild(toggleRow('ai-enabled', 'AI enabled', aiCfg.enabled !== false))
  c3.appendChild(toggleRow('ai-learn',   'Allow learning from public chats', aiCfg.canLearn !== false))
  c3.appendChild(toggleRow('ai-web',     'Use the open internet (Wikipedia, Wiktionary, DuckDuckGo)', aiCfg.searchWeb !== false))
  c3.appendChild(el('label', { class: 'label mt-2' }, 'Default character / personality'))
  c3.appendChild(el('input', { class: 'input', id: 'ai-char', value: aiCfg.character || 'JARVIS' }))
  c3.appendChild(el('button', { class: 'btn btn-primary mt-2', onclick: async () => {
    await API('/admin/settings/ai', { method: 'PUT', body: JSON.stringify({
      ...aiCfg,
      enabled: document.getElementById('ai-enabled').checked,
      canLearn: document.getElementById('ai-learn').checked,
      searchWeb: document.getElementById('ai-web').checked,
      character: document.getElementById('ai-char').value
    })})
    toast('Saved', 'success')
  } }, 'Save AI settings'))
  area.appendChild(c3)
}
function toggleRow(id, label, on) {
  return el('label', { class: 'flex items-center justify-between p-3 rounded-lg bg-white/5' }, [
    el('span', {}, label), el('input', { type: 'checkbox', id, ...(on ? { checked: 'checked' } : {}) })
  ])
}

async function adminLogin(area) {
  const all = await API('/admin/settings')
  const lg = all.login || { username_password: true }
  const card = el('div', { class: 'card p-6 max-w-2xl space-y-3' })
  card.appendChild(el('div', { class: 'section-title' }, 'Login providers shown on the login page'))
  card.appendChild(el('p', { class: 'text-slate-400 text-sm' }, 'When ANY provider is enabled, the simple username/password form is hidden for normal users (admin can still log in via username/password).'))
  card.appendChild(toggleRow('lg-up',     'Username + password', lg.username_password !== false))
  card.appendChild(toggleRow('lg-em',     'Email + password (Firebase)', !!lg.email_password))
  card.appendChild(toggleRow('lg-google', 'Sign in with Google (Firebase)', !!lg.google))
  card.appendChild(toggleRow('lg-github', 'Sign in with GitHub (Firebase)', !!lg.github))
  card.appendChild(toggleRow('lg-phone',  'Sign in with phone (Firebase)', !!lg.phone))
  card.appendChild(el('button', { class: 'btn btn-primary', onclick: async () => {
    await API('/admin/settings/login', { method: 'PUT', body: JSON.stringify({
      username_password: document.getElementById('lg-up').checked,
      email_password: document.getElementById('lg-em').checked,
      google: document.getElementById('lg-google').checked,
      github: document.getElementById('lg-github').checked,
      phone: document.getElementById('lg-phone').checked
    })})
    state.loginConfig = await API('/auth/config'); toast('Saved — login page updated live ✓', 'success')
  } }, 'Save login settings'))
  area.appendChild(card)
}

async function adminBackends(area) {
  const r = await API('/admin/backends')
  area.appendChild(el('div', { class: 'flex items-center justify-between mb-4' }, [
    el('div', { class: 'section-title' }, 'Storage backends'),
    el('button', { class: 'btn btn-primary', onclick: () => showBackendModal() }, [el('i',{class:'fas fa-plus'}), 'Add backend'])
  ]))
  const grid = el('div', { class: 'grid md:grid-cols-2 gap-4' })
  r.backends.forEach(b => {
    grid.appendChild(el('div', { class: 'card p-5' }, [
      el('div', { class: 'flex items-start justify-between' }, [
        el('div', {}, [
          el('div', { class: 'font-semibold' }, [b.name, ' ', el('span', { class: 'badge' }, b.kind)]),
          el('div', { class: 'text-xs text-slate-400' }, `id: ${b.id} ${b.is_default ? '· default' : ''} ${b.is_active ? '· active' : '· inactive'}`),
          el('div', { class: 'text-xs text-slate-400 mt-1' }, 'accepts: ' + (b.allowed_types || []).join(', '))
        ]),
        el('div', { class: 'flex gap-2' }, [
          el('button', { class: 'btn btn-ghost', onclick: async () => { try { const t = await API('/admin/backends/'+b.id+'/test', { method: 'POST' }); toast(t.ok ? 'Connected ✓' : ('Failed: ' + (t.error||t.status)), t.ok?'success':'error') } catch(e){ toast(e.message,'error') } } }, 'Test'),
          el('button', { class: 'btn btn-ghost', onclick: () => showBackendModal(b) }, 'Edit'),
          b.id !== 'local' ? el('button', { class: 'btn btn-danger', onclick: async () => { if (confirm('Delete backend?')) { try { await API('/admin/backends/'+b.id, { method: 'DELETE' }); toast('Deleted','success'); render() } catch(e){ toast(e.message,'error') } } } }, 'Delete') : null
        ])
      ])
    ]))
  })
  area.appendChild(grid)
}
function showBackendModal(existing) {
  showModal(existing ? 'Edit backend' : 'Add backend', body => {
    body.appendChild(el('label',{class:'label'},'Name'))
    body.appendChild(el('input',{class:'input', id:'be-name', value: existing?.name || ''}))
    body.appendChild(el('label',{class:'label mt-3'},'Kind'))
    const sel = el('select',{class:'select', id:'be-kind'}, ['firebase','github','r2','custom'].map(k => el('option',{value:k, ...(existing?.kind===k?{selected:'selected'}:{})}, k)))
    body.appendChild(sel)
    body.appendChild(el('label',{class:'label mt-3'},'Config (JSON)'))
    const ta = el('textarea',{class:'textarea', id:'be-config', rows: 8}, JSON.stringify(existing?.config || (existing?.kind==='firebase' ? {apiKey:'',authDomain:'',projectId:'',storageBucket:'',messagingSenderId:'',appId:''} : existing?.kind==='github' ? {owner:'',repo:'',branch:'main',token:''} : {}), null, 2))
    body.appendChild(ta)
    body.appendChild(el('label',{class:'label mt-3'},'Allowed content types (comma sep: video,pdf,audio,image,text)'))
    body.appendChild(el('input',{class:'input', id:'be-types', value: (existing?.allowed_types || ['video','pdf','audio','image','text']).join(',')}))
    body.appendChild(el('div',{class:'flex gap-4 mt-3'},[
      el('label',{class:'flex items-center gap-2'},[el('input',{type:'checkbox',id:'be-active', ...(existing? (existing.is_active?{checked:'checked'}:{}) : {checked:'checked'})}),'Active']),
      el('label',{class:'flex items-center gap-2'},[el('input',{type:'checkbox',id:'be-default', ...(existing?.is_default?{checked:'checked'}:{})}),'Set as default']),
    ]))
  }, async () => {
    let cfg = {}
    try { cfg = JSON.parse(document.getElementById('be-config').value) } catch { return toast('Config is invalid JSON', 'error') }
    const payload = {
      name: document.getElementById('be-name').value.trim(),
      kind: document.getElementById('be-kind').value,
      config: cfg,
      is_active: document.getElementById('be-active').checked,
      is_default: document.getElementById('be-default').checked,
      allowed_types: document.getElementById('be-types').value.split(',').map(s=>s.trim()).filter(Boolean)
    }
    try {
      if (existing) await API('/admin/backends/'+existing.id, { method: 'PUT', body: JSON.stringify(payload) })
      else await API('/admin/backends', { method: 'POST', body: JSON.stringify(payload) })
      toast('Saved','success'); render()
    } catch (e) { toast(e.message, 'error') }
  })
}

async function adminUsers(area) {
  const r = await API('/admin/users')
  const tbl = el('div', { class: 'card overflow-x-auto' }, [
    el('table', { class: 'w-full text-sm' }, [
      el('thead', {}, el('tr', { class: 'text-left text-slate-400' }, [
        th('User'), th('Role'), th('Created'), th('Last login'), th('Status'), th('')
      ])),
      el('tbody', {}, (r.users || []).map(u => el('tr', { class: 'border-t border-white/5' }, [
        td(el('div', {}, [el('div', { class: 'font-semibold' }, u.display_name || u.username), el('div', { class: 'text-xs text-slate-500' }, u.email || u.username)])),
        td(el('span', { class: 'badge ' + (u.role === 'admin' ? '' : '') }, u.role)),
        td(fmtTime(u.created_at)),
        td(u.last_login ? fmtTime(u.last_login) : '—'),
        td(el('div', {}, [
          u.is_active ? el('span', { class: 'badge badge-public' }, 'active') : el('span', { class: 'badge badge-private' }, 'disabled'),
          u.is_chat_blocked ? el('span', { class: 'badge badge-private ml-1' }, 'chat-blocked') : ''
        ])),
        td(el('div', { class: 'flex gap-1 justify-end' }, [
          el('button', { class: 'btn btn-ghost text-xs', onclick: async () => { await API('/admin/users/'+u.id+'/block-chat', { method:'POST', body: JSON.stringify({ value: !u.is_chat_blocked }) }); toast('Updated','success'); render() } }, u.is_chat_blocked ? 'Unblock chat' : 'Block chat'),
          el('button', { class: 'btn btn-ghost text-xs', onclick: async () => { await API('/admin/users/'+u.id+'/activate', { method:'POST', body: JSON.stringify({ value: !u.is_active }) }); toast('Updated','success'); render() } }, u.is_active ? 'Disable' : 'Enable'),
          u.role !== 'admin' ? el('button', { class: 'btn btn-danger text-xs', onclick: async () => { if (confirm('Delete user?')) { await API('/admin/users/'+u.id, { method:'DELETE' }); toast('Deleted','success'); render() } } }, 'Delete') : null
        ]))
      ])))
    ])
  ])
  area.appendChild(tbl)
  function th(t) { return el('th', { class: 'px-4 py-2 font-semibold' }, t) }
  function td(c) { return el('td', { class: 'px-4 py-2' }, c) }
}

async function adminGroups(area) {
  const r = await API('/groups')
  const grid = el('div', { class: 'grid md:grid-cols-2 lg:grid-cols-3 gap-4' })
  r.groups.forEach(g => grid.appendChild(el('div', { class: 'card p-5' }, [
    el('div', { class: 'flex justify-between' }, [
      el('div', {}, [
        el('div', { class: 'font-semibold' }, g.name),
        el('div', { class: 'text-xs text-slate-400' }, [(g.is_public?'public':'private'), g.chat_locked?' · locked':'', g.chat_hidden?' · hidden':''].join('')),
      ]),
      el('span', { class: 'badge' }, `${g.member_count||0}`)
    ]),
    el('div', { class: 'flex gap-1 mt-3 flex-wrap' }, [
      el('button', { class: 'btn btn-ghost text-xs', onclick: async () => { await API('/admin/groups/'+g.id+'/lock-chat', { method:'POST', body: JSON.stringify({ v: !g.chat_locked }) }); toast('Updated','success'); render() } }, g.chat_locked ? 'Unlock chat' : 'Lock chat'),
      el('button', { class: 'btn btn-ghost text-xs', onclick: async () => { await API('/admin/groups/'+g.id+'/hide-chat', { method:'POST', body: JSON.stringify({ v: !g.chat_hidden }) }); toast('Updated','success'); render() } }, g.chat_hidden ? 'Show chat' : 'Hide chat'),
      el('button', { class: 'btn btn-ghost text-xs', onclick: () => openGroup(g.id) }, 'Open'),
      el('button', { class: 'btn btn-danger text-xs', onclick: async () => { if(confirm('Delete group permanently?')) { await API('/admin/groups/'+g.id, { method:'DELETE' }); toast('Deleted','success'); render() } } }, 'Delete'),
    ])
  ])))
  area.appendChild(grid)
}

async function adminSecurity(area) {
  const r = await API('/admin/security')
  const v = r.values || {}
  const card = el('div', { class: 'card p-6 max-w-2xl space-y-2' })
  card.appendChild(el('div', { class: 'section-title' }, 'Your admin security questions'))
  card.appendChild(el('p', { class: 'text-sm text-slate-400 mb-2' }, 'You will be asked random subset of these every time you log in as admin.'))
  const fields = [
    ['father', "Father's name"],
    ['mother', "Mother's name"],
    ['dob',    "Date of birth (DD/MM/YY)"],
    ['state',  "Home state"],
    ['village',"Village/town"],
    ['pet',    "Favourite pet"],
    ['school', "School name"]
  ]
  fields.forEach(([k, label]) => {
    card.appendChild(el('label', { class: 'label' }, label))
    card.appendChild(el('input', { class: 'input mb-2', id: 'sec-' + k, value: v['q_'+k] || '' }))
  })
  card.appendChild(el('button', { class: 'btn btn-primary', onclick: async () => {
    const payload = {}
    fields.forEach(([k]) => payload[k] = document.getElementById('sec-'+k).value.trim() || null)
    await API('/admin/security', { method: 'PUT', body: JSON.stringify(payload) })
    toast('Saved', 'success')
  } }, 'Save security questions'))
  area.appendChild(card)
}

async function adminAI(area) {
  const r = await API('/ai/brain')
  area.appendChild(el('div', { class: 'grid sm:grid-cols-3 gap-4 mb-4' }, [
    stat('Concepts learned', r.concepts, 'fa-brain'),
    stat('Associations', r.associations, 'fa-diagram-project'),
    stat('Facts stored', r.facts, 'fa-bookmark')
  ]))
  area.appendChild(el('div', { class: 'card p-6 max-w-2xl' }, [
    el('div', { class: 'section-title mb-2' }, 'Top concepts'),
    el('div', { class: 'flex flex-wrap gap-2' }, (r.topTokens || []).map(t => el('span', { class: 'badge' }, `${t.token} · ${t.freq}`)))
  ]))
}

// ============================ MODAL ============================
function showModal(title, fillFn, onOk, okLabel='Save') {
  const back = el('div', { class: 'modal-back' })
  const modal = el('div', { class: 'fixed inset-0 z-40 flex items-center justify-center pointer-events-none' }, [
    el('div', { class: 'card p-6 w-full max-w-md mx-4 pointer-events-auto', onclick: e=>e.stopPropagation() }, [
      el('div', { class: 'flex justify-between items-center mb-3' }, [
        el('div', { class: 'font-bold' }, title),
        el('button', { class: 'btn btn-ghost', onclick: close }, [el('i',{class:'fas fa-xmark'})])
      ]),
      (function(){ const b = el('div', { id: 'modal-body' }); fillFn(b); return b })(),
      el('div', { class: 'flex justify-end gap-2 mt-4' }, [
        el('button', { class: 'btn btn-ghost', onclick: close }, 'Cancel'),
        el('button', { class: 'btn btn-primary', onclick: async () => { try { await onOk(); close() } catch (e) {} } }, okLabel)
      ])
    ])
  ])
  function close() { back.remove(); modal.remove() }
  back.addEventListener('click', close)
  document.body.appendChild(back)
  document.body.appendChild(modal)
}
