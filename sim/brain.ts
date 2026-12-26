// Runs the trained brain in the browser or in Node. Same maths as brain/model.py (tests/parity checks it).
import { type Net, type Rng, TYPES, facing } from './net.ts'
import { MOVES, SIGNALS, crowns, type Move, type Minute } from './attack.ts'
type M = { r: number; c: number; w: Float32Array }
export type Weights = Record<string, { shape: number[]; data: string }>
export interface State { h: Float32Array; g: Float32Array }
export interface Guess { a: Move; t: number; p: number }
export interface Belief { on: number; owned: number[]; holds: number[]; creds: number; soon: number[] }
const HD = 40, GD = 40, ED = 12, F = SIGNALS.length, SD = 14
const sig = (x: number) => 1 / (1 + Math.exp(-x))
const soft = (v: Float32Array | number[]) => { let m = -1e9; for (const x of v) if (x > m) m = x; const e = Array.from(v, x => Math.exp(x - m)), s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s) }
const b64 = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Float32Array(u.buffer) }

export class Brain {
  p: Record<string, M> = {}
  constructor(w: Weights) { for (const k in w) { const s = w[k].shape; this.p[k] = { r: s[0], c: s[1] ?? 1, w: b64(w[k].data) } } }
  private lin(n: string, x: ArrayLike<number>, tanh = false) {
    const W = this.p[n + '.weight'], b = this.p[n + '.bias'].w, o = new Float32Array(W.r)
    for (let i = 0, q = 0; i < W.r; i++) { let s = b[i]; for (let j = 0; j < W.c; j++) s += W.w[q++] * x[j]; o[i] = tanh ? Math.tanh(s) : s }
    return o
  }
  private gru(n: string, x: ArrayLike<number>, h: Float32Array) {
    const wi = this.p[n + '.weight_ih'], wh = this.p[n + '.weight_hh'].w, bi = this.p[n + '.bias_ih'].w, bh = this.p[n + '.bias_hh'].w, H = h.length
    const a = new Float32Array(3 * H), b = new Float32Array(3 * H)
    for (let i = 0; i < 3 * H; i++) { let s = bi[i], q = i * wi.c; for (let j = 0; j < wi.c; j++) s += wi.w[q + j] * x[j]; a[i] = s; s = bh[i]; q = i * H; for (let j = 0; j < H; j++) s += wh[q + j] * h[j]; b[i] = s }
    const o = new Float32Array(H)
    for (let i = 0; i < H; i++) { const r = sig(a[i] + b[i]), z = sig(a[H + i] + b[H + i]), n = Math.tanh(a[2 * H + i] + r * b[2 * H + i]); o[i] = (1 - z) * n + z * h[i] }
    return o
  }
  start(n: number): State { return { h: new Float32Array(n * HD), g: new Float32Array(GD) } }
  /** What the defender knows about each computer: its kind, and whether it is blocked. */
  static facts(net: Net, iso: boolean[], cut: boolean[]) {
    return net.hosts.map(h => { const s = new Float32Array(SD); s[TYPES.indexOf(h.type)] = 1; s[9] = +facing(h); s[10] = h.value; s[11] = h.weak; s[12] = +iso[h.id]; s[13] = +cut[h.id]; return s })
  }
  watch(st: State, m: Minute, facts: Float32Array[], reach: boolean[][]): State {
    const n = facts.length, h2 = new Float32Array(n * HD), row = (i: number) => st.h.subarray(i * HD, (i + 1) * HD)
    const mail = new Float32Array(n * 4 * HD), inn = Array(n).fill(0), out = Array(n).fill(0)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (reach[i][j]) { out[i]++; inn[j]++ }
    const push = (to: number, slot: number, from: number, k: number) => { const v = row(from), o = to * 4 * HD + slot * HD; for (let q = 0; q < HD; q++) mail[o + q] += k * v[q] }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (reach[i][j]) { push(j, 0, i, 1 / inn[j]); push(i, 1, j, 1 / out[i]) }
    for (const [i, j, c] of merge(m.admin)) { const k = Math.log1p(c); push(j, 2, i, k); push(i, 3, j, k) }
    for (let i = 0; i < n; i++) {
      const e = this.lin('enc', [...m.x[i]].map(v => Math.min(32, Math.round(1000 * Math.log1p(v)) / 1000)).concat([...facts[i]]), true)
      const q = this.lin('msg', mail.subarray(i * 4 * HD, (i + 1) * 4 * HD), true), z = new Float32Array(2 * HD); z.set(e); z.set(q, HD)
      h2.set(this.gru('cell', z, row(i).slice()), i * HD)
    }
    const s = new Float32Array(2 * HD); s.fill(-1e9, HD)
    for (let i = 0; i < n; i++) for (let q = 0; q < HD; q++) { const v = h2[i * HD + q]; s[q] += v / n; if (v > s[HD + q]) s[HD + q] = v }
    return { h: h2, g: this.gru('gcell', this.lin('pool', s, true), st.g) }
  }
  imagine(st: State, a: number, t: number, reach: boolean[][]): State {
    const n = st.h.length / HD, e = this.p['emb.weight'].w.subarray(a * ED, (a + 1) * ED), ht = st.h.subarray(t * HD, (t + 1) * HD), h2 = new Float32Array(st.h.length)
    // Most of the input is the same for every computer, so work that part out once.
    const W = this.p['icell.weight_ih'], Uw = this.p['icell.weight_hh'].w, bi = this.p['icell.bias_ih'].w, bh = this.p['icell.bias_hh'].w, R = 3 * HD, same = new Float32Array(R), near = new Float32Array(R), hit = new Float32Array(R), x = new Float32Array(R), y0 = new Float32Array(R)
    for (let i = 0; i < R; i++) { const q = i * W.c; let u = bi[i], v = 0; for (let j = 0; j < ED; j++) u += W.w[q + j] * e[j]; for (let j = 0; j < GD; j++) u += W.w[q + ED + 1 + j] * st.g[j]; for (let j = 0; j < HD; j++) v += W.w[q + ED + 1 + GD + j] * ht[j]; same[i] = u; near[i] = v; hit[i] = W.w[q + ED] }
    for (let k = 0; k < n; k++) {
      const o = k * HD, nb = reach[t][k] ? 1 : 0, me = k === t ? 1 : 0
      for (let i = 0; i < R; i++) { x[i] = same[i] + nb * near[i] + me * hit[i]; let u = bh[i]; const q = i * HD; for (let j = 0; j < HD; j++) u += Uw[q + j] * st.h[o + j]; y0[i] = u }
      for (let i = 0; i < HD; i++) { const r = sig(x[i] + y0[i]), z = sig(x[HD + i] + y0[HD + i]), c = Math.tanh(x[2 * HD + i] + r * y0[2 * HD + i]); h2[o + i] = (1 - z) * c + z * st.h[o + i] }
    }
    const y = new Float32Array(ED + HD); y.set(e); y.set(ht, ED)
    return { h: h2, g: this.gru('igcell', y, st.g) }
  }
  moves(st: State) { return soft(this.lin('act2', this.lin('act1', st.g, true))) }
  places(st: State, a: number, facts: Float32Array[], only?: number[]) {
    const n = facts.length, v = new Float32Array(n).fill(-1e4), W = this.p['tar1.weight'], b1 = this.p['tar1.bias'].w, w2 = this.p['tar2.weight'].w, b2 = this.p['tar2.bias'].w[0], e = this.p['emb.weight'].w, same = new Float32Array(W.r)
    for (let i = 0; i < W.r; i++) { const q = i * W.c; let u = b1[i]; for (let j = 0; j < GD; j++) u += W.w[q + HD + j] * st.g[j]; for (let j = 0; j < ED; j++) u += W.w[q + HD + GD + j] * e[a * ED + j]; same[i] = u }
    const list = only ?? facts.map((_, i) => i)
    for (const k of list) { let out = b2; for (let i = 0; i < W.r; i++) { const q = i * W.c; let u = same[i]; for (let j = 0; j < HD; j++) u += W.w[q + j] * st.h[k * HD + j]; for (let j = 0; j < SD; j++) u += W.w[q + HD + GD + ED + j] * facts[k][j]; out += w2[i] * Math.tanh(u) } v[k] = out }
    return soft(v)
  }
  success(st: State, a: number, t: number) {
    const z = new Float32Array(HD + GD + ED); z.set(st.h.subarray(t * HD, (t + 1) * HD)); z.set(st.g, HD); z.set(this.p['emb.weight'].w.subarray(a * ED, (a + 1) * ED), HD + GD)
    return sig(this.lin('ok2', this.lin('ok1', z, true))[0])
  }
  belief(st: State): Belief {
    const n = st.h.length / HD, z = new Float32Array(HD + GD), owned: number[] = [], holds: number[] = []; z.set(st.g, HD)
    for (let i = 0; i < n; i++) { z.set(st.h.subarray(i * HD, (i + 1) * HD)); owned.push(sig(this.lin('comp', z)[0])); holds.push(sig(this.lin('holds', z)[0])) }
    return { on: sig(this.lin('on', st.g)[0]), owned, holds, creds: sig(this.lin('creds', st.g)[0]), soon: Array.from(this.lin('lost', st.g), sig) }
  }
  /** The most likely next steps: what the attacker does, and where. */
  next(st: State, facts: Float32Array[], k = 3): Guess[] {
    const P = this.moves(st), all: Guess[] = []
    P.forEach((p, a) => { const open = facts.map((_, i) => i).filter(i => !facts[i][12]); this.places(st, a, facts, open).forEach((q, t) => all.push({ a: MOVES[a], t, p: p * q })) })
    return all.sort((x, y) => y.p - x.p).slice(0, k)
  }
}
function merge(e: [number, number, number][]) { const m = new Map<number, [number, number, number]>(); for (const [i, j, c] of e) { const k = i * 1000 + j; m.set(k, [i, j, c]) } return m.values() }

