import { S as SIG, type Move, type Minute } from '../../sim/attack.ts'
import { Brain, plans as planHere, type Guess, type Plan } from '../../sim/brain.ts'
import { Guard, LINE, type Reason } from '../../sim/guard.ts'
import { rng, type Net } from '../../sim/net.ts'
import { City } from './city.ts'; import { DO, SIGNAL, KIND, pct } from './words.ts'
import { say, hush, voice, canListen, listen, parse, type Ask } from './talk.ts'; import * as hands from './hands.ts'
import { recording, simulated, yours, readFiles, type Source, type Step, type RecId } from './source.ts'
import weights from '../../data/brain.json'; import typical from '../../data/typical.json'; import exam from '../../data/exam.json'; import duel from '../../data/duel.json'; import real from '../../data/real.json'
const $ = <T extends HTMLElement = HTMLElement>(i: string) => document.getElementById(i) as T, esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const brain = new Brain(weights as any), city = new City($('city'), $('labels'))
let worker: Worker | null = null; try { worker = new Worker(new URL('./planner.ts', import.meta.url), { type: 'module' }) } catch { /* plans run on the main thread instead */ }
/** What was predicted just before each step, sealed so it cannot be changed afterwards. */
interface Call { step: Step; rank: number; lead: number; g: Guess[] }
type Block = { kind: 'isolate' | 'cut'; t: number; min: number }
let src: Source, net: Net, G: Guard, run = false, speed = 1, busy = false, over = false, plans: Plan[] | null = null, card: Plan | null = null, warnedAt = -1, quietTill = 0, pid = 0, asking: ((p: Plan[]) => void) | null = null
let curve: number[] = [], sealed: Guess[][] = [], calls: Call[] = [], blocks: Block[] = [], reasons: { t: number; r: Reason[] } | null = null, answered = 0
const N = (i: number) => (i < 0 ? 'the internet' : net.hosts[i].name), The = (i: number) => (/^(Customer (website|database)|Mobile app gateway|Support (desk|tool)|(HR|Finance|Sales) team|HR system|Build server|Document store|Login server|IT admin room|Accounts database)$/.test(N(i)) ? 'the ' + (/^(HR|IT)/.test(N(i)) ? N(i) : N(i)[0].toLowerCase() + N(i).slice(1)) : N(i))
const low = (s: string) => s[0].toLowerCase() + s.slice(1), cap = (s: string) => s[0].toUpperCase() + s.slice(1), list = (ts: number[]) => ts.map(The).join(ts.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1')
const phrase = (g?: { a: Move; t: number }) => (g ? `${DO[g.a].verb} ${The(g.t)}` : 'wait'), past = (e: { a: Move; t: number }) => `${DO[e.a].past} ${The(e.t)}`
const clock = (m: number) => (src.t0 ? new Date((src.t0 + m * 60) * 1000).toISOString().slice(11, 16) : `minute ${m}`)
function tell(t: string, aloud = true) { $('said').textContent = t; if (aloud) say(t) }

// ── starting ────────────────────────────────────────────────
function begin(s: Source) {
  src = s; net = s.net; G = new Guard(brain, net, typical as any); plans = card = reasons = null; warnedAt = -1; quietTill = 0; over = busy = false; curve = []; sealed = []; calls = []; blocks = []; pid++; asking = null; answered = 0
  city.load(net); city.home(); run = true; $('bPlay').textContent = 'Pause'; if (s.attacker[0]) city.outside.textContent = `Outside: ${s.attacker[0]}`; paint()
}
async function open(id: string) {
  $<HTMLSelectElement>('src').value = id; if (id === 'yours') return logsDlg()
  if (id === 'bank') begin(simulated()); else begin(await recording(id as RecId)); if (!document.body.classList.contains('asleep')) greet()
}
const greet = () => tell(src.kind === 'recording' ? `This is real traffic from ${net.hosts.length} computers. Nobody has told me an attack is coming. I am watching.` : src.kind === 'yours' ? `I can see ${net.hosts.length} computers in your logs. I am going through them minute by minute.` : `${net.hosts.length} computers. I am watching.`)

// ── the clock ───────────────────────────────────────────────
let acc = 0, lastT = 0
function loop(t: number) { const d = Math.min(.25, (t - lastT) / 1000); lastT = t; if (run && !over && !busy && !document.body.classList.contains('asleep')) { acc += d * speed * (src.kind === 'yours' && src.length > 90 ? Math.max(1, src.length / 90) : .9) * (G.bel.on > .5 ? .7 : 1); let n = 0; while (acc >= 1 && n++ < 8 && !card && !over && !busy) { acc--; tick() } } requestAnimationFrame(loop) }
function tick() {
  const before = src.steps.length, m: Minute | null = src.tick(); if (!m) return finish()
  const was = G.guess, hot = curve.length ? curve[curve.length - 1] > .3 : false; G.see(m, src.iso.slice(), src.cut.slice()); curve.push(G.bel.on); sealed.push(G.guess); city.traffic(m.flows, false)
  for (const step of src.steps.slice(before)) { // compare with what was sealed before this minute arrived
    const g = hot ? was : [], rank = g.findIndex(q => q.a === step.a && q.t === step.t); let lead = 0; if (rank >= 0) for (let q = sealed.length - 2; q >= 0 && curve[q] > .3 && sealed[q].some(z => z.a === step.a && z.t === step.t); q--) lead++
    calls.push({ step, rank, lead, g }); if (rank >= 0 && !step.stopped && src.kind !== 'yours') tell(`As predicted: the attacker ${past(step)}. That was on my list ${lead} minute${lead === 1 ? '' : 's'} before it happened.`)
    if (step.stopped) tell(`Stopped. The attacker tried to ${low(phrase(step))}, and your block was in the way.`)
  }
  if (G.alarm && warnedAt < 0) { warnedAt = src.t - 1; const s = suspect(); if (s >= 0) city.focus(s); tell(`This looks like an attack. ${s >= 0 ? cap(The(s)) + ' is behaving strangely. ' : ''}I expect it to ${low(phrase(G.guess[0]))} next.`) }
  if (src.over) return finish(); if (G.alarm && src.t >= quietTill && !card) think(); paint()
}
const suspect = () => { let b = -1, p = .25; G.bel.owned.forEach((v, i) => { if (v > p && !src.iso[i]) { p = v; b = i } }); return b >= 0 ? b : G.guess[0]?.t ?? -1 }

// ── prepares the block ──────────────────────────────────────
function ask(iso: boolean[], cut: boolean[], done: (p: Plan[]) => void, count = 40) {
  asking = done; const id = ++pid, seed = src.t + 1, st = G.now, bel = G.bel, guess = G.guess, here = () => { if (id === pid && asking) { const f = asking; asking = null; f(planHere(brain, st, net, iso, cut, bel, () => rng(seed), guess, 24)) } }
  if (!worker) { setTimeout(here, 30); return } worker.postMessage({ id, st, net, iso, cut, bel, guess, seed, count }); setTimeout(() => { if (id === pid && asking) { worker?.terminate(); worker = null; here() } }, 12000)
}
if (worker) { worker.onmessage = e => { if (e.data.id === pid && asking) { const f = asking; asking = null; f(e.data.plans) } }; worker.onerror = () => { worker = null } }
function think() {
  if (busy) return; busy = true; const at = src
  ask(src.iso.slice(), src.cut.slice(), ps => { busy = false; if (at !== src || over) return; plans = ps; const b = Guard.worth(ps); if (!b) { quietTill = src.t + 1; paint(); return }
    card = b; run = false; $('bPlay').textContent = 'Resume'; city.focus(b.ts[0]); tell(`I expect the attacker to ${low(phrase(G.guess[0]))}. I can ${b.kind === 'isolate' ? 'block ' + list(b.ts) : 'cut ' + list(b.ts) + ' off from the internet'}, which lowers the danger from ${pct(ps[0].lose)} to ${pct(b.lose)}. Shall I?`); paint() })
}
function act(p: { kind: string; ts: number[] }) { for (const t of p.ts) { (p.kind === 'isolate' ? src.iso : src.cut)[t] = true; blocks.push({ kind: p.kind as Block['kind'], t, min: src.t }) } card = null; answered++; quietTill = src.t + 2; run = true; $('bPlay').textContent = 'Pause'; paint() }
function yes() { if (!card) return tell('There is nothing waiting for your approval.'); const c = card; act(c); tell(`Done. ${cap(list(c.ts))} ${c.ts.length > 1 ? 'are' : 'is'} ${c.kind === 'isolate' ? 'blocked' : 'cut off from the internet'}. I am still watching.`) }
function no() { if (!card) return tell('Understood.'); card = null; answered++; quietTill = src.t + 6; run = true; $('bPlay').textContent = 'Pause'; tell('Understood. I will keep watching, and ask again if it gets worse.'); paint() }
function back(t = -1) { const k = t >= 0 ? blocks.findIndex(b => b.t === t) : blocks.length - 1; if (k < 0) return tell('That one is not blocked.'); const b = blocks.splice(k, 1)[0]; (b.kind === 'isolate' ? src.iso : src.cut)[b.t] = false; quietTill = src.t + 2; tell(`${cap(The(b.t))} is connected again.`); paint() }
const num = (v: number) => (v >= 10 ? Math.round(v) : +v.toFixed(1))
const clue = (r: Reason) => (SIGNAL[r.k][1] === 'beat' ? `${The(r.t)} has kept a steady line open${G.line[r.t] >= LINE ? ` for ${G.line[r.t]} minutes` : ''} to an outside address that nobody looked up by name` : r.k === SIG.adminin || r.k === SIG.adminout ? `${The(r.t)} ${r.k === SIG.adminin ? 'was controlled remotely by another computer' : 'took remote control of another computer'}` : `${The(r.t)} had ${num(r.value)} ${SIGNAL[r.k][0]} in one minute${r.usual < .5 ? ', and normally there are almost none' : `, when about ${num(r.usual)} is normal`}`)
function why(t = -1) { const s = t >= 0 ? t : card?.ts[0] ?? suspect(); if (s < 0 || G.bel.on < .1) return tell('Nothing looks wrong right now, so there is nothing to explain.'); const r = G.why(s); reasons = { t: s, r }; city.focus(s); tell(`I am ${pct(G.bel.owned[s])} sure the attacker controls ${The(s)}. ${r.length ? `The strongest sign: ${clue(r[0])}.${r[1] ? ` Also, ${clue(r[1])}.` : ''}` : 'It is the whole pattern, not one single sign.'}`) }

// ── the end, and what to do about it ────────────────────────
const addr = (i: number) => src.ips[i] ?? The(i)
function rules(b: Block[]) { const L: string[] = []; for (const { t, kind } of b) { const ip = src.ips[t]; if (!ip) { L.push(`# ${N(t)}: this is a simulated computer, so there is no address to block`); continue } if (kind === 'isolate') L.push(`# Isolate ${N(t)} (Linux firewall or router)`, `iptables -I FORWARD -s ${ip} -j DROP`, `iptables -I FORWARD -d ${ip} -j DROP`, `# The same on every other Windows computer`, `New-NetFirewallRule -DisplayName "Countermove ${ip}" -Direction Inbound -RemoteAddress ${ip} -Action Block`); else L.push(`# Stop ${N(t)} from reaching the internet`, `iptables -I FORWARD -s ${ip} -o WAN_INTERFACE -j DROP`) } return L.join('\n') }
const hits = () => calls.filter(c => c.g.length && c.rank >= 0)
function finish() {
  over = true; run = false; card = null; busy = false; city.home(); const rest = src.ahead(), saved = src.over === 'saved'
  if (src.kind === 'recording') tell(saved ? `The attacker has lost every computer it held. ${rest.length ? `In the real recording it went on to ${low(phrase(rest[0]))}. With your block, that cannot happen.` : ''}` : blocks.length ? 'That is the end of the recording. The attacker still holds a computer.' : 'That is the end of the recording. Nothing was blocked, so the attacker got through.')
  else if (src.kind === 'yours') tell(warnedAt >= 0 ? `Finished. I found something that looks like an attack, starting around ${clock(warnedAt)}.` : `Finished. I went through ${src.t} minutes and found nothing that looks like an attack.`)
  else tell(saved ? (blocks.length ? 'The attacker gave up. The precious data was never touched.' : 'The attack fizzled out.') : 'The attacker reached the data.')
  paint()
}
function report() {
  const saved = src.over === 'saved', rest = src.ahead(), h = hits(), known = calls.filter(c => c.g.length), theft = rest.find(e => e.a === 'steal' || e.a === 'damage'), li = (m: number, t: string) => `<li><b>${clock(m)}</b> ${t}</li>`
  const top = src.kind === 'yours' ? (warnedAt >= 0 ? 'Something here looks like an attack' : 'Nothing suspicious found') : saved ? 'The attack is stopped' : src.kind === 'recording' ? 'The attacker got through' : 'The attacker reached the data'
  return `<h2>${top}</h2>${src.kind !== 'yours' && known.length ? `<p>${known.length === 1 ? `Its next move was ${h.length ? '' : 'not '}on the prediction list beforehand.` : `${h.length} of its ${known.length} moves after the warning ${h.length === 1 ? 'was' : 'were'} on the prediction list beforehand.`}</p>` : ''}${saved && theft && blocks.length ? `<p><b>${theft.min - src.t + 1} minutes before the data was ${theft.a === 'steal' ? 'stolen' : 'locked'}</b> in the real recording.</p>` : ''}
  ${blocks.length ? `<ul>${blocks.map(b => li(b.min, `You ${b.kind === 'isolate' ? 'blocked' : 'cut the internet for'} ${esc(The(b.t))}`)).join('')}</ul>` : ''}${saved && rest.length ? `<p><b>What would have come next</b></p><ul>${rest.map(e => li(e.min, `${DO[e.a].name}: ${esc(low(phrase(e)))}`)).join('')}</ul>` : ''}
  ${src.kind === 'yours' && warnedAt >= 0 ? `<ul>${net.hosts.filter(q => G.bel.owned[q.id] > .5).map(q => `<li><b>${esc(q.name)}</b> ${esc(addr(q.id))}, ${pct(G.bel.owned[q.id])} sure it is taken over</li>`).join('')}${li(warnedAt, 'first warning')}</ul>` : ''}
  <div class="btns">${warnedAt >= 0 ? '<button id="save">Download the report</button>' : ''}${blocks.length && src.ips.length ? '<button class="alt" id="fw">Show the firewall rules</button>' : ''}<button class="alt" id="again">${src.kind === 'simulated' ? 'New attack' : 'Watch again'}</button>${src.kind === 'recording' ? `<button class="alt" id="other">Next recording</button>` : ''}</div>`
}
function save() {
  const rows = calls.map(c => `<tr><td>${clock(c.step.min)}</td><td>${esc(cap(past(c.step)))}</td><td>${DO[c.step.a].name} (${DO[c.step.a].id})</td><td>${c.step.stopped ? 'Stopped by the block' : c.rank >= 0 ? `Predicted, number ${c.rank + 1} on the list, ${c.lead} min before` : c.g.length ? 'Not predicted' : 'Before the warning'}</td></tr>`).join('')
  const h = `<!doctype html><meta charset=utf-8><title>Countermove incident report</title><style>body{font:16px/1.5 system-ui;max-width:860px;margin:40px auto;padding:0 20px;color:#1b2427}table{border-collapse:collapse;width:100%}td,th{border-top:1px solid #ccc;padding:7px 10px 7px 0;text-align:left;vertical-align:top}pre{background:#f1efe8;padding:14px;white-space:pre-wrap}</style><h1>Incident report</h1><p>${esc(src.title)}. ${esc(src.note)}</p><p><b>First warning:</b> ${clock(warnedAt)}${src.t0 ? ' UTC, ' + new Date(src.t0 * 1000).toISOString().slice(0, 10) : ''}</p><h2>Computers believed to be under the attacker's control</h2><table><tr><th>Computer<th>Address<th>Certainty</tr>${net.hosts.filter(q => G.bel.owned[q.id] > .3).map(q => `<tr><td>${esc(q.name)}<td>${esc(src.ips[q.id] ?? '')}<td>${pct(G.bel.owned[q.id])}</tr>`).join('')}</table><h2>What happened</h2><table><tr><th>Time<th>Step<th>MITRE ATT&amp;CK<th>Prediction</tr>${rows}</table>${blocks.length ? `<h2>Blocks a person approved</h2><pre>${esc(rules(blocks))}</pre>` : ''}<p>Predictions come from a model and can be wrong. Check the computers above before acting.</p>`
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([h], { type: 'text/html' })); a.download = 'countermove-incident-report.html'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// ── what you see ────────────────────────────────────────────
function paint() {
  const on = G.bel.on, warm = on > .3 && !over, hot = warnedAt >= 0, s = suspect(), nx = warm ? G.guess : []
  $('head').textContent = over ? (src.over === 'saved' ? 'Attack stopped' : src.kind === 'yours' ? (hot ? 'Attack found' : 'All quiet') : 'It got through') : hot ? 'An attack is under way' : warm ? 'Something is forming' : src.t < 3 ? 'Learning what is normal' : 'All quiet'
  $('sub').textContent = over || !src.t ? src.note : hot ? `${pct(on)} sure. ${plans ? `${pct(plans[0].lose)} chance it reaches what matters most within six moves.` : ''}` : warm ? `${pct(on)} sure. Watching ${s >= 0 ? The(s) : 'closely'}.` : src.note
  $('nexts').innerHTML = nx.length ? `<h3>Most likely next moves</h3>${nx.map(g => `<button class="g" data-go="${g.t}"><b>${esc(phrase(g))}</b><span>${pct(g.p)}</span><i><i style="width:${Math.min(100, g.p / nx[0].p * 100)}%;height:100%"></i></i><small>${DO[g.a].name}, MITRE ATT&amp;CK ${DO[g.a].id}</small></button>`).join('')}` : ''
  const C = $('card'); C.hidden = !(card || over); document.body.classList.toggle('busy', !!(card || over))
  if (over) { if (C.dataset.k !== 'end' + src.title + src.t) { C.innerHTML = report(); C.dataset.k = 'end' + src.title + src.t } } else if (card) { C.dataset.k = 'card'; C.innerHTML = `<h2>${card.kind === 'isolate' ? 'Block' : 'Cut the internet for'} ${esc(list(card.ts))}?</h2><div class="cmp"><span><b>${pct(plans![0].lose)}</b>danger now</span><span><b>${pct(card.lose)}</b>after the block</span></div><p>${card.people > 1 ? `About ${card.people} people stop working until you undo it.` : card.kind === 'isolate' ? 'That computer stays offline until you undo it.' : 'Work inside the company carries on.'} Tested on a copy first.</p><div class="btns"><button id="yes">Yes, do it</button><button class="alt" id="no">Not now</button><button class="alt" id="whyb">Why?</button></div>` } else C.dataset.k = ''
  const from = (g: Guess) => { if (g.a === 'scan' || g.a === 'breakin' || g.a === 'steal' || g.a === 'callhome') return -1; let b = -2, p = .15; net.hosts.forEach(h => { if (h.id !== g.t && net.reach[h.id][g.t] && G.bel.owned[h.id] > p) { p = G.bel.owned[h.id]; b = h.id } }); return b }
  city.show({ owned: on > .2 || over ? G.bel.owned : G.bel.owned.map(() => 0), next: (hot || on > .5) && !over ? nx.map(g => ({ t: g.t, p: g.p, from: from(g) })) : [], iso: src.iso, cut: src.cut, pick: card ? card.ts : [], truth: null }); line(nx)
}
/** The timeline: how suspicious things were, what happened, and what is expected next. */
function line(nx: Guess[]) {
  const W = innerWidth, L = 24, R = W - 24, max = src.length && src.length <= 150 ? src.length + 6 : Math.max(48, src.t + 10), x0 = src.length > 150 || !src.length ? Math.max(0, src.t - 60) : 0, X = (m: number) => L + (m - x0) / (max - x0) * (R - L), c = $<HTMLCanvasElement>('curve'), d = Math.min(2, devicePixelRatio), H = 56
  if (c.width !== W * d) { c.width = W * d; c.height = H * d } const g = c.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.fillStyle = '#2f5059'; g.fillRect(L, H - 2, R - L, 2)
  g.beginPath(); g.moveTo(X(x0), H - 2); for (let m = x0; m < curve.length; m++) g.lineTo(X(m), H - 3 - curve[m] * (H - 8)); g.lineTo(X(Math.max(curve.length - 1, x0)), H - 2); const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#ff6a59'); f.addColorStop(1, '#ff6a5922'); g.fillStyle = f; g.fill()
  const now = X(Math.max(src.t - 1, x0)); g.fillStyle = '#f6f1e5'; g.fillRect(now, 0, 2, H)
  const rows = [-1e9, -1e9], out: string[] = [], put = (x: number, t: string, k: string, tip = '', go = -1) => { const w = t.length * 7.3 + 22; x = Math.min(x, R - w); let r = rows.findIndex(e => e < x - 4); if (r < 0) return; rows[r] = x + w; out.push(`<button class="ev ${k}" style="left:${x}px;top:${r * 25 + 2}px" title="${esc(tip)}" ${go >= 0 ? `data-go="${go}"` : ''}>${esc(t)}</button>`) }
  for (const q of calls.filter(z => z.step.min >= x0).slice(-9)) { const s = q.step, t = s.a === 'breakin' ? `Broke in at ${The(s.t)}` : cap(past(s)); g.fillStyle = s.stopped ? '#ffdfae' : q.rank >= 0 ? '#9ff0d8' : '#a9c0bd'; g.fillRect(X(s.min), 0, 2, H); put(X(s.min), s.stopped ? `Stopped: ${low(phrase(s))}` : q.rank >= 0 ? `${t}, called ${q.lead} min before` : t, s.stopped ? 'stopped' : q.rank >= 0 ? 'hit' : q.g.length ? 'miss' : '', q.g.length ? `Predicted beforehand: ${q.g.map(z => phrase(z)).join('; ')}` : 'This was before the warning', s.t) }
  if (nx.length && !over) put(now + 8, `Next: ${low(phrase(nx[0]))}?`, 'pre', '', nx[0].t); $('lab').innerHTML = out.join(''); $('mins').textContent = src.t0 ? `${clock(Math.max(0, src.t - 1))} UTC, minute ${src.t}${src.length ? ` of ${src.length}` : ''}` : `Minute ${src.t}`
}
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.go) { city.focus(+b.dataset.go); tell(describe(+b.dataset.go), false) }
  const f: Record<string, () => void> = { yes, no, whyb: () => why(), again: () => again(), other: () => void open($<HTMLSelectElement>('src').value === 'day1' ? 'day2' : 'day1'), save, fw: () => { $('dbody').innerHTML = `<h2>Firewall rules for the blocks you approved</h2><p>Copy these to your firewall, or hand them to whoever runs it. Countermove never changes a real network by itself.</p><pre id="fwt" style="background:#0a1a20;padding:14px;border-radius:9px;white-space:pre-wrap">${esc(rules(blocks))}</pre><button id="copy" class="go">Copy</button>`; dlg.showModal() }, copy: () => navigator.clipboard?.writeText($('fwt').textContent!).then(() => { $('copy').textContent = 'Copied' }).catch(() => { $('copy').textContent = 'Select the text and copy it' }) }; f[b.id]?.()
})
let lastFiles: (() => Source) | null = null
const again = () => (src.kind === 'yours' && lastFiles ? (begin(lastFiles()), greet()) : void open($<HTMLSelectElement>('src').value))
city.onpick = i => { city.focus(i); tell(describe(i), false) }
const describe = (i: number) => { const h = net.hosts[i], p = G.bel.owned[i]; return `${cap(The(i))}${src.ips[i] ? ` (${src.ips[i]})` : ''}: ${src.ips.length && h.type === 'desk' ? 'a computer' : KIND[h.type].toLowerCase()}. ${src.iso[i] ? 'It is blocked.' : p > .5 ? `I am ${pct(p)} sure the attacker controls it.` : p > .18 && G.bel.on > .3 ? `Slightly suspicious, ${pct(p)}.` : 'It looks normal.'}` }

