export type Bindings = {
  DB: D1Database
  KV: KVNamespace
  R2: R2Bucket
}

export type Variables = {
  user?: {
    id: string
    username: string
    role: 'admin' | 'user'
  }
}

export type UserRow = {
  id: string
  username: string
  email: string | null
  phone: string | null
  password_hash: string
  display_name: string | null
  photo_url: string | null
  role: 'admin' | 'user'
  auth_provider: string
  provider_uid: string | null
  is_active: number
  is_chat_blocked: number
  bio: string | null
  created_at: string
  last_login: string | null
}
