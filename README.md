# LearnHub v3 — Smart Learning + Community + Jarvis AI

A production-ready, fully-functional learning platform built on **Hono + Cloudflare Pages + D1 + KV + R2**.
Real backend, real auth, real storage, real AI — no dummies.

## 🚀 Live Sandbox URL

https://3000-ipcul6vcm7rjgxhg6gh78-82b888ba.sandbox.novita.ai

## 🔐 Default Admin

| Field | Value |
|---|---|
| Username | `admin` |
| Password | `admin1234` |
| Father's name | `devender` |
| Mother's name | `shashi` |
| Date of birth | `30/01/10` |
| Home state | `haryana` |
| Village/town | `home` |

> The admin login asks 3 **random** security questions every time, on top of the password.
> All these answers are editable from **Admin Panel → Admin security**.

## ✅ Features that are **WORKING**

### Authentication
- Username + password auth (PBKDF2-style hashed in Web Crypto)
- User registration
- **Dynamic login page** — adapts to admin settings live:
  - When the admin enables Google / GitHub / Phone / Email-password in `Login providers`, those buttons appear automatically
  - When **any** provider is enabled, the plain username/password form is auto-hidden for normal users (admin can still get in)
- **Admin multi-step verification** with random subset of security questions (father, mother, DOB, state, village, pet, school)

### User dashboard
- Home, Groups, Library tabs
- Profile drawer: edit display name, email, phone, bio, change username, change password, sign out
- AI drawer accessible from anywhere

### Groups (private/public + password)
- Create public or private group
- Optional **join password**
- Group owner can enable Jarvis AI inside the chat
- Real-time-ish chat (polls every 4s)
- Share content into groups
- Owner can edit group settings; admin can lock chat, hide chat, or delete the group
- Per-user **chat block** by admin

### Library / Content (multi-backend storage)
- Upload videos, PDFs, audio, images, text
- Admin registers **storage backends** (Firebase / GitHub / R2 / custom) with their own credentials
- For each upload, choose which backend to write to
- Built-in `local` backend uses **Cloudflare R2** automatically — files served at `/api/files/...`
- Per-backend allowed-types filter

### Jarvis AI (semantic, learning, web-researching)
- **Intent detection**: greeting, identity, definition, how/why/who/when/where, emotional, etc.
- **Topic extraction** from natural questions ("what is photosynthesis?" → `photosynthesis`)
- **Live free-source research** (parallel calls):
  - Wiktionary (`en.wiktionary.org/api/rest_v1/page/definition/...`)
  - Wikipedia (`en.wikipedia.org/api/rest_v1/page/summary/...`)
  - DuckDuckGo Instant Answer (`api.duckduckgo.com`)
- **No verbatim sentence memory** — instead stores:
  - `ai_concepts` — normalized lemmas with frequencies
  - `ai_associations` — co-occurrence weights between concepts
  - `ai_facts` — extracted facts indexed by topic, with confidence + source
- **Fresh, varied replies** — composed each turn from random openers + facts + related concepts + closers
- **Learns from public group chats only** (private groups never train it)
- In groups: AI responds when message ends with `?` or starts with `@ai` / `@jarvis` (only if group owner allowed it)

### Admin control panel (fully wired)
- Overview stats
- App settings (name / color / theme)
- **Login providers** (live-updates the public login page)
- **Chat / community** toggles
- **AI brain** toggles + character + web search on/off
- **Storage backends** CRUD + connection test
- **Users** management (block chat, enable/disable, delete)
- **Groups** moderation (lock / hide / delete chat)
- **Admin security questions** edit
- **AI brain** introspection (concepts learned, top tokens, fact count)

## 📍 API Reference