// ── talks ───────────────────────────────────────────────────
function hear(q: string) {
  const a: Ask = parse(q, net.hosts), t = a.t
  const D: Record<Ask['do'], () => void> = {
    yes, no, why: () => why(t), help: () => tell('Ask me what is happening, what comes next, or why. Say block, undo, or what if we block a computer.'), undo: () => back(t), rule: () => (blocks.length ? tell(rules(blocks).split('\n').slice(0, 3).join(' '), false) : tell('Nothing is blocked yet, so there is no rule to write.')),
    block: () => { if (t < 0) return card ? yes() : tell('Which computer should I block?'); if (src.iso[t]) return tell(`${cap(The(t))} is already blocked.`); act({ kind: 'isolate', ts: [t] }); tell(`${cap(The(t))} is blocked.`) }, cut: () => { if (t < 0) return tell('Which computer should I cut off from the internet?'); act({ kind: 'cut', ts: [t] }); tell(`${cap(The(t))} can no longer reach the internet.`) },
    whatif: () => { if (t < 0) return tell('What if we block which computer?'); const i = src.iso.slice(); i[t] = true; tell('Let me try that on a copy.', false); ask(src.iso.slice(), src.cut.slice(), now => ask(i, src.cut.slice(), then => tell(`If we block ${The(t)}, the danger goes from ${pct(now[0].lose)} to ${pct(then[0].lose)}. ${now[0].lose - then[0].lose > .1 ? 'I think it is worth it.' : 'It would not help much.'}`))) },
    next: () => G.bel.on < .3 ? tell('No attack is forming, so there is no next move to predict.') : tell(`Most likely the attacker will ${low(phrase(G.guess[0]))}, ${pct(G.guess[0].p)}. If not, I expect it to ${low(phrase(G.guess[1]))}.`),
    who: () => { const w = net.hosts.filter(h => G.bel.owned[h.id] > .5 && !src.iso[h.id]).sort((x, y) => G.bel.owned[y.id] - G.bel.owned[x.id]); if (w[0]) city.focus(w[0].id); tell(w.length ? `I believe the attacker controls ${list(w.map(h => h.id))}.` : 'I do not think the attacker controls any computer that is still connected.') },
    status: () => tell(over ? 'This one is over. Choose another at the top.' : G.bel.on > .3 ? `${G.bel.on > .8 ? 'An attack is under way' : 'Something may be forming'}. I expect it to ${low(phrase(G.guess[0]))}.` : `All ${net.hosts.length} computers look normal.`),
    show: () => { city.focus(t); tell(describe(t)) }, score: () => scoreDlg(), pause: () => { if (run) $('bPlay').click() }, play: () => { if (!run) $('bPlay').click() }, new: () => again(), home: () => { city.home(); tell('Here is the whole network.', false) }, unknown: () => tell('I did not understand that. Try: what comes next, why, or block ' + The(0) + '.'),
  }; D[a.do]()
}
$('ask').addEventListener('submit', e => { e.preventDefault(); const q = $<HTMLInputElement>('q'), v = q.value.trim(); if (v) hear(v); q.value = '' })
let rec: any = null; if (!canListen) $('mic').hidden = true
$('mic').onclick = () => { if (rec) { rec.stop(); return } hush(); rec = listen(t => { $<HTMLInputElement>('q').value = ''; hear(t) }, (s, t) => { if (s === 'part') $<HTMLInputElement>('q').value = t!; $('mic').classList.toggle('on', s === 'on' || s === 'part'); if (s === 'off' || s === 'refused') rec = null; if (s === 'refused') { tell('I cannot use the microphone here. Please type instead.', false); $('mic').hidden = true } }) }

