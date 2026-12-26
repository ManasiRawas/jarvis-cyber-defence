// What an ordinary minute looks like for each kind of computer. Countermove uses it to explain what is odd.
import fs from 'node:fs'; import { randomNet, rng, TYPES } from './net.ts'; import { World, SIGNALS } from './attack.ts'
const A = TYPES.map(() => SIGNALS.map(() => [] as number[]))
for (let c = 0; c < 400; c++) { const r = rng(4242 + c * 31), n = randomNet(r), w = new World(n, r); for (let t = 0; t < 30; t++) w.minute().x.forEach((v, i) => v.forEach((q, k) => A[TYPES.indexOf(n.hosts[i].type)][k].push(q))) }
fs.writeFileSync('data/typical.json', JSON.stringify(A.map(t => t.map(v => { v.sort((a, b) => a - b); const L = v.map(Math.log1p), m = L.reduce((a, b) => a + b) / L.length; return { mid: +v[v.length >> 1].toFixed(2), high: +v[Math.floor(v.length * .98)].toFixed(2), m: +m.toFixed(3), s: +Math.sqrt(L.reduce((a, b) => a + (b - m) ** 2, 0) / L.length).toFixed(3) } }))))
