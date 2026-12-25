import { aurelia, rng, wire, VALUE, TYPES, type Net, type NType } from '../../sim/net.ts'
import { World, Attacker, randomStyle, MOVES, type Move, type Minute } from '../../sim/attack.ts'
import { Brain, plans as planHere, type Guess, type Plan } from '../../sim/brain.ts'
import { Guard, type Reason } from '../../sim/guard.ts'
import { City } from './city.ts'; import { DO, SIGNAL, KIND, pct } from './words.ts'
import { say, hush, voice, canListen, listen, parse, type Ask } from './talk.ts'; import { read, type Found } from './diagram.ts'; import * as hands from './hands.ts'
import weights from '../../data/brain.json'; import typical from '../../data/typical.json'; import playbooks from '../../data/playbooks.json'; import next from '../../data/next.json'; import exam from '../../data/exam.json'; import duel from '../../data/duel.json'
const $ = <T extends HTMLElement = HTMLElement>(i: string) => document.getElementById(i) as T, esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const brain = new Brain(weights as any), city = new City($('city'), $('labels'))
let worker: Worker | null = null; try { worker = new Worker(new URL('./planner.ts', import.meta.url), { type: 'module' }) } catch { /* plans run on the main thread instead */ }
const books = (playbooks as any[]).flatMap(p => p.seqs.map((s: Move[]) => ({ name: p.name as string, s })))
type Note = { min: number; text: string; t: number; kind: string }
let net: Net = aurelia(), W: World, A: Attacker | null, G: Guard, mode: 'defend' | 'attack' = 'defend', run = false, speed = 1, seed = Date.now() % 1e6, plans: Plan[] | null = null, card: Plan | null = null, warned = false, over = false, notes: Note[] = [], undo: { kind: string; t: number }[] = [], quietTill = 0, reasons: { t: number; r: Reason[] } | null = null, pid = 0, asking: ((p: Plan[]) => void) | null = null, knew = new Set<number>(), book = ''
let move: Move | null = null, sealed: Guess[] = [], reveal: { a: Move; t: number; rank: number; g: Guess[] } | null = null, tally = { n: 0, first: 0, three: 0 }, playing = 0, result = '', won = false, guardOn = false, auto = false
const N = (i: number) => (i < 0 ? 'the internet' : net.hosts[i].name), The = (i: number) => (/^(Customer (website|database)|Mobile app gateway|Support (desk|tool)|(HR|Finance|Sales) team|HR system|Build server|Document store|Login server|IT admin room|Accounts database)$/.test(N(i)) ? 'the ' + (/^(HR|IT)/.test(N(i)) ? N(i) : N(i)[0].toLowerCase() + N(i).slice(1)) : N(i))
const low = (s: string) => s[0].toLowerCase() + s.slice(1)

