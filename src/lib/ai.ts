// ===================================================================
// JARVIS AI - Semantic, Learning, Web-Researching
// ===================================================================
// Design goal: don't store full sentences. Instead, store CONCEPTS,
// associations (co-occurrence weights), and FACTS extracted from
// public free sources (Wiktionary, Wikipedia, DuckDuckGo Instant
// Answer, ddg lite). Reply is generated fresh each time by combining
// definitions, related concepts, and live facts -- so replies feel
// new and rarely repeat verbatim.
// ===================================================================

import type { Bindings } from './types'
import { randomId } from './crypto'

const STOPWORDS = new Set([
  'what','who','where','when','why','how','which','whose','define','definition','meaning','mean','tell','explain',
  'the','is','a','an','and','or','but','if','then','else','of','to','in','on',
  'at','by','for','with','about','against','between','into','through','during',
  'before','after','above','below','from','up','down','out','off','over','under',
  'again','further','once','here','there','when','where','why','how','all','any',
  'both','each','few','more','most','other','some','such','no','nor','not','only',
  'own','same','so','than','too','very','can','will','just','don','should','now',
  'i','me','my','myself','we','our','ours','you','your','yours','he','she','it',
  'they','them','this','that','these','those','am','are','was','were','be','been',
  'being','have','has','had','having','do','does','did','doing','would','could',
  'shall','may','might','must','about','please','tell','give','want','need','know'
])

function normalize(s: string) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim()
}

function tokenize(s: string): string[] {
  return normalize(s).split(' ').filter(t => t.length > 1 && !STOPWORDS.has(t))
}

// crude lemmatization — conservative (don't trim 'is', 'us', 'sis' endings)
function lemma(t: string): string {
  if (/(sis|us|is|ous|ics|ness|ment)$/.test(t)) return t   // preserve scientific & abstract nouns
  if (t.endsWith('ies') && t.length > 5) return t.slice(0, -3) + 'y'
  if (t.endsWith('sses')) return t.slice(0, -2)
  if (t.endsWith('ing') && t.length > 6) return t.slice(0, -3)
  if (t.endsWith('ed')  && t.length > 5) return t.slice(0, -2)
  if (t.endsWith('s')   && !t.endsWith('ss') && t.length > 4) return t.slice(0, -1)
  return t
}

// Extract the actual topic from a question, e.g. "what is photosynthesis?" -> "photosynthesis"
function extractTopic(text: string): string {
  const t = text.toLowerCase().trim().replace(/[?.!]+$/, '')
  let m
  if ((m = t.match(/^(?:what\s+(?:is|are|was|were|does|do))\s+(?:an?\s+|the\s+)?(.+?)(?:\s+mean(?:s|t)?)?$/))) return m[1].trim()
  if ((m = t.match(/^(?:define|definition\s+of|meaning\s+of)\s+(?:an?\s+|the\s+)?(.+)$/))) return m[1].trim()
  if ((m = t.match(/^(?:who|where|when|why|how)\s+(?:is|was|are|were|does|do|did)\s+(?:an?\s+|the\s+)?(.+)$/))) return m[1].trim()
  if ((m = t.match(/^(?:tell\s+me\s+about|explain)\s+(.+)$/))) return m[1].trim()
  return ''
}

type Intent =
  | 'greeting' | 'farewell' | 'thanks' | 'identity' | 'capability'
  | 'definition' | 'how' | 'why' | 'who' | 'when' | 'where'
  | 'emotional' | 'help' | 'unknown'

function detectIntent(text: string): Intent {
  const t = text.toLowerCase().trim()
  if (/^(hi|hello|hey|namaste|salaam|yo|hola)\b/.test(t)) return 'greeting'
  if (/\b(bye|goodbye|see ya|alvida)\b/.test(t)) return 'farewell'
  if (/\b(thanks|thank you|shukriya|dhanyavad)\b/.test(t)) return 'thanks'
  if (/\b(who are you|what are you|your name|tum kaun|aap kaun)\b/.test(t)) return 'identity'
  if (/\b(what can you do|how can you help|capabilities)\b/.test(t)) return 'capability'
  if (/^what is\b|^define\b|^meaning of\b|^what does .* mean/.test(t)) return 'definition'
  if (/^how\b/.test(t)) return 'how'
  if (/^why\b/.test(t)) return 'why'
  if (/^who\b/.test(t)) return 'who'
  if (/^when\b/.test(t)) return 'when'
  if (/^where\b/.test(t)) return 'where'
  if (/\b(sad|happy|tired|confused|frustrated|angry|lonely)\b/.test(t)) return 'emotional'
  if (/\b(help|assist|guide)\b/.test(t)) return 'help'
  return 'unknown'
}