### Auth (public)
| Method | Path | Purpose |
|---|---|---|
| GET  | `/api/auth/config` | Login page config (app name + which providers are enabled) |
| POST | `/api/auth/register` | New user account |
| POST | `/api/auth/login` | Username/email + password login (returns admin-challenge for admins) |
| POST | `/api/auth/verify-admin` | Answer admin security questions |
| POST | `/api/auth/logout` | Invalidate token |
| GET  | `/api/auth/me` | Current user |

### Users (auth)
| Method | Path | Purpose |
|---|---|---|
| PUT | `/api/users/me`          | Update profile |
| PUT | `/api/users/me/username` | Change username |
| PUT | `/api/users/me/password` | Change password |

### Groups & chat (auth)
| Method | Path | Purpose |
|---|---|---|
| GET    | `/api/groups`                       | List visible groups |
| POST   | `/api/groups`                       | Create group (`is_public`, `password`, `ai_enabled`) |
| GET    | `/api/groups/:id`                   | Group detail + members |
| PUT    | `/api/groups/:id`                   | Update (owner) |
| POST   | `/api/groups/:id/join`              | Join (with password if needed) |
| POST   | `/api/groups/:id/leave`             | Leave |
| GET    | `/api/groups/:id/messages`          | Messages |
| POST   | `/api/groups/:id/messages`          | Send (may trigger AI reply) |
| DELETE | `/api/groups/:gid/messages/:mid`    | Delete message |

### Content / files (auth)
| Method | Path | Purpose |
|---|---|---|
| GET    | `/api/content`           | List (filter `?type=` / `?group_id=`) |
| GET    | `/api/content/:id`       | Get one |
| POST   | `/api/content`           | Register external-URL content |
| POST   | `/api/content/upload`    | Multipart upload to selected backend |
| DELETE | `/api/content/:id`       | Delete |
| GET    | `/api/files/:type/:rest` | Serve R2 file |

### AI (auth)
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/ai/chat`  | Talk to Jarvis directly |
| GET  | `/api/ai/brain` | Concept / fact stats |

### Admin (admin only)
| Method | Path | Purpose |
|---|---|---|
| GET/PUT | `/api/admin/settings[/:key]`   | Read all / set one |
| GET/PUT | `/api/admin/security`          | Admin security questions |
| GET     | `/api/admin/users`             | User list |
| POST    | `/api/admin/users/:id/block-chat` | Block / unblock chat |
| POST    | `/api/admin/users/:id/activate`   | Enable / disable |
| DELETE  | `/api/admin/users/:id`         | Delete user |
| GET/POST/PUT/DELETE | `/api/admin/backends`   | Manage storage backends |
| POST    | `/api/admin/backends/:id/test` | Probe a backend |
| POST    | `/api/admin/groups/:id/lock-chat` | Lock chat |
| POST    | `/api/admin/groups/:id/hide-chat` | Hide chat |
| DELETE  | `/api/admin/groups/:id`        | Delete group |
| GET     | `/api/admin/stats`             | Dashboard counters |

## 🗄️ Data Architecture

- **Cloudflare D1** (SQLite): `users`, `admin_security`, `sessions`, `settings`, `storage_backends`,
  `content`, `groups`, `group_members`, `messages`, `ai_concepts`, `ai_associations`, `ai_facts`, `admin_logs`
- **Cloudflare KV**: short-lived admin verification challenges
- **Cloudflare R2**: built-in object storage for uploaded files

The schema lives in `migrations/0001_initial_schema.sql`.

## 🧠 How the AI works (no stored sentences)

```
[Your question]
    │
    ▼
[Tokenize → lemmatize → drop stopwords]
    │
    ▼
[Extract topic from question grammar]   ("what is X?" → X)
    │
    ▼
[Parallel fetch]  ──► Wiktionary (meaning)
                  ──► Wikipedia  (summary)
                  ──► DuckDuckGo (instant answer)
    │
    ▼
[Store concepts + associations + facts in D1]
    │
    ▼
[Compose fresh reply]  =  random opener + selected facts + related-concepts closer
    │
    ▼
