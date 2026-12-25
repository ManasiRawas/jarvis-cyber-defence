// The attacker (inside the simulation only) and the traffic every computer produces each minute.
import { type Net, type Rng, facing } from './net.ts'
export const MOVES = ['scan', 'breakin', 'password', 'look', 'move', 'callhome', 'collect', 'steal', 'damage'] as const
export type Move = (typeof MOVES)[number]
export const SIGNALS = ['knocks', 'halfopen', 'badlogins', 'peers', 'ports', 'adminout', 'adminin', 'datain', 'dataout', 'internet', 'rhythm', 'newplace', 'refused', 'tickets', 'rewrites'] as const
export const S = Object.fromEntries(SIGNALS.map((s, i) => [s, i])) as Record<(typeof SIGNALS)[number], number>
export interface Flow { s: number; t: number; kind: 'normal' | 'admin' | 'data' | 'bad'; n: number }      // -1 is the internet
export interface Event { a: Move; t: number; from: number; start: number; end: number; ok: boolean }
export interface Style { pace: number; quiet: number; focus: number; loud: number }
export interface Minute { x: Float32Array[]; admin: [number, number, number][]; flows: Flow[] }
type Odd = { kind: string; who: number; until: number; to: number[] }

export class World {
  t = 0; owned: boolean[]; beacon: boolean[]; iso: boolean[]; cut: boolean[]; holds: number[]
  creds = false; lost: 'steal' | 'damage' | null = null; lostAt = -1; started = false
  log: Event[] = []; now: Event | null = null; private odd: Odd[] = []
  net: Net; r: Rng; style: Style; busy: number
  constructor(net: Net, r: Rng, style: Style = { pace: 2, quiet: 1, focus: 2.5, loud: 1 }, busy = 1) {
    this.net = net; this.r = r; this.style = style; this.busy = busy
    const n = net.hosts.length
    this.owned = Array(n).fill(false); this.beacon = Array(n).fill(false); this.iso = Array(n).fill(false); this.cut = Array(n).fill(false); this.holds = Array(n).fill(0)
  }
  live(i: number) { return this.owned[i] && !this.iso[i] }
  sources(t: number) { return this.net.hosts.filter(h => this.live(h.id) && this.net.reach[h.id][t]).map(h => h.id) }
  /** Which computers this move could be aimed at right now. */
  targets(a: Move): number[] {
    const H = this.net.hosts, ok = (i: number) => !this.iso[i]
    const near = (i: number) => this.sources(i).length > 0
    const f: Record<Move, (i: number) => boolean> = {
      scan: i => facing(H[i]) && ok(i) && !this.owned[i],
      breakin: i => (facing(H[i]) || H[i].type === 'desk') && ok(i) && !this.owned[i],
      password: i => !this.creds && ok(i) && (this.live(i) || (H[i].type === 'identity' && near(i))),
      look: i => this.live(i),
      move: i => ok(i) && !this.owned[i] && near(i),
      callhome: i => this.live(i) && !this.beacon[i] && !this.cut[i],
      collect: i => ok(i) && ['data', 'files', 'backup'].includes(H[i].type) && !this.holds[i] && (this.live(i) || (this.creds && near(i))),
      steal: i => this.live(i) && !this.cut[i] && this.holds.some((v, j) => v > 0 && (j === i || this.net.reach[i][j])),
      damage: i => this.live(i) && ['data', 'files', 'backup', 'app'].includes(H[i].type),
    }
    return H.map(h => h.id).filter(f[a])
  }
  /** Start a move; it lasts a few minutes. */
  begin(a: Move, t: number, minutes?: number): Event {
    const src = a === 'move' || (a === 'collect' && !this.live(t)) || (a === 'password' && !this.live(t)) ? this.sources(t) : [t]
    const from = a === 'scan' || a === 'breakin' ? -1 : src.length ? this.r.pick(src) : t
    const hard = ['identity', 'admin', 'data', 'backup'].includes(this.net.hosts[t].type)
    let p = 1
    if (a === 'move') p = this.creds ? .9 : hard ? .35 : .55 + .35 * this.net.hosts[t].weak
    if (a === 'breakin') p = .5 + .45 * this.net.hosts[t].weak
    if (a === 'password') p = .85
    const d = minutes ?? 1 + this.r.pois(this.style.pace - 1)
    this.started = true
    return (this.now = { a, t, from, start: this.t, end: this.t + d - 1, ok: this.r() < p })
  }
  private finish(e: Event) {
    this.log.push(e); this.now = null
    if (this.iso[e.t] || (e.from >= 0 && this.iso[e.from])) { e.ok = false; return }
    if (!e.ok) return
    if (e.a === 'breakin' || e.a === 'move') this.owned[e.t] = true
    if (e.a === 'password') this.creds = true
    if (e.a === 'callhome') this.beacon[e.t] = true
    if (e.a === 'collect') this.holds[e.t] = this.net.hosts[e.t].value
    const crown = (i: number) => this.net.hosts[i].type === 'data'
    if (e.a === 'steal' && !this.cut[e.t] && this.holds.some((v, j) => v > 0 && crown(j))) this.end('steal')
    if (e.a === 'damage' && crown(e.t)) this.end('damage')
  }
  private end(k: 'steal' | 'damage') { if (!this.lost) { this.lost = k; this.lostAt = this.t } }
  isolate(i: number, on = true) { this.iso[i] = on }
  cutOutside(i: number, on = true) { this.cut[i] = on; if (on) this.beacon[i] = false }