export interface Futures { lose: number; visits: number[]; paths: { a: Move; t: number }[][] }
/** Dream many futures from here. Rules of the network decide what is possible; the brain decides what is likely. */
export function futures(b: Brain, st: State, net: Net, iso: boolean[], cut: boolean[], bel: Belief, r: Rng, count = 80, depth = 6): Futures {
  const n = net.hosts.length, visits = Array(n).fill(0), paths: Futures['paths'] = [], facts = Brain.facts(net, iso, cut), H = net.hosts, crown = crowns(net); let lose = 0
  for (let c = 0; c < count; c++) {
    const own = bel.owned.map((p, i) => r() < p && !iso[i]), holds = bel.holds.map(p => r() < p); let creds = r() < bel.creds, s = st; const path: Futures['paths'][number] = []
    for (let d = 0; d < depth; d++) {
      const near = (i: number) => own.some((o, j) => o && net.reach[j][i])
      const can = (a: Move, i: number) => !iso[i] && (a === 'scan' ? facing(H[i]) && !own[i] : a === 'breakin' ? (facing(H[i]) || H[i].type === 'desk') && !own[i] : a === 'password' ? !creds && (own[i] || (H[i].type === 'identity' && near(i))) : a === 'look' ? own[i] : a === 'move' ? !own[i] && near(i)
        : a === 'callhome' ? own[i] && !cut[i] : a === 'collect' ? (own[i] || (creds && near(i) && ['data', 'files', 'backup'].includes(H[i].type))) : a === 'steal' ? own[i] && !cut[i] && holds.some((h, j) => h && (j === i || net.reach[i][j])) : own[i] && (['data', 'files', 'backup', 'app'].includes(H[i].type) || crown.includes(i)))
      const T = MOVES.map(a => H.map(h => h.id).filter(i => can(a, i))), foothold = own.some(Boolean)
      const P = b.moves(s).map((p, a) => (T[a].length && !(foothold && a < 2) ? p : 0)); if (!P.some(p => p > 0)) break
      const a = r.weighted(P), q = b.places(s, a, facts, T[a]), t = T[a][r.weighted(T[a].map(i => q[i]))], m = MOVES[a], ok = r() < b.success(s, a, t)
      path.push({ a: m, t }); visits[t] += 1 / count
      if (ok) { if (m === 'breakin' || m === 'move') own[t] = true; if (m === 'password') creds = true; if (m === 'collect') holds[t] = true }
      if (ok && ((m === 'damage' && crown.includes(t)) || (m === 'steal' && holds.some((h, j) => h && crown.includes(j))))) { lose++; break }
      s = b.imagine(s, a, t, net.reach)
    }
    paths.push(path)
  }
  return { lose: lose / count, visits, paths }
}
export interface Plan { kind: 'isolate' | 'cut' | 'none'; ts: number[]; lose: number; people: number; doubt: number }
/** Try each sensible block on a copy of the company, and compare: one computer, or everything he seems to hold. */
export function plans(b: Brain, st: State, net: Net, iso: boolean[], cut: boolean[], bel: Belief, r: () => Rng, guess: Guess[], count = 40): Plan[] {
  const base = futures(b, st, net, iso, cut, bel, r(), count).lose, rank = net.hosts.map(h => h.id).filter(i => !iso[i]).sort((x, y) => bel.owned[y] - bel.owned[x])
  const held = rank.filter(i => bel.owned[i] > .5), sets: number[][] = [...new Set([...rank.slice(0, 3), ...guess.map(g => g.t)])].filter(i => !iso[i]).slice(0, 5).map(i => [i])
  if (held.length > 1) sets.push(held.slice(0, 5)); if (held.length > 2) sets.push(held.slice().sort((x, y) => net.hosts[y].value - net.hosts[x].value).slice(0, 2))
  const out: Plan[] = [{ kind: 'none', ts: [], lose: base, people: 0, doubt: 0 }], people = (t: number[]) => Math.max(0, ...t.map(i => net.hosts[i].people))
  for (const ts of sets) { const i2 = iso.slice(); ts.forEach(t => (i2[t] = true)); out.push({ kind: 'isolate', ts, people: people(ts), doubt: ts.reduce((a, t) => a + 1 - bel.owned[t], 0), lose: futures(b, st, net, i2, cut, bel, r(), count).lose }) }
  if (held.length) { const c2 = cut.slice(); held.forEach(t => (c2[t] = true)); out.push({ kind: 'cut', ts: held.slice(0, 5), people: 0, doubt: 0, lose: futures(b, st, net, iso, c2, bel, r(), count).lose }) }
  return out
}
/** Prefer the plan that stops fewer people, touches fewer computers, and does not block one that is probably innocent. */
export const CARE = { people: .0006, each: .015, doubt: .6 }
export const cost = (p: Plan) => p.lose + Math.min(.12, p.people * CARE.people) + CARE.each * p.ts.length + CARE.doubt * p.doubt
export const best = (ps: Plan[]) => ps.slice().sort((a, b) => cost(a) - cost(b))[0]