// ── buttons ─────────────────────────────────────────────────
$('bPlay').onclick = () => { if (over) return; run = !run; if (run && card) { card = null; quietTill = src.t + 6 } $('bPlay').textContent = run ? 'Pause' : 'Resume'; paint() }
$('bSpeed').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; $('bSpeed').textContent = `Speed ${speed}×` }
$('bNew').onclick = () => again(); $('src').onchange = () => void open($<HTMLSelectElement>('src').value)
$('bVoice').onclick = () => { voice.on = !voice.on; $('bVoice').textContent = voice.on ? 'Voice on' : 'Voice off'; $('bVoice').ariaPressed = String(voice.on); if (!voice.on) hush() }
const wake = () => { $('wake').classList.add('gone'); document.body.classList.remove('asleep'); city.home() }
$('go').onclick = () => { wake(); greet() }; $('mine').onclick = () => { wake(); run = false; logsDlg() }
addEventListener('keydown', e => { if (e.key === ' ' && !/INPUT|SELECT|BUTTON|TEXTAREA/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); $('bPlay').click() } })

// ── your own logs ───────────────────────────────────────────
const dlg = $<HTMLDialogElement>('dlg'), B = $('dbody')
function logsDlg() {
  const resume = run; run = false; $<HTMLSelectElement>('src').value = src?.kind === 'yours' ? 'yours' : src?.kind === 'simulated' ? 'bank' : src?.title.endsWith('2') ? 'day2' : 'day1'
  B.innerHTML = `<h2>Watch your own network</h2><p>Give it a record of your network traffic. It works out which computers there are, builds the city from them, and goes through every minute looking for an attack.</p><label id="drop"><b>Drop files here, or choose them</b><span class="note">Several files at once is fine</span><input type="file" id="files" multiple></label><p id="fsay" aria-live="polite"></p>
  <table><tr><th>It reads</th><th>Where that comes from</th></tr><tr><td>Zeek logs</td><td>conn.log, and kerberos, ntlm, dce_rpc and smb logs if you have them</td></tr><tr><td>Packet captures</td><td>.pcap or .pcapng from Wireshark or tcpdump</td></tr><tr><td>Flow tables</td><td>CSV from NetFlow, Argus, CICFlowMeter and similar, with a time, two addresses and a port</td></tr><tr><td>Windows event logs</td><td>Sysmon and Security events, one JSON record per line</td></tr></table><p class="note" style="margin-top:12px">The files stay in this browser. Nothing is uploaded.</p>`
  if (!dlg.open) dlg.showModal(); dlg.onclose = () => { dlg.onclose = null; if (resume && !over && !card) run = true }
  const go = async (fs: File[]) => { if (!fs.length) return; const F = $('fsay'); F.textContent = 'Reading.'; try { const o = await readFiles(fs, p => { F.textContent = `Reading, ${Math.round(p * 100)}%` }); if (!o.conns.length) throw new Error('I found no network connections in there. Check that the file is one of the kinds below.'); F.textContent = `Found ${o.conns.length.toLocaleString('en-US')} connections. Building the city.`; await new Promise(z => setTimeout(z, 30)); lastFiles = () => yours({ ...o, late: [...o.late], extra: [...o.extra] }); const s = lastFiles(); dlg.onclose = null; dlg.close(); $<HTMLSelectElement>('src').value = 'yours'; begin(s); greet() } catch (e: any) { F.textContent = e?.message ?? 'That file could not be read.' } }
  $('files').onchange = e => go([...(e.target as HTMLInputElement).files ?? []]); const d = $('drop'); d.ondragover = e => { e.preventDefault(); d.classList.add('on') }; d.ondragleave = () => d.classList.remove('on'); d.ondrop = e => { e.preventDefault(); d.classList.remove('on'); void go([...e.dataTransfer!.files]) }
}