  /** One minute of traffic: normal work, harmless oddities that look bad, and the attack. */
  minute(): Minute {
    const { r, net } = this, H = net.hosts, n = H.length, f = SIGNALS.length
    const x = H.map(() => new Float32Array(f)), admin: Minute['admin'] = [], flows: Flow[] = []
    const add = (i: number, k: keyof typeof S, v: number) => { x[i][S[k]] += v }
    const adm = (i: number, j: number, c: number, kind: Flow['kind'] = 'admin') => { if (this.iso[i] || this.iso[j]) return; add(i, 'adminout', c); add(j, 'adminin', c); admin.push([i, j, c]); flows.push({ s: i, t: j, kind, n: c }) }
    const data = (from: number, to: number, mb: number, kind: Flow['kind'] = 'data') => { if (this.iso[from] || this.iso[to]) return; add(from, 'dataout', mb); add(to, 'datain', mb); flows.push({ s: from, t: to, kind, n: mb }) }
    for (const h of H) {
      const i = h.id; if (this.iso[i]) continue
      const w = .4 + Math.sqrt(h.people + 4) / 6
      if (facing(h)) { add(i, 'knocks', r.pois(2)); add(i, 'halfopen', r.pois(1.2)) }
      add(i, 'badlogins', r.pois(.25 * w)); add(i, 'tickets', r.pois(.8 * w)); add(i, 'refused', r.pois(.3)); add(i, 'rewrites', r.pois(h.type === 'files' ? 4 : .6))
      add(i, 'internet', Math.exp(r.norm() * .7) * (h.type === 'desk' ? 3 : facing(h) ? 6 : .5)); add(i, 'newplace', r.pois(h.type === 'desk' ? .35 : .05)); add(i, 'rhythm', r() * .35)
      if (!this.cut[i] && (facing(h) || h.type === 'desk') && r() < .5) flows.push({ s: facing(h) ? -1 : i, t: facing(h) ? i : -1, kind: 'normal', n: 1 })
      const out = H.filter(b => net.reach[i][b.id] && !this.iso[b.id])
      const k = Math.min(out.length, r.pois(1.4)); add(i, 'peers', k); add(i, 'ports', k ? 1 + r.pois(.4) : 0)
      for (let q = 0; q < k; q++) { const b = r.pick(out); data(i, b.id, Math.exp(r.norm() * .8), 'normal') }
      if (r() < .02) { const b = out.length && r.pick(out); if (b) adm(i, b.id, 1) }
    }
    this.oddities(x, add, adm, data)
    const e = this.now
    if (e) {
      const q = this.style.loud * Math.exp(r.norm() * .35), T = e.t, F = e.from
      if (e.a === 'scan') { add(T, 'knocks', 9 * q + r.pois(3)); add(T, 'halfopen', 7 * q); flows.push({ s: -1, t: T, kind: 'bad', n: 6 }) }
      if (e.a === 'breakin') { if (facing(H[T])) { add(T, 'badlogins', r.pois(5 * q)); add(T, 'knocks', 3 * q) } else add(T, 'newplace', 1 + r.pois(q)); add(T, 'internet', 4 * q); flows.push({ s: -1, t: T, kind: 'bad', n: 3 }) }
      if (e.a === 'password') { add(T, 'badlogins', r.pois(4 * q)); add(F, 'tickets', 6 * q + r.pois(2)); if (F !== T) { add(T, 'tickets', 5 * q); flows.push({ s: F, t: T, kind: 'bad', n: 3 }) } }
      if (e.a === 'look') { const o = H.filter(b => net.reach[T][b.id]); const k = Math.min(o.length, Math.round(3 + 4 * q)); add(T, 'peers', k); add(T, 'ports', 4 * q + r.pois(3)); add(T, 'refused', r.pois(4 * q)); for (let c = 0; c < k; c++) flows.push({ s: T, t: r.pick(o).id, kind: 'bad', n: 1 }) }
      if (e.a === 'move' && F !== T) { adm(F, T, 1 + r.pois(2 * q), 'bad'); if (!e.ok) add(T, 'badlogins', r.pois(3 * q)) }
      if (e.a === 'callhome' && !this.cut[T]) { add(T, 'newplace', 1); add(T, 'rhythm', .55 + .3 * r()); flows.push({ s: T, t: -1, kind: 'bad', n: 1 }) }
      if (e.a === 'collect') { const to = F === T ? T : F; add(T, 'dataout', 30 * q); add(to, 'datain', 30 * q); add(T, 'peers', 1); if (to !== T) flows.push({ s: T, t: to, kind: 'bad', n: 30 }) }
      if (e.a === 'steal' && !this.cut[T]) { add(T, 'internet', 45 * q); add(T, 'newplace', r.pois(.8)); flows.push({ s: T, t: -1, kind: 'bad', n: 45 }) }
      if (e.a === 'damage') add(T, 'rewrites', 40 * q)
    }
    H.forEach(h => { const i = h.id; if (this.beacon[i] && this.live(i) && !this.cut[i] && r() < .8) { add(i, 'rhythm', .45 + .3 * r()); if (r() < .3) add(i, 'newplace', 1); flows.push({ s: i, t: -1, kind: 'bad', n: 1 }) } })
    H.forEach(h => { if (this.iso[h.id]) x[h.id].fill(0); if (this.cut[h.id]) for (const k of ['internet', 'newplace', 'rhythm'] as const) x[h.id][S[k]] = 0 })
    if (e && this.t >= e.end) this.finish(e)
    this.t++
    return { x, admin, flows }
  }
  /** Innocent events that look like attacks. Without them a detector would look better than it is. */
  private oddities(x: Float32Array[], add: any, adm: any, data: any) {
    const { r, net } = this, H = net.hosts, by = (...t: string[]) => H.filter(h => t.includes(h.type) && !this.iso[h.id])
    if (r() < .16 * this.busy) {
      const kind = r.pick(['patching', 'backup', 'healthcheck', 'forgot', 'upload', 'updates', 'internetnoise'])
      const who = r.pick(kind === 'patching' || kind === 'healthcheck' ? by('admin', 'app') : kind === 'backup' ? by('backup', 'files') : kind === 'forgot' ? by('desk', 'app', 'gateway') : kind === 'internetnoise' ? by('web', 'gateway') : by('desk', 'app'))
      if (who) this.odd.push({ kind, who: who.id, until: this.t + r.int(1, 5), to: H.filter(h => net.reach[who.id][h.id]).map(h => h.id) })
    }
    this.odd = this.odd.filter(o => o.until >= this.t)
    for (const o of this.odd) {
      if (o.kind === 'patching') for (let k = 0; k < 2; k++) o.to.length && adm(o.who, r.pick(o.to), 1 + r.pois(1))
      if (o.kind === 'backup') { const s = o.to.length && r.pick(o.to); if (s) data(s, o.who, 25 * Math.exp(r.norm() * .4)) }
      if (o.kind === 'healthcheck') { add(o.who, 'peers', 4 + r.pois(2)); add(o.who, 'ports', 2 + r.pois(2)); add(o.who, 'refused', r.pois(1)) }
      if (o.kind === 'forgot') add(o.who, 'badlogins', 2 + r.pois(3))
      if (o.kind === 'upload') { add(o.who, 'internet', 35 * Math.exp(r.norm() * .4)); add(o.who, 'newplace', r.pois(.4)) }
      if (o.kind === 'updates') add(o.who, 'rhythm', .5 + .3 * r())
      if (o.kind === 'internetnoise') { add(o.who, 'knocks', 7 + r.pois(5)); add(o.who, 'halfopen', 4 + r.pois(3)) }
    }
  }
}

