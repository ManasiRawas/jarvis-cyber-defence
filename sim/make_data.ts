// Runs thousands of companies and writes what a defender would see, plus the answers.
import fs from 'node:fs'
import { TYPES, randomNet, rng, facing, aurelia } from './net.ts'
import { MOVES, SIGNALS, World, Attacker, variedStyle, type Move } from './attack.ts'
const [, , out, count, seed0, books = 'train', where = 'random', pAttack = '0.8', meddle = '0.4'] = process.argv
const P = JSON.parse(fs.readFileSync(new URL('../data/playbooks.json', import.meta.url), 'utf8'))
export const T = 48, N = 28, F = SIGNALS.length
const seqs: Move[][] = P.filter((p: any) => p.split === books).flatMap((p: any) => p.seqs)
const next: Record<string, Record<string, number>> = {}
for (const p of P.filter((p: any) => p.split === 'train')) for (const s of p.seqs) ['start', ...s].forEach((a: string, i: number) => { const b = s[i]; if (b) (next[a] ??= {})[b] = (next[a][b] ?? 0) + 1 / p.seqs.length })
for (const a in next) { const z = Object.values(next[a]).reduce((x, y) => x + y); for (const b in next[a]) next[a][b] /= z }
fs.writeFileSync(new URL('../data/next.json', import.meta.url), JSON.stringify(next))
const x = fs.openSync(out + '.x.bin', 'w'), meta = fs.openSync(out + '.meta.ndjson', 'w')
for (let c = 0; c < +count; c++) {
  const r = rng(+seed0 + c * 7919), net = where === 'random' ? randomNet(r) : aurelia(), n = net.hosts.length
  const w = new World(net, r, variedStyle(r), .6 + r() * .9, Math.exp(-2.6 * r() + .2)), bad = r() < +pAttack
  const at = new Attacker(w, r.pick(seqs), next, books === 'test' ? 0 : .25, r.int(0, 14)), buf = new Int16Array(T * N * F), admin: number[][] = [], comp: number[][] = [], flags: number[][] = []
  const helps = bad && r() < +meddle
  for (let t = 0; t < T; t++) {
    if (bad) at.tick()
    if (helps && r() < .06) { const i = w.net.hosts.some(h => w.live(h.id)) && r() < .6 ? r.pick(net.hosts.filter(h => w.live(h.id))).id : r.int(0, n - 1); if (r() < .6) { w.isolate(i); flags.push([t, i, 0]) } else { w.cutOutside(i); flags.push([t, i, 1]) } }
    const m = w.minute()
    m.x.forEach((v, i) => v.forEach((q, k) => { buf[(t * N + i) * F + k] = Math.min(32000, Math.round(1000 * Math.log1p(q))) }))
    m.admin.forEach(([a, b, k]) => admin.push([t, a, b, k])); comp.push(net.hosts.filter(h => w.owned[h.id] && !w.iso[h.id]).map(h => h.id))
  }
  const ev = [...w.log, ...(w.now ? [w.now] : [])].map(e => [e.start, e.end, MOVES.indexOf(e.a), e.t, e.from, +e.ok])
  fs.writeSync(x, new Uint8Array(buf.buffer))
  fs.writeSync(meta, JSON.stringify({ n, h: net.hosts.map(h => [TYPES.indexOf(h.type), +facing(h), h.value, +h.weak.toFixed(3)]), reach: net.reach.flatMap((q, i) => q.flatMap((v, j) => (v ? [i * N + j] : []))), ev, admin, comp, flags, lost: w.lostAt, kind: w.lost }) + '\n')
}
