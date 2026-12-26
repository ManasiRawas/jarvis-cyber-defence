// Countermove on duty: follows a folder of live Zeek logs and warns when an attack is forming. It never blocks anything itself.
//   node sim/watch.ts /opt/zeek/logs/current --webhook https://hooks.slack.com/...
import fs from 'node:fs'; import path from 'node:path'; import { TextReader, empty, build } from './logs.ts'; import { Brain } from './brain.ts'; import { Guard } from './guard.ts'
const args = process.argv.slice(2), dir = args[0], hook = args.includes('--webhook') ? args[args.indexOf('--webhook') + 1] : '', once = args.includes('--once'), J = (p: string) => JSON.parse(fs.readFileSync(new URL('../data/' + p, import.meta.url), 'utf8'))
if (!dir) { console.log('Usage: node sim/watch.ts FOLDER_OF_ZEEK_LOGS [--webhook URL] [--once]'); process.exit(1) }
const brain = new Brain(J('brain.json')), typical = J('typical.json'), rec = empty(), read = new Map<string, { at: number; r: TextReader }>(), VERB: Record<string, string> = { scan: 'scan', breakin: 'break in at', password: 'steal passwords at', look: 'look around from', move: 'spread to', callhome: 'call home from', collect: 'gather data at', steal: 'send data out from', damage: 'lock the files at' }; let told = ''
function more() {
  for (const n of fs.readdirSync(dir).filter(f => /(conn|dns|kerberos|ntlm|ssh|dce_rpc|smb_files|smb_mapping)[^/]*\.log$/.test(f))) {
    const f = path.join(dir, n), size = fs.statSync(f).size; let s = read.get(f); if (!s || size < s.at) read.set(f, (s = { at: 0, r: new TextReader(n, rec) })); if (size === s.at) continue        // smaller than before: Zeek started a new file
    const fd = fs.openSync(f, 'r'), b = Buffer.alloc(8 << 20); let k; while ((k = fs.readSync(fd, b, 0, b.length, s.at)) > 0) { s.r.push(b.toString('utf8', 0, k)); s.at += k } fs.closeSync(fd)
  }
  const last = rec.conns.reduce((m, c) => Math.max(m, c.t), 0), from = last - 7200; rec.conns = rec.conns.filter(c => c.t > from); rec.extra = rec.extra.filter(e => e.t > from)          // two hours is enough memory
}
async function look() {
  more(); if (!rec.conns.length) return console.log('Waiting for traffic.'); const c = build(rec), g = new Guard(brain, c.net, typical), off = c.net.hosts.map(() => false); for (const m of c.minutes) g.see(m, off, off.slice())
  const held = c.net.hosts.filter(h => g.bel.owned[h.id] > .5), who = (i: number) => `${c.net.hosts[i].name} (${c.ips[i]})`, time = new Date((c.t0 + c.minutes.length * 60) * 1000).toISOString().slice(0, 16).replace('T', ' ')
  if (!g.alarm) return console.log(`${time}  quiet  ${c.net.hosts.length} computers, ${Math.round(g.bel.on * 100)}% suspicion`)
  const text = `Countermove: likely attack, ${Math.round(g.bel.on * 100)}% sure. Taken over: ${held.map(h => who(h.id)).join(', ') || 'not clear yet'}. Most likely next: ${g.guess.map(q => `${VERB[q.a]} ${who(q.t)} ${Math.round(q.p * 100)}%`).join('; ')}.`; console.log(`${time}  ALARM  ${text}`)
  const key = held.map(h => h.id).join(); if (hook && key !== told) await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).catch(e => console.log('The webhook did not answer:', e.message)); told = key
}
await look(); if (!once) setInterval(look, 60_000)