// ── how good is it ──────────────────────────────────────────
function scoreDlg() {
  const p = (v: number) => Math.round(v * 100) + '%', u = (exam as any).unseen_incidents, d = duel as any, R = real as any
  B.innerHTML = `<h2>${R.headline}</h2><p>${R.intro}</p><table><tr><th>Real recording</th><th>Warned</th><th>What it saw</th></tr>${R.rows.map((r: any) => `<tr><td>${r.name}${r.blind ? '' : ' <span class="note">(used while building)</span>'}</td><td>${r.warned}</td><td>${r.text}</td></tr>`).join('')}</table><p class="note" style="margin-top:10px">${R.limits}</p>
  <h3>In simulation, where thousands of attacks can be tested</h3><table><tr><th></th><th>Countermove</th><th>Simple model</th></tr><tr><td>Exact next move and exact computer, top three guesses</td><td>${p(u.ours.both3)}</td><td>${p(u.simple.both3)}</td></tr><tr><td>The same, first guess only</td><td>${p(u.ours.both1)}</td><td>${p(u.simple.both1)}</td></tr><tr><td>Attacks where it raised the alarm</td><td>${p(u.warn.caught)}</td><td></td></tr><tr><td>False alarms, per quiet 48 minutes</td><td>${p(u.warn.false_alarm_48min)}</td><td></td></tr><tr><td>Attacker reached the data when a person approved each block at once</td><td>${p(d.lost.countermove)}</td><td>${p(d.lost['simple alarm'])}</td></tr><tr><td>Attacker reached the data when nobody defended</td><td>${p(d.lost.nobody)}</td><td></td></tr></table><p class="note" style="margin-top:10px">${u.attacks} attacks on companies it never trained on, following the step order of real incidents it never trained on. The block test used ${d.attacks} attacks; ${p(d.wrong.countermove)} of its blocks hit a computer the attacker did not control.</p>
  <h3>What this does not prove</h3><p>A handful of recordings from training labs is not a busy company. Expect more false alarms on a large real network until it has been tuned there, and never let it block anything without a person.</p><p class="note">Recordings: OTRF Security-Datasets (MIT). Attack steps: MITRE Attack Flow (Apache 2.0). MITRE ATT&amp;CK® is a registered trademark of The MITRE Corporation. Problem: Smart India Hackathon 2026, SIH26153, National Technical Research Organisation. This is an independent project.</p>`
  if (!dlg.open) dlg.showModal()
}
$('bScore').onclick = scoreDlg

