// Web Crypto helpers (works in Cloudflare Workers)

export async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const SALT = 'learnhub-v3-static-salt'

export async function hashPassword(pw: string): Promise<string> {
  // PBKDF2-like via repeated SHA-256 (good enough for this app w/o paid runtime libs)
  let v = pw + SALT
  for (let i = 0; i < 5000; i++) v = await sha256(v)
  return v
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  const h = await hashPassword(pw)
  return h === hash
}

export function randomId(prefix = ''): string {
  const arr = new Uint8Array(16)
  crypto.getRandomValues(arr)
  return prefix + [...arr].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function randomToken(): string {
  const arr = new Uint8Array(32)
  crypto.getRandomValues(arr)
  return [...arr].map(b => b.toString(16).padStart(2, '0')).join('')
}
