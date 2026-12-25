import fs from 'node:fs'; import { Brain } from '../sim/brain.ts'; import { TYPES } from '../sim/net.ts'
const i = +process.argv[2], T = 48, N = 28, F = 15, m = JSON.parse(fs.readFileSync('data/val.meta.ndjson', 'utf8').split('\n')[i])
const fd = fs.openSync('data/val.x.bin', 'r'), buf = Buffer.alloc(T * N * F * 2); fs.readSync(fd, buf, 0, buf.length, i * buf.length); const X = new Int16Array(buf.buffer, buf.byteOffset, T * N * F)
const reach = Array.from({ length: m.n }, (_, a) => Array.from({ length: m.n }, (_, b) => m.reach.includes(a * N + b)))
const net = { hosts: m.h.map((h: any, id: number) => ({ id, type: TYPES[h[0]], value: h[2], weak: h[3], people: 0, name: '', x: 0, z: 0 })), reach }
const iso = Array(m.n).fill(false), cut = Array(m.n).fill(false), b = new Brain(JSON.parse(fs.readFileSync('data/brain.json', 'utf8'))); let st = b.start(m.n), facts = Brain.facts(net, iso, cut)
for (let t = 0; t < T; t++) { for (const [q, k, c] of m.flags) if (q === t) (c ? cut : iso)[k] = true; facts = Brain.facts(net, iso, cut)
  st = b.watch(st, { x: net.hosts.map((_: any, k: number) => Float32Array.from({ length: F }, (_, f) => Math.expm1(X[(t * N + k) * F + f] / 1000))), admin: m.admin.filter((e: any) => e[0] === t).map((e: any) => e.slice(1)), flows: [] }, facts, reach) }
console.log(JSON.stringify({ owned: b.belief(st).owned, moves: b.moves(st), places: b.places(st, 4, facts), dream: b.moves(b.imagine(st, 4, 2, reach)), ok: b.success(st, 4, 2) }))