// ============== Free web research ==============
async function fetchWiktionary(word: string): Promise<string | null> {
  try {
    const r = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
      { headers: { 'User-Agent': 'LearnHub-Jarvis/1.0' } })
    if (!r.ok) return null
    const j: any = await r.json()
    const en = j?.en
    if (!Array.isArray(en) || en.length === 0) return null
    const defs: string[] = []
    for (const block of en) {
      if (Array.isArray(block.definitions)) {
        for (const d of block.definitions) {
          if (d.definition) defs.push(stripHtml(d.definition))
          if (defs.length >= 3) break
        }
      }
      if (defs.length >= 3) break
    }
    return defs.length ? defs.join(' • ') : null
  } catch { return null }
}

async function fetchWikipediaSummary(query: string): Promise<string | null> {
  try {
    const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query.replace(/\s+/g,'_'))}`,
      { headers: { 'User-Agent': 'LearnHub-Jarvis/1.0' } })
    if (!r.ok) return null
    const j: any = await r.json()
    return j?.extract || null
  } catch { return null }
}

async function fetchDuckDuckGo(query: string): Promise<string | null> {
  try {
    const r = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`)
    if (!r.ok) return null
    const j: any = await r.json()
    return j?.AbstractText || j?.Definition || null
  } catch { return null }
}

function stripHtml(s: string) {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
}

// ============== Brain memory in D1 ==============
async function ingestConcepts(db: D1Database, tokens: string[], factSrc?: { topic: string, fact: string, source: string }) {
  const lemmas = [...new Set(tokens.map(lemma).filter(t => t.length > 1))]
  if (lemmas.length === 0) return

  const stmts: D1PreparedStatement[] = []
  for (const t of lemmas) {
    stmts.push(db.prepare(
      `INSERT INTO ai_concepts(token, freq) VALUES(?, 1)
       ON CONFLICT(token) DO UPDATE SET freq = freq + 1, updated_at = datetime('now')`
    ).bind(t))
  }
  for (let i = 0; i < lemmas.length; i++) {
    for (let j = i+1; j < Math.min(lemmas.length, i+6); j++) {
      const [a,b] = [lemmas[i], lemmas[j]].sort()
      stmts.push(db.prepare(
        `INSERT INTO ai_associations(token_a, token_b, weight) VALUES(?,?,0.5)
         ON CONFLICT(token_a, token_b) DO UPDATE SET weight = weight + 0.1`
      ).bind(a, b))
    }
  }
  if (factSrc) {
    stmts.push(db.prepare(
      `INSERT INTO ai_facts(id, topic, fact, source, confidence) VALUES(?,?,?,?,?)`
    ).bind(randomId('f_'), factSrc.topic.toLowerCase(), factSrc.fact, factSrc.source, 0.75))
  }
  try { await db.batch(stmts) } catch {}
}

async function recallFact(db: D1Database, topic: string): Promise<string | null> {
  try {
    const r = await db.prepare(
      `SELECT fact FROM ai_facts WHERE topic = ? ORDER BY confidence DESC, created_at DESC LIMIT 1`
    ).bind(topic.toLowerCase()).first<{ fact: string }>()
    return r?.fact || null
  } catch { return null }
}

async function relatedConcepts(db: D1Database, tokens: string[]): Promise<string[]> {
  try {
    if (tokens.length === 0) return []
    const placeholders = tokens.map(() => '?').join(',')
    const r = await db.prepare(
      `SELECT token_b AS t FROM ai_associations WHERE token_a IN (${placeholders})
       UNION ALL
       SELECT token_a AS t FROM ai_associations WHERE token_b IN (${placeholders})
       ORDER BY 1 LIMIT 8`
    ).bind(...tokens, ...tokens).all<{ t: string }>()
    return (r.results || []).map(x => x.t).filter(x => !tokens.includes(x))
  } catch { return [] }
}

// ============== Reply generator ==============
function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)] }

const GREETINGS = [
  "Hello! I'm Jarvis. How can I help you today?",
  "Hi there! Ask me anything — definitions, concepts, or live facts from the web.",
  "Hey! Ready to learn something new together?",
  "Namaste! What would you like to explore?"
]
const FAREWELLS = [
  "Goodbye! I'll be here whenever you need me.",
  "See you soon — keep learning!",
  "Take care! Come back anytime."
]
const THANKS = [
  "You're very welcome!",
  "Glad I could help — keep the questions coming.",
  "Anytime! That's what I'm here for."
]
const IDENTITY = [
  "I'm Jarvis — your learning AI built into LearnHub. I read public free sources (Wiktionary, Wikipedia, DuckDuckGo) and remember concepts I've seen so my answers keep improving.",
  "I'm your AI companion. I don't memorize sentences — I learn meanings of words, link related ideas, and look up the live web when needed.",
  "Jarvis here. I understand intent, look up free dictionaries, and build a concept map from every conversation."
]
const CAPABILITY = [
  "I can explain concepts, define words, answer 'what/how/why' questions, summarize topics from Wikipedia, and remember things across our chats.",
  "Definitions, real-time facts, concept maps, study help — and I keep learning from public chats so I get sharper over time."
]
const EMOTIONAL = [
  "I hear you. Want to talk about it, or should we try a quick distraction with a topic you love?",
  "That sounds tough. I'm here — tell me a bit more, or pick a subject and we'll dive in.",
  "Thanks for sharing. Sometimes the brain just needs a small win — want me to teach you something light?"
]