function tell(t: string, aloud = true) { $('said').textContent = t; if (aloud) say(t) }
function fresh(m = mode) {
  mode = m; seed = (seed * 31 + 17) % 1e9; const r = rng(seed), b = r.pick(books); W = new World(net, r, randomStyle(r), .8); book = b.name
  A = mode === 'defend' ? new Attacker(W, b.s, next as any, .1, r.int(3, 6)) : null; if (A) A.patience = 2; G = new Guard(brain, net, typical as any)
  plans = card = reasons = reveal = null; warned = over = false; notes = []; undo = []; quietTill = 0; move = null; sealed = []; tally = { n: 0, first: 0, three: 0 }; result = ''; knew = new Set(); playing = mode === 'attack' ? 4 : 0; run = true; $<HTMLInputElement>('truth').checked = mode === 'attack'
  $('mDefend').ariaPressed = String(mode === 'defend'); $('mAttack').ariaPressed = String(mode === 'attack'); $('bPlay').textContent = 'Pause'; city.home(); paint()
}
// ── the clock ───────────────────────────────────────────────
let acc = 0, lastT = 0, busy = false
function loop(t: number) { const d = Math.min(.2, (t - lastT) / 1000); lastT = t; if (run && !over && !busy) { acc += d * speed * (mode === 'attack' ? 2.2 : .62); if (acc >= 1) { acc = 0; tick() } } requestAnimationFrame(loop) }
function tick() {
  if (mode === 'attack') { if (playing <= 0) return; playing-- } else A!.tick()
  const m: Minute = W.minute(); G.see(m, W.iso.slice(), W.cut.slice()); city.traffic(m.flows, $<HTMLInputElement>('truth').checked)
  net.hosts.forEach(h => { const p = G.bel.owned[h.id]; if (p > .6 && !knew.has(h.id) && !W.iso[h.id] && G.bel.on > .5) { knew.add(h.id); note(`${N(h.id)} looks taken over`, h.id, 'bad') } })
  if (W.lost) return finish(true)
  if (mode === 'defend') {
    if (G.alarm && !warned) { warned = true; const s = suspect(); note('JARVIS raised the alarm', s, 'warn'); if (s >= 0) city.focus(s); tell(`Something is wrong. ${s >= 0 ? cap(The(s)) + ' is behaving strangely' : 'The traffic has changed'}. I think the attacker will ${low(phrase(G.guess[0]))} next.`) }
    if (G.alarm && W.t >= quietTill && !card) think()
    if (A!.gone || W.t > 90) return finish(false)
  } else { if (guardOn && G.alarm) think(); if (playing === 0) { const l = W.log[W.log.length - 1]; if (l) { result = l.ok && (l.a === 'steal' || l.a === 'damage') ? 'It worked, but that was not the precious data. Reach the customer or accounts database.' : l.ok ? `It worked: you ${DO[l.a].past} ${The(l.t)}.` : `That failed at ${The(l.t)}. You can try again.`; won = l.ok } yourTurn() } }
  paint()
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1), phrase = (g?: Guess) => (g ? `${DO[g.a].verb} ${The(g.t)}` : 'wait')
const suspect = () => { let b = -1, p = .25; G.bel.owned.forEach((v, i) => { if (v > p && !W.iso[i]) { p = v; b = i } }); return b >= 0 ? b : G.guess[0]?.t ?? -1 }
const note = (text: string, t: number, kind: string) => notes.unshift({ min: W.t, text, t, kind })
// ── predicts and prepares ───────────────────────────────────
function ask(iso: boolean[], cut: boolean[], done: (p: Plan[]) => void, count = 40) {
  asking = done; const id = ++pid, seed = W.t + 1, st = G.st, bel = G.bel, guess = G.guess, here = () => { if (id === pid && asking) { const f = asking; asking = null; f(planHere(brain, st, net, iso, cut, bel, () => rng(seed), guess, 24)) } }
  if (!worker) { setTimeout(here, 30); return } worker.postMessage({ id, st, net, iso, cut, bel, guess, seed, count }); setTimeout(() => { if (id === pid && asking) { worker?.terminate(); worker = null; here() } }, 12000)
}
if (worker) { worker.onmessage = e => { if (e.data.id === pid && asking) { const f = asking; asking = null; f(e.data.plans) } }; worker.onerror = () => { worker = null } }
function think() {
  if (busy) return; busy = true; const at = W
  ask(W.iso.slice(), W.cut.slice(), ps => { busy = false; if (at !== W || over) return; plans = ps; const b = Guard.worth(ps)
    if (!b) { quietTill = W.t + 1; paint(); return }
    if (mode === 'attack') { if (guardOn) { act(b, false); tell(`I blocked ${list(b.ts)}. That cuts your chances from ${pct(ps[0].lose)} to ${pct(b.lose)}.`) } return }
    card = b; run = false; $('bPlay').textContent = 'Resume'; city.focus(b.ts[0]); tell(offer(b)); paint() })
}
const offer = (b: Plan) => `The attacker will probably ${low(phrase(G.guess[0]))}. I can ${b.kind === 'isolate' ? 'block ' + list(b.ts) : 'cut ' + list(b.ts) + ' off from the internet'}. On a copy of the company that lowers the danger from ${pct(plans![0].lose)} to ${pct(b.lose)}${b.people ? `, but stops ${b.people} people working` : ''}. Shall I?`
const list = (ts: number[]) => ts.map(The).join(ts.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1')
function act(p: { kind: string; ts: number[] }, byYou = true) {
  for (const t of p.ts) { if (p.kind === 'isolate') W.isolate(t); else W.cutOutside(t); undo.push({ kind: p.kind, t }); note(`${byYou ? 'You' : 'The guard'} ${p.kind === 'isolate' ? 'blocked' : 'cut the internet for'} ${N(t)}`, t, 'ok') } card = null; quietTill = W.t + 2; if (byYou) { run = true; $('bPlay').textContent = 'Pause' } paint()
}
function yes() { if (!card) return tell('There is nothing waiting for your approval.'); const c = card; act(c); tell(`Done. ${cap(list(c.ts))} ${c.ts.length > 1 ? 'are' : 'is'} ${c.kind === 'isolate' ? 'blocked' : 'cut off from the internet'}. I will keep watching.`) }
function no() { if (!card) return tell('Understood.'); card = null; quietTill = W.t + 4; run = true; $('bPlay').textContent = 'Pause'; tell('Understood. I will watch for a few more minutes and ask again if it gets worse.'); paint() }
function back(t = -1) { const k = t >= 0 ? undo.findIndex(u => u.t === t) : undo.length - 1; if (k < 0) return tell('That one is not blocked.'); const u = undo.splice(k, 1)[0]; if (u.kind === 'isolate') W.isolate(u.t, false); else W.cutOutside(u.t, false); note(`You reconnected ${N(u.t)}`, u.t, 'warn'); quietTill = W.t + 2; tell(`${cap(The(u.t))} is back online.`); paint() }
function why(t = -1) { const s = t >= 0 ? t : card?.ts[0] ?? suspect(); if (s < 0) return tell('Nothing looks wrong right now, so there is nothing to explain.'); const r = G.why(s); reasons = { t: s, r }; city.focus(s); tell(r.length ? `I am ${pct(G.bel.owned[s])} sure the attacker controls ${The(s)}. The strongest sign: ${clue(r[0])}.${r[1] ? ` Also, ${clue(r[1])}.` : ''}` : `I am ${pct(G.bel.owned[s])} sure the attacker controls ${The(s)}. It is the whole pattern, not one single sign.`); paint() }
const num = (v: number) => (v >= 10 ? Math.round(v) : +v.toFixed(1))
const clue = (r: Reason) => (SIGNAL[r.k][1] === 'beat' ? `${The(r.t)} is calling outside at a steady beat, like a machine` : `${The(r.t)} had ${num(r.value)} ${SIGNAL[r.k][0]} in one minute${r.usual < .5 ? ', and normally there are almost none' : `, when about ${num(r.usual)} is normal`}`)
// ── you attack ──────────────────────────────────────────────
function yourTurn() { sealed = brain.next(G.st, G.facts, 3); if (!W.log.length && !W.now) sealed = []; if (guardOn && net.hosts.every(h => !W.live(h.id)) && W.log.some(e => e.ok && e.a === 'breakin')) tell('You have been thrown out. Try another way in.', false) }
function strike(a: Move, t: number) {
  if (playing > 0 || over) return; const g = sealed, rank = g.findIndex(q => q.a === a && q.t === t); reveal = g.length ? { a, t, rank, g } : null
  if (g.length) { tally.n++; if (rank === 0) tally.first++; if (rank >= 0) tally.three++ }
  const e = W.begin(a, t, a === 'callhome' ? 1 : 2); playing = e.end - e.start + 2; note(`You tried to ${low(DO[a].verb)} ${The(t)}`, t, 'you'); move = null; city.focus(t)
  tell(!g.length ? 'First move seen. From now on I will guess each move before you make it.' : rank === 0 ? `I called it. My first guess was to ${low(phrase(g[0]))}.` : rank > 0 ? `That was on my list, number ${rank + 1}.` : `You surprised me. I expected you to ${low(phrase(g[0]))}.`); paint()
}
function finish(lost: boolean) {
  over = true; run = false; card = null; $<HTMLInputElement>('truth').checked = true; city.home()
  if (mode === 'attack') tell(`You reached the data. I saw ${tally.three} of your ${tally.n} moves coming.`)
  else tell(lost ? `The attacker reached the data. ${undo.length ? 'The blocks came too late or in the wrong place.' : 'Nothing was blocked in time.'} Let us try again.` : undo.length ? 'The attacker gave up. The precious data was never touched.' : 'The attack fizzled out before reaching the precious data.'); paint()
}
// ── the panel ───────────────────────────────────────────────
function look() {
  const src = (g: Guess) => { if (g.a === 'scan' || g.a === 'breakin') return -1; if (g.a === 'steal' || g.a === 'callhome') return -1; let b = -2, p = .15; net.hosts.forEach(h => { if (h.id !== g.t && net.reach[h.id][g.t] && G.bel.owned[h.id] > p) { p = G.bel.owned[h.id]; b = h.id } }); return b }
  const show = mode === 'defend' ? (G.bel.on > .5 && !over ? G.guess : []) : reveal && playing > 0 ? reveal.g : []
  city.show({ owned: G.bel.on > .3 || mode === 'attack' ? G.bel.owned : G.bel.owned.map(() => 0), next: show.map(g => ({ t: g.t, p: g.p, from: src(g) })), iso: W.iso, cut: W.cut, pick: mode === 'attack' && !playing && move ? W.targets(move) : card ? card.ts : [], truth: $<HTMLInputElement>('truth').checked ? W.owned : null })
}
const guessRow = (g: Guess, top: number, hit = false) => `<button class="row" data-go="${g.t}"><b>${esc(DO[g.a].verb)} ${esc(The(g.t))}${hit ? ' (your move)' : ''}</b><span>${pct(g.p)}</span><i class="bar"><i style="width:${Math.min(100, g.p / top * 100)}%"></i></i><small>${DO[g.a].name}, MITRE ATT&amp;CK ${DO[g.a].id}</small></button>`
const trail = () => (notes.length ? `<section><h3>What has happened</h3>${notes.slice(0, 9).map(n => `<button class="row" data-go="${n.t}"><b>${esc(n.text)}</b><span class="note">min ${n.min}</span></button>`).join('')}</section>` : '')
const reasonBox = () => (reasons ? `<section><h3>Why JARVIS suspects ${esc(The(reasons.t))}</h3>${reasons.r.map(r => `<p class="row"><b>${esc(cap(clue(r)))}</b></p>`).join('') || '<p class="note">It is the whole pattern, not one single sign.</p>'}</section>` : '')
function paint() {
  look(); $('mins').textContent = `Minute ${W.t}`; const P = $('panel'), y = P.scrollTop
  if (over) P.innerHTML = report()
  else if (mode === 'attack') P.innerHTML = attackPanel()
  else {
    const on = G.bel.on, hot = on > .5, risk = plans && warned ? plans[0].lose : null
    P.innerHTML = `<section><h2>${warned ? 'An attack is under way' : hot ? 'Something may be starting' : 'All quiet'}</h2><p class="note">${warned ? `JARVIS is ${pct(on)} sure` : `Chance of an attack right now: ${pct(on)}`}</p>${risk !== null ? `<div class="risk"><i style="width:${risk * 100}%"></i></div><p class="note">${pct(risk)} chance the attacker reaches precious data within 6 moves</p>` : ''}</section>`
      + (card ? `<div class="card"><h2>${card.kind === 'isolate' ? 'Block' : 'Cut the internet for'} ${esc(list(card.ts))}?</h2><div class="cmp"><span><b>${pct(plans![0].lose)}</b>danger now</span><span><b>${pct(card.lose)}</b>after the block</span></div><p>${card.people ? `${card.people} people stop working until you undo it.` : 'Nobody stops working.'} Tested on a copy first.</p><div class="btns"><button id="yes">Yes, do it</button><button class="alt" id="no">Not now</button><button class="alt" id="whyb">Why?</button></div></div>` : '')
      + (hot ? `<section><h3>The attacker's next move, most likely first</h3>${G.guess.map(g => guessRow(g, G.guess[0].p)).join('')}</section>` : `<p class="note">JARVIS is learning what a normal day looks like. An attack will start in the next few minutes.</p>`)
      + reasonBox() + (undo.length ? `<section><h3>Blocked</h3>${undo.map(u => `<button class="row" data-undo="${u.t}"><b>${esc(N(u.t))}</b><span>Undo</span></button>`).join('')}</section>` : '') + trail()
  }
  P.scrollTop = y; chips()
}
function attackPanel() {
  const can = MOVES.filter(a => W.targets(a).length), T = move ? W.targets(move) : [], foot = net.hosts.filter(h => W.live(h.id))
  return `<section><h2>You are the attacker</h2><p class="note">Reach the customer or accounts database, then take the data out or lock it. JARVIS sees only the traffic, never your plan.</p></section>`
    + (playing > 0 && !W.log.length && !W.now ? '<p class="note">A normal morning. Your turn in a moment.</p>' : `<div class="sealed ${reveal && playing > 0 ? (reveal.rank >= 0 ? 'hit' : 'miss') : ''}">${reveal && playing > 0 ? `<h3>${reveal.rank === 0 ? 'JARVIS called it' : reveal.rank > 0 ? `On its list, number ${reveal.rank + 1}` : 'You surprised JARVIS'}</h3>${reveal.g.map(g => guessRow(g, reveal!.g[0].p, g.a === reveal!.a && g.t === reveal!.t)).join('')}` : `<b>${sealed.length ? 'JARVIS has sealed its guess' : 'Make your first move'}</b><p class="note">${sealed.length ? 'Move, and it will show you what it expected.' : 'It starts guessing after it has seen one.'}</p>`}</div>`)
    + (result && !playing ? `<p class="${won ? 'win' : 'fail'}">${esc(result)}</p>` : '') + `<section><h3>1. Choose a move</h3><div class="moves">${can.map(a => `<button data-move="${a}" aria-pressed="${a === move}" ${playing > 0 ? 'disabled' : ''} title="${DO[a].tip}">${DO[a].verb.replace(/ (at|to|from)$/, '')}</button>`).join('')}</div>${move ? `<p class="note" style="margin-top:6px">${DO[move].tip}</p><h3 style="margin-top:12px">2. Choose where (or tap a building)</h3><div class="moves">${T.map(t => `<button data-hit="${t}">${esc(N(t))}</button>`).join('')}</div>` : ''}</section>`
    + (tally.n ? `<section><span class="big">${tally.three} of ${tally.n}</span><p class="note">moves JARVIS had in its top three (${tally.first} as first guess)</p></section>` : '')
    + `<label class="note" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="guard" ${guardOn ? 'checked' : ''}> A guard follows JARVIS's advice and blocks you</label>` + (foot.length ? `<section><h3>You control</h3><p>${foot.map(h => esc(h.name)).join(', ')}</p></section>` : '') + trail()
}
function report() {
  const lost = !!W.lost, real = W.log
  return `<section><h2>${mode === 'attack' ? 'You reached the data' : lost ? 'The attacker got the data' : 'The data is safe'}</h2><p class="note">After ${W.t} minutes</p></section>` + (mode === 'attack' ? `<section><span class="big">${tally.three} of ${tally.n}</span><p class="note">of your moves were in JARVIS's top three. ${tally.first} were its first guess.</p></section>` : '')
    + `<section><h3>What the attacker really did</h3>${real.map(e => `<button class="row" data-go="${e.t}"><b>${e.ok ? cap(DO[e.a].past) : 'Failed to ' + low(DO[e.a].verb)} ${esc(The(e.t))}</b><span class="note">min ${e.start + 1}</span></button>`).join('')}</section>` + (mode === 'defend' ? `<p class="note">The order of steps follows a real incident: ${esc(book)}.</p>` : '') + `<button id="again">${mode === 'attack' ? 'Attack again' : 'New attack'}</button>`
}
function chips() { const c = mode === 'attack' ? ['How good are you?', 'Show the customer database'] : card ? ['Yes, do it', 'Why?', 'Not now'] : warned ? ['What comes next?', 'Why?', 'Who is affected?', 'Undo the last block'] : ['How are we doing?', 'What can you do?', 'Show the login server']; const h = c.map(t => `<button data-say="${esc(t)}">${esc(t)}</button>`).join(''); if ($('chips').innerHTML !== h) $('chips').innerHTML = h }
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button,[data-go]'); if (!b) return; const d = b.dataset
  if (d.go) city.focus(+d.go); if (d.undo) back(+d.undo); if (d.say) hear(d.say); if (d.move) { move = move === d.move ? null : (d.move as Move); paint() } if (d.hit && move) strike(move, +d.hit)
  if (b.id === 'yes') yes(); if (b.id === 'no') no(); if (b.id === 'whyb') why(); if (b.id === 'again') { fresh(); opening() }
})
document.addEventListener('change', e => { const t = e.target as HTMLInputElement; if (t.id === 'guard') guardOn = t.checked; if (t.id === 'truth') look() })
city.onpick = i => { if (mode === 'attack' && move && !playing && W.targets(move).includes(i)) return strike(move, i); city.focus(i); if (!over) tell(describe(i), false) }
const describe = (i: number) => { const h = net.hosts[i], p = G.bel.owned[i]; return `${cap(The(i))}: ${KIND[h.type].toLowerCase()}${h.people ? `, used by ${h.people} people` : ''}. ${W.iso[i] ? 'It is blocked.' : p > .5 ? `I am ${pct(p)} sure the attacker controls it.` : p > .18 && G.bel.on > .3 ? `Slightly suspicious, ${pct(p)}.` : 'It looks normal.'}` }
// ── talks ───────────────────────────────────────────────────
function hear(q: string) {
  const a: Ask = parse(q, net.hosts), t = a.t
  const D: Record<Ask['do'], () => void> = {
    yes, no, why: () => why(t), help: () => tell('Ask me what is happening, what the attacker will do next, or why. Say block, undo, or what if we block the login server. Say attack mode to play the attacker.'),
    block: () => { if (t < 0) return card ? yes() : tell('Which computer should I block?'); if (mode === 'attack') return tell('You are the attacker in this mode, so I take no orders from you.'); if (W.iso[t]) return tell(`${cap(The(t))} is already blocked.`); card = null; act({ kind: 'isolate', ts: [t] }); tell(`${cap(The(t))} is blocked. ${net.hosts[t].people ? net.hosts[t].people + ' people cannot work until you undo it.' : ''}`) },
    cut: () => { if (t < 0) return tell('Which computer should I cut off from the internet?'); if (mode === 'attack') return tell('Not in attack mode.'); card = null; act({ kind: 'cut', ts: [t] }); tell(`${cap(The(t))} can no longer reach the internet.`) }, undo: () => back(t),
    whatif: () => { if (t < 0) return tell('What if we block which computer?'); const i = W.iso.slice(); i[t] = true; tell('Let me try that on a copy.', false); ask(W.iso.slice(), W.cut.slice(), now => ask(i, W.cut.slice(), then => { const x = now[0].lose, y = then[0].lose; tell(`If we block ${The(t)}, the danger goes from ${pct(x)} to ${pct(y)}${net.hosts[t].people ? `, and ${net.hosts[t].people} people stop working` : ''}. ${x - y > .1 ? 'I think it is worth it.' : 'It would not help much.'}`) })) },
    next: () => mode === 'attack' ? tell('My guess is sealed until you move. That keeps it fair.') : G.bel.on < .5 ? tell('No attack is under way, so there is no next move to predict.') : tell(`Most likely the attacker will ${low(phrase(G.guess[0]))}, ${pct(G.guess[0].p)}. If not, I expect them to ${low(phrase(G.guess[1]))}.`),
    who: () => { const w = net.hosts.filter(h => G.bel.owned[h.id] > .5 && !W.iso[h.id]).sort((x, y) => G.bel.owned[y.id] - G.bel.owned[x.id]); if (w[0]) city.focus(w[0].id); tell(w.length ? `I believe the attacker controls ${w.map(h => The(h.id)).join(', ')}.` : 'I do not think the attacker controls any computer that is still connected.') },
    status: () => tell(over ? 'This attack is over. Start a new one when you are ready.' : G.bel.on > .5 ? `An attack is under way. ${suspect() >= 0 ? cap(The(suspect())) + ' worries me most. ' : ''}I expect the attacker to ${low(phrase(G.guess[0]))}.` : `All ${net.hosts.length} computers look normal. The chance of an attack is ${pct(G.bel.on)}.`),
    show: () => { city.focus(t); tell(describe(t)) }, score: () => { scoreDlg(); tell(`On real attack patterns I never trained on, the true next step was in my top three guesses ${pct((exam as any).unseen_incidents.jarvis.both3)} of the time. I am not always right.`) },
    pause: () => { if (run) $('bPlay').click(); tell('Paused.') }, play: () => { if (!run) $('bPlay').click(); tell('Carrying on.') }, new: () => { fresh(); opening() }, attack: () => { fresh('attack'); opening() }, defend: () => { fresh('defend'); opening() }, home: () => { city.home(); tell('Here is the whole company.') },
    unknown: () => tell('I did not understand that. Try: what comes next, why, or block the login server.'),
  }; D[a.do]()
}
$('ask').addEventListener('submit', e => { e.preventDefault(); const q = $<HTMLInputElement>('q'), v = q.value.trim(); if (v) hear(v); q.value = '' })
let rec: any = null; if (!canListen) $('mic').hidden = true
$('mic').onclick = () => { if (rec) { rec.stop(); return } hush(); rec = listen(t => { $<HTMLInputElement>('q').value = ''; hear(t) }, (s, t) => { if (s === 'part') $<HTMLInputElement>('q').value = t!; $('mic').classList.toggle('on', s === 'on' || s === 'part'); if (s === 'off' || s === 'refused') rec = null; if (s === 'refused') { tell('I cannot use the microphone here. Please type instead.', false); $('mic').hidden = true } }) }
// ── buttons ─────────────────────────────────────────────────
$('bPlay').onclick = () => { if (over) return; run = !run; if (run && card) { card = null; quietTill = W.t + 4 } $('bPlay').textContent = run ? 'Pause' : 'Resume'; paint() }
$('bSpeed').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; $('bSpeed').textContent = `Speed ${speed}×` }
$('bNew').onclick = () => { fresh(); opening() }; $('mDefend').onclick = () => { fresh('defend'); opening() }; $('mAttack').onclick = () => { fresh('attack'); opening() }
$('bVoice').onclick = () => { voice.on = !voice.on; $('bVoice').textContent = voice.on ? 'Voice on' : 'Voice off'; $('bVoice').ariaPressed = String(voice.on); if (!voice.on) hush() }
const opening = () => mode === 'attack' ? tell('You are the attacker now. Make your first move, and I will try to guess the rest.') : tell(`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}. ${net.hosts.length} computers, all quiet. I am watching.`)
$('go').onclick = () => { $('wake').classList.add('gone'); document.querySelector('main')!.classList.remove('asleep'); city.wake(); city.home(); run = true; $<HTMLInputElement>('q').tabIndex = 0; opening() }
addEventListener('keydown', e => { if (e.key === ' ' && !/INPUT|SELECT|BUTTON|TEXTAREA/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); $('bPlay').click() } })
// ── how good is it ──────────────────────────────────────────
const dlg = $<HTMLDialogElement>('dlg'), D = $('dbody')
function scoreDlg() {
  const per = (v: number) => Math.round(v * 100) + '%'
  const u = (exam as any).unseen_incidents, au = (exam as any).aurelia, d = duel as any, ex = (n: string, v: number, dim = false) => `<div class="ex ${dim ? 'dim' : ''}"><span>${n}</span><div class="t"><i style="width:${v * 100}%"></i></div><b>${per(v)}</b></div>`
  D.innerHTML = `<h2>The real next step is in JARVIS's top three ${per(u.jarvis.both3)} of the time</h2><p>That means the exact move and the exact computer, out of well over 100 possible pairs. Tested on ${u.predictions.toLocaleString()} moves, using step orders from real incidents and companies it never trained on.</p>${ex('JARVIS, top three', u.jarvis.both3)}${ex('Simple model, top three', u.simple.both3, true)}${ex('JARVIS, first guess', u.jarvis.both1)}${ex('Simple model, first guess', u.simple.both1, true)}
${d.attacks > 50 ? `<h3>Does listening to it save the data?</h3><p>${d.attacks} attacks, each played four ways. How often the attacker reached the precious data:</p>${ex('Nobody defends', d.lost.nobody, true)}${ex('Simple alarm that blocks the oddest computer', d.lost['simple alarm'], true)}${ex('Person approves JARVIS at once', d.lost.jarvis)}${ex('Person approves 3 minutes late', d.lost['jarvis, 3 min late'])}
  <p class="note">Wrong blocks (a computer the attacker did not control): ${per(d.wrong.jarvis)} of JARVIS's blocks, ${per(d.wrong['simple alarm'])} of the simple alarm's. JARVIS also stops more work: an average of ${Math.round(d.people_minutes.jarvis / 60)} working hours per attack, against ${Math.round(d.people_minutes['simple alarm'] / 60)}. On ${d.quiet_days} days with no attack, JARVIS blocked something on ${Math.round(d.quiet.jarvis * d.quiet_days)} and the simple alarm on ${Math.round(d.quiet['simple alarm'] * d.quiet_days)}. In this test the attacker gives up after being thrown out three times.</p>` : '<p class="note">A test of how often following JARVIS saves the data is still running.</p>'}
  <h3>The alarm</h3><p>It raised the alarm in ${per(u.warn.caught)} of attacks, usually ${u.warn.median_minutes} minutes after the first move. In ${per(u.warn.false_alarm_48min)} of quiet 48-minute stretches it raised a false one.</p>
  <h3>What this does not prove</h3><p>Every network, attack and minute of traffic here is simulated. The order of attack steps comes from 33 real incidents published by MITRE, but the traffic does not. It has not been tested on a real company's network, and real attackers may behave in ways it has never seen.</p><p class="note">Attack steps: MITRE Attack Flow (Apache 2.0). MITRE ATT&amp;CK® is a registered trademark of The MITRE Corporation. Problem: Smart India Hackathon 2026, SIH26153, National Technical Research Organisation.</p>`
  if (!dlg.open) dlg.showModal()
}
$('bScore').onclick = scoreDlg
// ── sees: your own drawing ──────────────────────────────────
const SAMPLE: [string, NType, number, number][] = [['Website', 'web', 90, 110], ['Email', 'gateway', 90, 330], ['Sales', 'desk', 300, 60], ['Office', 'desk', 300, 250], ['Shop system', 'app', 300, 420], ['Logins', 'identity', 520, 160], ['Files', 'files', 520, 350], ['Customer data', 'data', 730, 250]]
const LINES = [[0, 4], [1, 2], [1, 3], [2, 5], [3, 5], [3, 6], [4, 6], [5, 7], [4, 7], [5, 6]]
function drawDlg() {
  D.innerHTML = `<h2>Draw your company</h2><p>Draw a box for each computer and lines between them, or use a photo of a whiteboard sketch. JARVIS reads it and defends it, though it has never seen it before.</p><canvas id="sketch" width="860" height="500" aria-label="Drawing area"></canvas><div class="tools"><button id="kSample">Use an example</button><button id="kClear">Clear</button><label class="up">Use a photo<input type="file" id="kFile" accept="image/*"></label><button id="kRead" style="background:var(--warm);color:#1a2326;font-weight:700">Read my drawing</button></div><p id="kSay" class="note">The picture stays in this browser.</p><div id="kHosts"></div>`
  if (!dlg.open) dlg.showModal(); const c = $<HTMLCanvasElement>('sketch'), g = c.getContext('2d', { willReadFrequently: true })!; let names: string[] = [], kinds: NType[] = []
  const clear = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); names = []; $('kHosts').replaceChildren() }; clear(); g.lineCap = g.lineJoin = 'round'
  const at = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height] as const }; let on = false
  c.onpointerdown = e => { on = true; c.setPointerCapture(e.pointerId); g.strokeStyle = '#1b2427'; g.lineWidth = 4; g.beginPath(); g.moveTo(...at(e)) }; c.onpointermove = e => { if (on) { g.lineTo(...at(e)); g.stroke() } }; c.onpointerup = () => (on = false)
  $('kClear').onclick = clear; const jit = () => (Math.random() - .5) * 5
  $('kSample').onclick = () => { clear(); g.strokeStyle = '#1b2427'; g.lineWidth = 3.5; const w = 118, h = 62; for (const [a, b] of LINES) { const A = SAMPLE[a], B = SAMPLE[b]; g.beginPath(); g.moveTo(A[2], A[3]); g.quadraticCurveTo((A[2] + B[2]) / 2 + jit(), (A[3] + B[3]) / 2 + jit(), B[2], B[3]); g.stroke() } for (const [n, , x, y] of SAMPLE) { g.beginPath(); g.moveTo(x - w / 2 + jit(), y - h / 2 + jit()); g.lineTo(x + w / 2 + jit(), y - h / 2 + jit()); g.lineTo(x + w / 2 + jit(), y + h / 2 + jit()); g.lineTo(x - w / 2 + jit(), y + h / 2 + jit()); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.fillStyle = '#1b2427'; g.font = '16px "Schibsted Grotesk",sans-serif'; g.textAlign = 'center'; g.fillText(n, x, y + 5) } names = ['sample'] }
  $('kFile').onchange = async e => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; try { const b = await createImageBitmap(f, { imageOrientation: 'from-image' }); clear(); const k = Math.min(c.width / b.width, c.height / b.height); g.drawImage(b, (c.width - b.width * k) / 2, (c.height - b.height * k) / 2, b.width * k, b.height * k) } catch { $('kSay').textContent = 'That file could not be opened as a picture.' } }
  $('kRead').onclick = () => {
    const F: Found = read(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height), B = F.boxes; if (B.length < 4 || B.length > 28) { $('kSay').textContent = `I found ${B.length} boxes. I need between 4 and 28 closed boxes, joined by lines.`; return }
    g.lineWidth = 3; g.strokeStyle = '#0b8f6d'; B.forEach(b => g.strokeRect(b.x, b.y, b.w, b.h)); g.strokeStyle = '#1687c9'; F.links.forEach(([a, b]) => { g.beginPath(); g.moveTo(B[a].x + B[a].w / 2, B[a].y + B[a].h / 2); g.lineTo(B[b].x + B[b].w / 2, B[b].y + B[b].h / 2); g.stroke() })
    const deg = B.map((_, i) => F.links.filter(l => l.includes(i)).length), order = B.map((_, i) => i).sort((a, b) => B[a].x - B[b].x); kinds = B.map(() => 'desk' as NType); kinds[order[0]] = 'web'; kinds[order[order.length - 1]] = 'data'; const hub = order.slice(1, -1).sort((a, b) => deg[b] - deg[a])[0]; kinds[hub] = 'identity'
    const nm = B.map((_, i) => `Computer ${i + 1}`); if (names[0] === 'sample') SAMPLE.forEach(([n, t, x, y]) => { const i = B.findIndex(b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h); if (i >= 0) { nm[i] = n; kinds[i] = t } })
    $('kSay').textContent = `I can see ${B.length} computers and ${F.links.length} connections. I can't read handwriting, so please check the names and what each one is.`
    $('kHosts').innerHTML = `<div class="hosts">${order.map(i => `<div><input id="n${i}" value="${esc(nm[i])}" maxlength="24" aria-label="Name"><select id="k${i}" aria-label="Kind">${TYPES.map(t => `<option value="${t}" ${t === kinds[i] ? 'selected' : ''}>${KIND[t]}</option>`).join('')}</select></div>`).join('')}</div><div class="tools"><button id="kGo" style="background:var(--warm);color:#1a2326;font-weight:700">Build this city</button><button id="kBack">Go back to Aurelia Bank</button></div>`
    $('kBack').onclick = () => { net = aurelia(); city.load(net); dlg.close(); fresh('defend'); opening() }
    $('kGo').onclick = () => {
      const T = B.map((_, i) => $<HTMLSelectElement>('k' + i).value as NType); if (!T.includes('data')) { $('kSay').textContent = 'Please mark at least one computer as Precious data, so there is something to protect.'; return } if (!T.some(t => t === 'web' || t === 'gateway' || t === 'desk')) { $('kSay').textContent = 'Please mark a website, a way in for staff or a staff computer. An attack has to start somewhere.'; return }
      const hosts = B.map((b, i) => ({ id: i, name: $<HTMLInputElement>('n' + i).value.trim() || `Computer ${i + 1}`, type: T[i], people: T[i] === 'desk' ? 12 : T[i] === 'data' ? 0 : 30, weak: .5, value: VALUE[T[i]], x: ((b.x + b.w / 2) / F.w - .5) * 66, z: ((b.y + b.h / 2) / F.h - .5) * 46 }))
      const reach = hosts.map(() => hosts.map(() => false)); F.links.forEach(([a, b]) => { reach[a][b] = reach[b][a] = true }); net = { hosts, reach }; city.load(net); dlg.close(); fresh('defend'); tell(`I have read your drawing: ${hosts.length} computers and ${F.links.length} connections. I have never seen this company before. Watching it now.`)
    }; $('kHosts').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
}
$('bDraw').onclick = drawDlg; void wire
// ── hands ───────────────────────────────────────────────────
let hp: { x: number; y: number; size: number } | null = null, pinched = false, thumb = 0, handOn = false
$('bHand').onclick = async () => {
  if (handOn) return handsOff(''); $('bHand').textContent = 'Starting camera'; $('cam').hidden = false; $('camSay').textContent = 'Allow the camera to begin.'
  try { await hands.start($<HTMLVideoElement>('vid'), h => {
    const c = $('cursor'); if (!h) { c.hidden = true; hp = null; thumb = 0; return } const m = $('city').getBoundingClientRect(); c.hidden = false; c.style.left = h.x * m.width + 'px'; c.style.top = h.y * m.height + 'px'; c.className = h.pose === 'pinch' ? 'pinch' : ''
    if (h.pose === 'open' && hp) city.orbit((h.x - hp.x) * 3.2, (h.y - hp.y) * 1.8, Math.max(-.08, Math.min(.08, (hp.size - h.size) * 2.2)))
    if (h.pose === 'pinch' && !pinched) { const i = city.pickAt(h.x, h.y); if (i >= 0) city.onpick(i) } pinched = h.pose === 'pinch'
    if (h.pose === 'thumb' && card) { if (!thumb) thumb = performance.now(); const q = (performance.now() - thumb) / 1400; $('camSay').textContent = `Approving ${Math.min(100, Math.round(q * 100))}%`; if (q >= 1) { thumb = 0; yes() } } else { thumb = 0; $('camSay').textContent = card ? 'Hold a thumbs up to approve' : 'Open hand turns the city, pinch picks a building' }
    hp = h.pose === 'open' ? h : null }); handOn = true; $('bHand').textContent = 'Stop hand control'; $('camSay').textContent = 'Open hand turns the city, pinch picks a building' }
  catch (e: any) { handsOff(e?.name === 'NotAllowedError' ? 'The camera is not available here, so please use your mouse or touch.' : e?.name === 'NotFoundError' ? 'I could not find a camera on this device.' : 'Hand control could not start here, so please use your mouse or touch.') }
}
function handsOff(msg: string) { hands.stop(); handOn = false; $('cam').hidden = true; $('cursor').hidden = true; $('bHand').textContent = 'Hand control'; if (msg) tell(msg, false) }
// ── start ───────────────────────────────────────────────────
const fit = () => { const w = innerWidth; w > 860 ? city.room(362, 60) : city.room(0, innerHeight * .4) }; addEventListener('resize', fit); fit()
city.load(net); fresh(); run = false; requestAnimationFrame(loop); void auto
Object.assign(window, { __j: { city, hear, get W() { return W }, get G() { return G }, strike, tick, get card() { return card }, get over() { return over }, get busy() { return busy }, read } })
