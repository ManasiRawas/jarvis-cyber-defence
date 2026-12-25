// Talks: speaks aloud, listens, and understands questions about this company. Works without any AI service.
import type { Host } from '../../sim/net.ts'
type Tts = { speak(t: string, o?: any): Promise<void>; stop(): void }
let tts: Tts | null = null; (globalThis as any).claude?.use?.('tts').then((t: Tts | null) => (tts = t)).catch(() => {})
export const voice = { on: true }
export function hush() { try { tts?.stop() } catch {} try { speechSynthesis?.cancel() } catch {} }
export async function say(text: string) {
  if (!voice.on) return; hush()
  if (tts) { try { await tts.speak(text, { rate: 1.08, language: 'en' }); return } catch (e: any) { if (['replaced', 'viewer_stopped', 'busy'].includes(e?.code)) return } }
  if ('speechSynthesis' in globalThis) { const u = new SpeechSynthesisUtterance(text), v = speechSynthesis.getVoices(); u.voice = v.find(x => /en-GB/i.test(x.lang)) ?? v.find(x => /^en/i.test(x.lang)) ?? null; u.rate = 1.05; speechSynthesis.speak(u) }
}
const SR = (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition
export const canListen = !!SR
export function listen(done: (t: string) => void, state: (s: 'on' | 'off' | 'refused' | 'part', t?: string) => void) {
  const r = new SR(); r.lang = 'en-IN'; r.interimResults = true; r.maxAlternatives = 1
  r.onresult = (e: any) => { const q = e.results[e.results.length - 1]; if (q.isFinal) done(q[0].transcript); else state('part', q[0].transcript) }
  r.onerror = (e: any) => state(e.error === 'not-allowed' || e.error === 'audio-capture' || e.error === 'service-not-allowed' ? 'refused' : 'off'); r.onend = () => state('off'); r.start(); state('on'); return r
}
export type Ask = { do: 'block' | 'cut' | 'undo' | 'yes' | 'no' | 'next' | 'why' | 'status' | 'show' | 'who' | 'score' | 'pause' | 'play' | 'new' | 'attack' | 'defend' | 'home' | 'help' | 'whatif' | 'unknown'; t: number }
const near = (a: string, b: string) => { const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + +(a[i - 1] !== b[j - 1])); return d[m][n] }
export function find(q: string, hosts: Host[]) {
  const W = q.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean); let best = -1, top = 0
  for (const h of hosts) { const N = h.name.toLowerCase().split(/\s+/), hit = N.filter(w => W.some(x => x === w || (w.length > 4 && near(x, w) <= 1))); const s = hit.reduce((a, w) => a + (/^(team|server|desk|system|the|staff|database|it)$/.test(w) ? .4 : 1), 0) + (hit.length === N.length ? 1 : 0); if (s > top + .01 && s >= .9) { top = s; best = h.id } }
  return best
}
export function parse(q: string, hosts: Host[]): Ask {
  const s = ' ' + q.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').replace(/^ ?(hey |ok |okay )?jarvis /, '') + ' ', t = find(s, hosts), has = (r: RegExp) => r.test(s)
  const d: Ask['do'] = has(/ what if | what happens if /) ? 'whatif' : has(/ (undo|unblock|reconnect|restore|release|bring back|put back) /) ? 'undo' : has(/ (cut|disconnect|stop) .*(internet|outside)/) ? 'cut'
    : has(/ (don't|do not|not now|no|wait|leave it) /) && !has(/ why /) ? 'no' : has(/ (block|isolate|quarantine|shut|lock down|cut off) /) ? 'block' : has(/ (why|how do you know|reason|explain|sure) /) ? 'why' : has(/ (yes|do it|go ahead|approve|approved|proceed|haan) /) ? 'yes'
    : has(/ (next|predict|going to|will (he|they|it|the attacker)|where.*(go|head)) /) ? 'next' : has(/ (how good|accura\w*|score|trust you|how often|reliable) /) ? 'score' : has(/ (pause|hold on|freeze) /) ? 'pause' : has(/ (resume|continue|play|carry on) /) ? 'play' : has(/ (new attack|start again|restart|again|start over) /) ? 'new'
    : has(/ (let me attack|i attack|be the attacker|attack mode) /) ? 'attack' : has(/ (defend|defence|defense|protect) /) ? 'defend' : has(/ (whole city|overview|zoom out|everything|home) /) ? 'home' : has(/ (help|what can you do|commands) /) ? 'help' : has(/ (who|which|taken over|infected|compromised|affected|hacked) /) && t < 0 ? 'who'
    : t >= 0 ? 'show' : has(/ (status|happening|going on|how are we|situation|safe|report|brief|wake|hello|hi|morning) /) ? 'status' : 'unknown'
  return { do: d, t }
}
