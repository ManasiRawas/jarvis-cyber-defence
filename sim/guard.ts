// JARVIS on duty: watches each minute, decides when to warn, and can say why.
import { type Net, rng, TYPES } from './net.ts'
import { type Minute, SIGNALS, MOVES } from './attack.ts'
import { Brain, type State, type Belief, type Guess, type Plan, best, cost, plans } from './brain.ts'
export type Typical = { mid: number; high: number; m: number; s: number }[][]
export interface Reason { t: number; k: number; value: number; usual: number; weight: number }
export class Guard {
  st: State; bel: Belief; guess: Guess[] = []; hot = 0; past: { st: State; m: Minute; facts: Float32Array[] }[] = []; facts: Float32Array[]
  /** The minutes around the moment each computer first looked taken over, so JARVIS can still explain itself later. */
  moment = new Map<number, Guard['past']>()
  b: Brain; net: Net; typical: Typical
  constructor(b: Brain, net: Net, typical: Typical) { this.b = b; this.net = net; this.typical = typical; this.st = b.start(net.hosts.length); this.bel = { ...b.belief(this.st), on: 0 }; this.facts = [] /* it has seen nothing yet, so it suspects nothing */ }
  see(m: Minute, iso: boolean[], cut: boolean[]) {
    this.facts = Brain.facts(this.net, iso, cut); this.past.push({ st: this.st, m, facts: this.facts }); if (this.past.length > 6) this.past.shift()
    this.st = this.b.watch(this.st, m, this.facts, this.net.reach); this.bel = this.b.belief(this.st); this.guess = this.b.next(this.st, this.facts, 3)
    this.bel.owned.forEach((p, i) => { if (p > .5 && !this.moment.has(i)) this.moment.set(i, this.past.slice()); if (p < .15) this.moment.delete(i) })
    this.hot = this.bel.on > .8 ? this.hot + 1 : 0
  }
  get alarm() { return this.hot >= 2 }
  static worth(ps: Plan[]) { const none = ps[0], b = best(ps); return b.kind !== 'none' && none.lose > .15 && cost(none) - cost(b) > .05 && none.lose - b.lose > .1 ? b : null }
  plan(iso: boolean[], cut: boolean[], seed: number, count = 60) { return plans(this.b, this.st, this.net, iso, cut, this.bel, () => rng(seed), this.guess, count) }
  /** Take one clue away at a time, replay the last minutes, and see how much the suspicion drops. */
  why(t: number): Reason[] { const now = this.moment.get(t) ?? this.past; return now.length ? this.explain(t, now) : [] }
  private explain(t: number, past: Guard['past']): Reason[] {
    const replay = (i: number, k: number) => { let s = past[0].st; for (const p of past) { const x = p.m.x.map(v => v.slice()); if (i >= 0) x[i][k] = Math.expm1(this.typical[TYPES.indexOf(this.net.hosts[i].type)][k].m); s = this.b.watch(s, { ...p.m, x }, p.facts, this.net.reach) } return this.b.belief(s).owned[t] }
    const full = replay(-1, 0), out: Reason[] = []
    const from = this.net.hosts.map(h => h.id).filter(i => i === t || (this.net.reach[i][t] && this.bel.owned[i] > .3)).slice(0, 4)
    for (const i of from) SIGNALS.forEach((_, k) => { const T = this.typical[TYPES.indexOf(this.net.hosts[i].type)][k], v = Math.max(...past.map(p => p.m.x[i][k])); if ((Math.log1p(v) - T.m) / (T.s + .05) < 1.5) return; out.push({ t: i, k, value: v, usual: T.mid, weight: full - replay(i, k) }) })
    return out.filter(r => r.weight > .01).sort((a, b) => b.weight - a.weight).slice(0, 3)
  }
}
export { MOVES }