[Reply varies each time → less repetition]
```

The AI **never copies a user's sentence**. It stores only normalised tokens, association weights and topic-indexed facts, then *recomposes* each answer.

## 🛠️ Local development

```bash
# Database (one-time)
rm -rf /tmp/lh-state
npx wrangler d1 migrations apply webapp-production --local --persist-to=/tmp/lh-state
npx wrangler d1 execute    webapp-production --local --persist-to=/tmp/lh-state --file=./seed.sql

# Build + run
npm run build
pm2 start ecosystem.config.cjs
curl http://localhost:3000/api/health
```

The PM2 config points wrangler at `--persist-to=/tmp/lh-state` so D1/KV/R2 state survives restarts.

## 🚢 Production deployment to Cloudflare Pages

```bash
# 1. Auth wrangler (one-time, via the Deploy tab in this UI)

# 2. Create production resources
npx wrangler d1 create     webapp-production    # paste the database_id into wrangler.jsonc
npx wrangler r2 bucket create webapp-bucket
npx wrangler kv:namespace create webapp_KV      # paste id into wrangler.jsonc

# 3. Push schema to remote
npx wrangler d1 migrations apply webapp-production
npx wrangler d1 execute    webapp-production --file=./seed.sql

# 4. Build + deploy
npm run build
npx wrangler pages project create learnhub-webapp --production-branch main --compatibility-date 2026-04-13
npx wrangler pages deploy dist --project-name learnhub-webapp
```

After deploy you can change any setting — login providers, AI on/off, storage backends, admin security questions — from the Admin panel without redeploying.

## 🧱 Tech stack

- Hono 4 (TypeScript + JSX) on Cloudflare Workers / Pages
- Cloudflare D1 (SQLite), KV, R2
- Vanilla-JS SPA frontend (no React build cost) styled with Tailwind CDN + FontAwesome
- Web Crypto for password hashing

## 📦 Project layout

```
webapp/
├── migrations/0001_initial_schema.sql
├── seed.sql
├── src/
│   ├── index.tsx          ← Hono entry + routing
│   ├── renderer.tsx       ← HTML shell
│   ├── lib/
│   │   ├── ai.ts          ← Jarvis semantic engine
│   │   ├── auth.ts        ← session middleware
│   │   ├── crypto.ts      ← hashing & token helpers
│   │   └── types.ts
│   └── routes/
│       ├── auth.ts        ← register / login / admin-verify / me
│       ├── users.ts       ← profile editing
│       ├── admin.ts       ← settings / users / backends / security / groups
│       ├── groups.ts      ← create / join / chat / AI in chat
│       ├── ai.ts          ← direct Jarvis chat & brain stats
│       └── content.ts     ← multi-backend upload
├── public/static/
│   ├── style.css
│   └── app.js             ← single-file SPA (~1500 lines)
├── wrangler.jsonc         ← D1/KV/R2 bindings
├── vite.config.ts
└── ecosystem.config.cjs   ← PM2 (wrangler pages dev + --persist-to)
```

## ⚠️ Items still pending

- **Cloudflare Pages deployment** — requires the user to add a Cloudflare API token in the *Deploy* tab; everything else (schema, bindings, build) is ready.
- **GitHub push** — requires the user to authorize GitHub in the *GitHub* tab.
- **Firebase / GitHub real OAuth handshakes**: the admin can configure providers, but the actual `signInWithPopup` / OAuth callback wiring on the frontend is stubbed (it shows the buttons & guides the user). Username/email login is fully working. (Wiring real Firebase Auth needs the user's Firebase web-app credentials added in *Admin → Backends*.)
- **Voice input/output in AI drawer** — not yet exposed in the new UI (the AI itself is wired, voice can be added with `webkitSpeechRecognition` / `speechSynthesis`).

## ✍️ Built by Hitesh — based on LearnHub v2.0, completely rewritten with a real backend