function joinSmart(parts: string[]): string {
  return parts.filter(Boolean).map(s => s.trim().replace(/\s+/g,' ')).join(' ')
}

export async function jarvisRespond(opts: {
  env: Bindings
  text: string
  userName?: string
  canSearchWeb?: boolean
}): Promise<{ reply: string, sources: string[] }> {
  const { env, text } = opts
  const searchWeb = opts.canSearchWeb !== false
  const sources: string[] = []
  const intent = detectIntent(text)
  const tokens = tokenize(text).map(lemma)

  // Try a clean topic extracted from the question itself
  const extracted = extractTopic(text)
  const keyphrase = extracted || tokens.slice(-3).join(' ') || text.trim()

  // Quick intents
  if (intent === 'greeting') {
    const name = opts.userName ? `, ${opts.userName}` : ''
    return { reply: pick(GREETINGS).replace('Hello!', `Hello${name}!`), sources }
  }
  if (intent === 'farewell') return { reply: pick(FAREWELLS), sources }
  if (intent === 'thanks')   return { reply: pick(THANKS), sources }
  if (intent === 'identity') return { reply: pick(IDENTITY), sources }
  if (intent === 'capability') return { reply: pick(CAPABILITY), sources }
  if (intent === 'emotional') return { reply: pick(EMOTIONAL), sources }

  // Try memory first
  const memorized = await recallFact(env.DB, keyphrase)

  // Live research (parallel)
  let dict: string | null = null
  let wiki: string | null = null
  let ddg: string | null = null

  if (searchWeb) {
    // Use the extracted topic if available, else last content word
    const subject = (extracted ? extracted.split(/\s+/).pop()! : (tokens.slice(-1)[0] || keyphrase))
    const [d, w, dq] = await Promise.all([
      fetchWiktionary(subject),
      fetchWikipediaSummary(keyphrase),
      fetchDuckDuckGo(keyphrase)
    ])
    dict = d; wiki = w; ddg = dq
    if (dict) sources.push('Wiktionary')
    if (wiki) sources.push('Wikipedia')
    if (ddg)  sources.push('DuckDuckGo')
  }

  // Learn
  await ingestConcepts(env.DB, tokens,
    wiki ? { topic: keyphrase, fact: wiki, source: 'wikipedia' } :
    dict ? { topic: keyphrase, fact: dict, source: 'wiktionary' } :
    ddg  ? { topic: keyphrase, fact: ddg,  source: 'duckduckgo' } : undefined)

  const related = await relatedConcepts(env.DB, tokens)

  // Compose a *fresh* reply by mixing parts (varies each time)
  const opener = pick([
    `Great question about "${keyphrase}".`,
    `Here's what I found on "${keyphrase}".`,
    `Let me break "${keyphrase}" down for you.`,
    `On "${keyphrase}" — quick take:`
  ])

  const factBits: string[] = []
  if (dict)     factBits.push(`Meaning: ${dict}.`)
  if (wiki)     factBits.push(wiki)
  else if (ddg) factBits.push(ddg)
  else if (memorized) factBits.push(`(from my memory) ${memorized}`)

  const closer = related.length
    ? pick([
        `If you want, we can also explore: ${related.slice(0,4).join(', ')}.`,
        `Related ideas worth checking: ${related.slice(0,4).join(', ')}.`,
        `Want to go deeper? Try: ${related.slice(0,4).join(', ')}.`
      ])
    : pick([
        `Ask a follow-up and I'll dig further.`,
        `Want a simpler explanation or a deeper one?`,
        ``
      ])

  let reply: string
  if (factBits.length === 0) {
    // Truly nothing found — produce a thoughtful fallback (still fresh)
    reply = joinSmart([
      opener,
      pick([
        `I don't have a confident answer yet from my free sources.`,
        `Public dictionaries didn't return a match.`,
        `I couldn't fetch a reliable definition just now.`
      ]),
      pick([
        `Could you rephrase, or give me one more clue?`,
        `Try rewording, or be a bit more specific.`,
        `Could you share the context where you saw this?`
      ])
    ])
  } else {
    reply = joinSmart([opener, ...factBits, closer])
  }

  // Append sources line lightly
  if (sources.length) {
    reply += `  \n_sources: ${sources.join(', ')}_`
  }

  return { reply, sources }
}

export { tokenize, lemma, ingestConcepts }