/** Chooses moves in the order real incidents followed, heading for something valuable. */
export class Attacker {
  /** How many times it will find a new way in after being thrown out. Training attackers never give up. */
  patience = 99; gone = false
  goal: number; k = 0; wait: number; w: World; book: Move[]; next: Record<string, Record<string, number>>; loose: number
  constructor(w: World, book: Move[], next: Record<string, Record<string, number>>, loose: number, wait: number) {
    this.w = w; this.book = book; this.next = next; this.loose = loose; this.wait = wait
    const crown = w.net.hosts.filter(h => h.type === 'data'); this.goal = w.r.pick(crown).id
  }
  dist(from: number) {
    const { reach } = this.w.net, d = Array(reach.length).fill(9); d[from] = 0; let q = [from]
    while (q.length) { const nx: number[] = []; for (const u of q) reach.forEach((row, v) => { if (row[u] && !this.w.iso[v] && d[v] === 9) { d[v] = d[u] + 1; nx.push(v) } }); q = nx }
    return d
  }
  aim(a: Move, T: number[]) {
    const { w } = this, H = w.net.hosts, d = this.dist(this.goal)
    const score = (i: number) => a === 'move' ? -1.1 * d[i] + .6 * H[i].weak + .5 * H[i].value : a === 'breakin' || a === 'scan' ? 1.2 * H[i].weak - .3 * d[i] + (w.log.some(e => e.a === 'scan' && e.t === i) ? 1.5 : 0) : (i === this.goal ? 1.6 : 0) + H[i].value - .3 * d[i] + (w.log.length && w.log[w.log.length - 1].t === i ? .8 : 0)
    return T[w.r.weighted(T.map(i => Math.exp(w.style.focus * score(i))))]
  }
  choose(): [Move, number] | null {
    const { w } = this, foothold = w.net.hosts.some(h => w.live(h.id))
    const can = (a: Move) => (a === 'scan' && foothold ? [] : w.targets(a))
    let a: Move | null = null
    if (w.r() > this.loose) while (this.k < this.book.length) { const b = this.book[this.k++]; if (can(b).length && !(b === 'breakin' && foothold)) { a = b; break } }
    if (!a) {
      const last = w.log.length ? w.log[w.log.length - 1].a : 'start'
      const W = MOVES.map(m => { if (!can(m).length || (m === 'breakin' && foothold)) return 0; const base = (this.next[last]?.[m] ?? 0) + .03; const push = m === 'steal' && w.holds[this.goal] ? 5 : m === 'collect' && can(m).includes(this.goal) ? 4 : m === 'move' ? 1.4 : m === 'look' ? .6 : 1; return base * push })
      if (!W.some(v => v > 0)) return null
      a = MOVES[w.r.weighted(W)]
    }
    return [a, this.aim(a, can(a))]
  }
  tick() {
    if (this.w.now || this.w.lost || this.gone) return
    if (!this.w.net.hosts.some(h => this.w.live(h.id)) && this.w.log.filter(e => e.ok && e.a === 'breakin').length > this.patience) { this.gone = true; return }
    if (this.wait-- > 0) return
    const c = this.choose(); this.wait = this.w.r.pois(this.w.style.quiet)
    if (c) this.w.begin(c[0], c[1]); else this.wait = 4
  }
}
export function randomStyle(r: Rng): Style { return r.pick([{ pace: 1.6, quiet: .5, focus: 2.2, loud: 1.4 }, { pace: 2.4, quiet: 1.2, focus: 2.8, loud: 1 }, { pace: 3.2, quiet: 2.2, focus: 3.4, loud: .6 }]) }