// ── hands ───────────────────────────────────────────────────
let hp: { x: number; y: number; size: number } | null = null, pinched = false, thumb = 0, handOn = false
$('bHand').onclick = async () => {
  if (handOn) return handsOff(''); $('bHand').textContent = 'Starting camera'; $('cam').hidden = false; $('camSay').textContent = 'Allow the camera to begin.'
  try { await hands.start($<HTMLVideoElement>('vid'), h => {
    const c = $('cursor'); if (!h) { c.hidden = true; hp = null; thumb = 0; return } c.hidden = false; c.style.left = h.x * innerWidth + 'px'; c.style.top = h.y * innerHeight + 'px'; c.className = h.pose === 'pinch' ? 'pinch' : ''
    if (h.pose === 'open' && hp) city.orbit((h.x - hp.x) * 3.2, (h.y - hp.y) * 1.8, Math.max(-.08, Math.min(.08, (hp.size - h.size) * 2.2)))
    if (h.pose === 'pinch' && !pinched) { const i = city.pickAt(h.x, h.y); if (i >= 0) city.onpick(i) } pinched = h.pose === 'pinch'
    if (h.pose === 'thumb' && card) { if (!thumb) thumb = performance.now(); const q = (performance.now() - thumb) / 1400; $('camSay').textContent = `Approving ${Math.min(100, Math.round(q * 100))}%`; if (q >= 1) { thumb = 0; yes() } } else { thumb = 0; $('camSay').textContent = card ? 'Hold a thumbs up to approve' : 'Open hand turns the city, pinch picks a building' }
    hp = h.pose === 'open' ? h : null }); handOn = true; $('bHand').textContent = 'Stop hand control' }
  catch (e: any) { handsOff(e?.name === 'NotAllowedError' ? 'The camera is not available here, so please use your mouse or touch.' : e?.name === 'NotFoundError' ? 'I could not find a camera on this device.' : 'Hand control could not start here, so please use your mouse or touch.') }
}
function handsOff(msg: string) { hands.stop(); handOn = false; $('cam').hidden = true; $('cursor').hidden = true; $('bHand').textContent = 'Hand control'; if (msg) tell(msg, false) }

// ── start ───────────────────────────────────────────────────
const fit = () => { innerWidth > 900 ? city.room(-150, 40) : city.room(0, innerHeight * .12); if (net) { city.home(); paint() } }; addEventListener('resize', fit); fit()
void open('day1').then(() => { city.wake(); requestAnimationFrame(loop) })
Object.assign(window, { __c: { city, hear, tick, open, yes, no, get src() { return src }, get G() { return G }, get card() { return card }, get over() { return over }, get busy() { return busy }, get calls() { return calls }, get warnedAt() { return warnedAt }, set run(v: boolean) { run = v } } })
