// Does following Countermove actually save the data? Same attacks, four defenders.
import fs from 'node:fs'; import { aurelia, randomNet, rng, TYPES } from './net.ts'; import { World, Attacker, randomStyle } from './attack.ts'; import { Brain, CARE } from './brain.ts'; import { Guard } from './guard.ts'
const P = JSON.parse(fs.readFileSync('data/playbooks.json', 'utf8')).filter((p: any) => p.split === 'test').flatMap((p: any) => p.seqs), next = JSON.parse(fs.readFileSync('data/next.json', 'utf8')), typical = JSON.parse(fs.readFileSync('data/typical.json', 'utf8'))
const b = new Brain(JSON.parse(fs.readFileSync('data/brain.json', 'utf8'))), [, , from, to, only, doubt] = process.argv, R: any[] = []
if (doubt) CARE.doubt = +doubt
for (let c = +from; c < +to; c++) for (const who of ['nobody', 'simple alarm', 'countermove', 'countermove, 3 min late']) {
  if (only && only !== 'all' && only !== who) continue
  const r = rng(77000 + c * 101), net = c % 2 ? aurelia() : randomNet(r), w = new World(net, r, randomStyle(r), 1), bad = c % 5 !== 0, at = new Attacker(w, r.pick(P), next, 0, r.int(3, 12)), g = new Guard(b, net, typical); at.patience = 2; let work = 0, blocks = 0, wrong = 0; const due: [number, any][] = []; let calls = 0, rest = 0
  for (let t = 0; t < 60 && !w.lost; t++) {
    if (bad) at.tick(); const m = w.minute(); net.hosts.forEach(h => { if (w.iso[h.id]) work += h.people })
    const act = (k: string, i: number) => { if (k === 'isolate' ? w.iso[i] : w.cut[i]) return; blocks++; if (!w.owned[i]) wrong++; k === 'isolate' ? w.isolate(i) : w.cutOutside(i) }
    if (who === 'simple alarm') { let top = 0, i = -1; m.x.forEach((v, q) => { if (w.iso[q]) return; let s = 0; v.forEach((y, k) => { const T = typical[TYPES.indexOf(net.hosts[q].type)][k]; s += Math.max(0, (Math.log1p(y) - T.m) / (T.s + .05) - 2) }); if (s > top) { top = s; i = q } }); if (top > 9) act('isolate', i) }
    if (who.startsWith('countermove')) { g.see(m, w.iso.slice(), w.cut.slice()); if (g.alarm && t >= rest && !due.length) { calls++; const p = Guard.worth(g.plan(w.iso, w.cut, t + 1, 24)); if (p) due.push([t + (who === 'countermove' ? 0 : 3), p]) } if (due.length && due[0][0] <= t) { const p = due.shift()![1]; p.ts.forEach((i: number) => act(p.kind, i)); rest = t + 2 } }
  }
  R.push({ c, who, bad, lost: !!w.lost, began: w.started, work, blocks, wrong })
}
fs.writeFileSync(doubt ? `/tmp/dev_${doubt}_${from}.json` : `data/duel_${from}.json`, JSON.stringify(R))
