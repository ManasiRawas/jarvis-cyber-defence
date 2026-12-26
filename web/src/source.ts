// Where the traffic comes from: a real recording, your own logs, or the simulated bank. The rest of the app does not care which.
import { type Net, rng, aurelia } from '../../sim/net.ts'
import { World, Attacker, variedStyle, S, type Move, type Minute } from '../../sim/attack.ts'
import { TextReader, packets, empty, build, type Case, type Records } from '../../sim/logs.ts'
import RECORDINGS from '../../data/recordings.json'; import playbooks from '../../data/playbooks.json'; import next from '../../data/next.json'

/** A step the attacker took. `stopped` means a block you approved was in its way. */
export interface Step { min: number; a: Move; t: number; from: number; ok: boolean; stopped: boolean }
export interface Source {
  kind: 'recording' | 'yours' | 'simulated'; title: string; net: Net; ips: string[]; t0: number; length: number
  tick(): Minute | null; t: number; iso: boolean[]; cut: boolean[]
  /** Steps that have come to light up to now, oldest first. */ steps: Step[]; over: '' | 'lost' | 'saved' | 'end'
  owned: boolean[]; note: string; attacker: string[]; ahead: () => Step[]
}
const off = (n: number) => Array(n).fill(false) as boolean[]

/** Plays recorded minutes. A block removes what could no longer have happened, and says so. */
function replay(c: Case, kind: Source['kind'], title: string, plan: Step[], note: string, attacker: string[] = []): Source {
  const n = c.net.hosts.length, todo = plan.map(s => ({ ...s })), clean = off(n), known = new Set<string>(), judge = kind === 'recording'
  const s: Source = { kind, title, net: c.net, ips: c.ips, t0: c.t0, length: c.minutes.length, t: 0, iso: off(n), cut: off(n), steps: [], over: '', owned: off(n), note, attacker, ahead: () => todo.filter(e => e.min > s.t),
    tick() {
      if (s.t >= c.minutes.length || s.over) { s.over ||= 'end'; return null }
      const m = c.minutes[s.t], x = m.x.map((v, i) => { const o = v.slice(); if (s.iso[i]) o.fill(0); else if (s.cut[i] || clean[i]) for (const k of ['internet', 'newplace', 'rhythm'] as const) o[S[k]] = 0; if (!s.iso[i] && s.iso.some(Boolean)) { o[S.adminin] = 0; o[S.adminout] = 0 } return o })
      const admin = m.admin.filter(([a, b]) => !s.iso[a] && !s.iso[b]); admin.forEach(([a, b, v]) => { if (s.iso.some(Boolean)) { x[a][S.adminout] += v; x[b][S.adminin] += v } })
      const flows = m.flows.filter(f => !(f.s >= 0 && s.iso[f.s]) && !(f.t >= 0 && s.iso[f.t]) && !((f.t < 0 && (s.cut[f.s] || clean[f.s])) || (f.s < 0 && s.cut[f.t])))
      for (const e of todo) if (e.min === s.t) {
        const by = e.from >= 0 ? e.from : e.t; e.stopped = s.iso[by] || s.iso[e.t] || s.cut[by] || (e.a !== 'breakin' && !s.owned[by])
        if (!e.stopped && (e.a === 'breakin' || e.a === 'move')) s.owned[e.t] = true; if (e.stopped && e.a === 'move') clean[e.t] = true; s.steps.push(e); flows.push({ s: e.a === 'breakin' ? -1 : by, t: e.a === 'steal' || e.a === 'callhome' ? -1 : e.t, kind: 'bad', n: 9 })
      }
      if (judge && s.owned.every((o, i) => !o || s.iso[i] || s.cut[i]) && s.owned.some(Boolean)) s.over = 'saved'
      if (!judge) for (const [a, b] of m.admin) { const k = `${a},${b}`; if (!known.has(k)) { known.add(k); if (s.t > 3) s.steps.push({ min: s.t, a: 'move', t: b, from: a, ok: true, stopped: s.iso[a] || s.iso[b] }) } }
      s.t++; if (s.t >= c.minutes.length) s.over ||= 'end'; return { x, admin, flows }
    } }
  return s
}
export type RecId = keyof typeof RECORDINGS
export async function recording(id: RecId): Promise<Source> {
  const R = RECORDINGS[id], text = await (await fetch(`./recordings/${id}.log`)).text(), o = empty(), r = new TextReader('conn.log', o); r.push(text); r.end(); for (const [ip, n] of Object.entries(R.names)) o.names.set(ip, n)
  const c = build(o), at = (ip: string | null) => (ip ? c.ips.indexOf(ip) : -1), steps = (R.steps as [number, Move, string, string | null][]).map(([min, a, t, from]) => ({ min, a, t: at(t), from: at(from), ok: true, stopped: false }))
  return replay(c, 'recording', R.title, steps, 'Real network traffic, recorded while security professionals re-enacted the APT29 hacker group on real Windows computers.', R.attacker)
}
export function yours(rec: Records): Source { const c = build(rec); return replay(c, 'yours', 'Your network', [], `${rec.kind}: ${c.conns.toLocaleString('en-US')} conversations between ${c.net.hosts.length} computers${c.left ? ` (the busiest of ${c.net.hosts.length + c.left})` : ''}.`) }
export async function readFiles(files: File[], say: (p: number) => void): Promise<Records> {
  const o = empty(), all = files.reduce((a, f) => a + f.size, 0); let done = 0
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer()), m = (head[0] << 24 | head[1] << 16 | head[2] << 8 | head[3]) >>> 0, gz = head[0] === 0x1f && head[1] === 0x8b
    if ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1, 0x0a0d0d0a].includes(m)) { packets(await f.arrayBuffer(), o); done += f.size; say(done / all); continue }
    if (head[0] === 0x50 && head[1] === 0x4b) throw new Error(`${f.name} is a zip file. Please unzip it first.`)
    let st: ReadableStream<any> = f.stream().pipeThrough(new TransformStream({ transform(c: Uint8Array, q) { done += c.length; say(done / all); q.enqueue(c) } })); if (gz) st = st.pipeThrough(new DecompressionStream('gzip')); const rd = st.pipeThrough(new TextDecoderStream() as any).getReader(), r = new TextReader(f.name, o); let last = performance.now()
    for (;;) { const { value, done: end } = await rd.read(); if (end) break; r.push(value as string); if (performance.now() - last > 40) { await new Promise(z => setTimeout(z)); last = performance.now() } } r.end()
  }
  return o
}
/** A bank with 23 computers and an attacker who chooses for itself, in the order a real incident followed. */
export function simulated(net: Net = aurelia(), title = 'Simulated bank'): Source {
  const r = rng(Date.now() % 1e9), books = (playbooks as any[]).flatMap(p => p.seqs.map((q: Move[]) => ({ name: p.name as string, q }))), b = r.pick(books), w = new World(net, r, variedStyle(r), .8), at = new Attacker(w, b.q, next as any, .1, r.int(3, 6)); at.patience = 2; let seen = 0
  const s: Source = { kind: 'simulated', title, net, ips: [], t0: 0, length: 0, t: 0, iso: w.iso, cut: w.cut, steps: [], over: '', owned: w.owned, note: `An invented company. The attacker chooses its own moves, in the order of a real incident: ${b.name}.`, attacker: [], ahead: () => [],
    tick() { if (s.over) return null; at.tick(); if (w.now && w.now.start === w.t) s.steps.push({ min: w.t, a: w.now.a, t: w.now.t, from: w.now.from, ok: true, stopped: false }); const m = w.minute(); while (seen < w.log.length) { const e = w.log[seen++], q = s.steps.find(z => z.min === e.start && z.a === e.a && z.t === e.t); if (q && !e.ok) { q.ok = false; q.stopped = w.iso[e.t] || (e.from >= 0 && w.iso[e.from]) } } s.t = w.t; if (w.lost) s.over = 'lost'; else if (at.gone || w.t > 90) s.over = 'saved'; return m } }
  return s
}
