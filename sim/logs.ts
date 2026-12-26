// Reads real network records and turns them into what the brain understands: one line of signals per computer per minute.
// Accepts Zeek logs (JSON or tab-separated), flow tables in CSV (CICFlowMeter, NetFlow/Argus and similar) and packet captures (pcap, pcapng).
import { type Net, type NType, VALUE, allowed } from './net.ts'
import { SIGNALS, S, type Minute, type Flow } from './attack.ts'

export interface Conn { t: number; s: string; d: string; sp?: number; port: number; udp: boolean; dur: number; up: number; down: number; state: 'ok' | 'open' | 'refused' | 'half' }
export interface Extra { t: number; s: string; d: string; kind: 'ticket' | 'badlogin' | 'remote' | 'write' | 'lookup' }
export interface Records { conns: Conn[]; extra: Extra[]; names: Map<string, string>; skipped: number; kind: string; seen: Set<string>; /** outside addresses that somebody looked up by name first */ named: Set<string>; lookups: number; late: { t: number; s: string; me: string; kind: 'ticket' | 'badlogin' | 'service' }[] }
export const empty = (): Records => ({ conns: [], extra: [], names: new Map(), skipped: 0, kind: '', seen: new Set(), named: new Set(), lookups: 0, late: [] })

const num = (v: unknown) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0 }
const isIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || (/^[0-9a-f:]+$/i.test(s) && s.includes(':'))
const zeekState = (s: string): Conn['state'] => (s === 'S0' || s === 'SH' ? 'half' : s === 'REJ' || s === 'RSTRH' || s === 'RSTOS0' ? 'refused' : s === 'S1' || s === 'OTH' ? 'open' : 'ok')

/** One Zeek record, whichever way it was written. */
function zeek(r: Record<string, any>, path: string, out: Records) {
  const g = (k: string) => r['id.' + k] ?? r['id_' + k], s = String(g('orig_h') ?? ''), d = String(g('resp_h') ?? ''); let t = r.ts
  if (typeof t === 'string') t = /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : Date.parse(t) / 1000
  if (!Number.isFinite(t) || !isIp(s) || !isIp(d)) { out.skipped++; return }
  const yes = (v: unknown) => v === true || v === 'T' || v === 'true', no = (v: unknown) => v === false || v === 'F' || v === 'false'
  if (path === 'conn') out.conns.push({ t, s, d, sp: num(g('orig_p')), port: num(g('resp_p')), udp: r.proto === 'udp', dur: num(r.duration), up: Math.max(num(r.orig_bytes), 0), down: Math.max(num(r.resp_bytes), 0), state: zeekState(String(r.conn_state ?? 'SF')) })
  else if (path === 'kerberos') { if (r.request_type) out.extra.push({ t, s, d, kind: no(r.success) && !/PREAUTH_REQUIRED/.test(String(r.error_msg)) ? 'badlogin' : 'ticket' }); const c = String(r.client ?? '').match(/^([\w-]+)\$/); if (c) out.names.set(s, c[1].toUpperCase()) }
  else if (path === 'ntlm') { if (no(r.success)) out.extra.push({ t, s, d, kind: 'badlogin' }); if (r.hostname && r.hostname !== '-') out.names.set(s, String(r.hostname).toUpperCase()) }
  else if (path === 'ssh') { if (no(r.auth_success)) out.extra.push({ t, s, d, kind: 'badlogin' }) }
  else if (path === 'dce_rpc') { if (/svcctl|atsvc|ITaskScheduler|IWbem|IRemote/i.test(String(r.endpoint))) out.extra.push({ t, s, d, kind: 'remote' }); else if (/samr|lsarpc|srvsvc|wkssvc/i.test(String(r.endpoint)) && /Enum|Lookup|GetGroups|GetMembers/i.test(String(r.operation))) out.extra.push({ t, s, d, kind: 'lookup' }) }
  else if (path === 'smb_files') { if (/WRITE|RENAME|DELETE/.test(String(r.action))) out.extra.push({ t, s, d, kind: 'write' }) }
  else if (path === 'smb_mapping') { const m = String(r.path ?? '').match(/^\\\\([\w-]+)/); if (m && !isIp(m[1])) out.names.set(d, m[1].toUpperCase()) }
  else if (path === 'dns') { const q = String(r.query ?? ''), a = Array.isArray(r.answers) ? r.answers : String(r.answers ?? '').split(','); if (q) out.lookups++; for (const x of a) if (isIp(String(x).trim())) out.named.add(String(x).trim()); for (const x of a) if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x) && /^[a-z0-9-]+(\.|$)/i.test(q)) out.names.set(x, q.split('.')[0].toUpperCase()) }
}
/** Windows event logs: Sysmon network connections, failed and successful logins, ticket requests and new services. */
function windows(r: Record<string, any>, out: Records) {
  const w = r.winlog ?? r, e = +(r.EventID ?? r.event_id ?? w.event_id ?? r.event?.code ?? 0), D = w.event_data ?? r.event_data ?? r, src = String(r.SourceName ?? r.source_name ?? w.provider_name ?? r.Channel ?? ''), sys = /sysmon/i.test(src)
  if (!e) return false; const when = D.UtcTime ? String(D.UtcTime).replace(' ', 'T') + 'Z' : r['@timestamp'] ?? r.EventTime ?? r.TimeCreated, t = Date.parse(String(when)) / 1000, ip = (v: unknown) => String(v ?? '').replace(/^::ffff:/, '')
  const me = String(r.Hostname ?? w.computer_name ?? r.computer_name ?? '').split('.')[0].toUpperCase()
  if (sys && e === 3) {
    let s = ip(D.SourceIp), d = ip(D.DestinationIp), dp = num(D.DestinationPort); const sp = num(D.SourcePort); if (!isIp(s) || !isIp(d) || !Number.isFinite(t)) { out.skipped++; return true }
    const out1 = String(D.Initiated) === 'true'; if (me && out1) out.names.set(s, me)
    if (sp < 1024 && dp > 1024) { [s, d] = [d, s]; dp = sp }
    const key = `${s}>${d}:${dp}:${Math.round(t / 2)}`; if (out.seen.has(key)) return true; out.seen.add(key); out.conns.push({ t, s, d, port: dp, udp: D.Protocol === 'udp', dur: 0, up: 0, down: 0, state: 'ok' }); return true
  }
  if (!Number.isFinite(t)) return true
  if (sys && e === 22) { out.lookups++; for (const x of String(D.QueryResults ?? '').split(/[;,\s]+/)) { const a = ip(x); if (isIp(a)) out.named.add(a) } return true }
  if (sys) return true
  const from = ip(D.IpAddress ?? D.SourceAddress), at = me || '?'
  if (e === 4625 || (e === 4771 && !/^0x19$/i.test(String(D.Status)))) out.late.push({ t, s: isIp(from) ? from : '', me: at, kind: 'badlogin' }); else if ((e === 4768 || e === 4769) && isIp(from)) out.late.push({ t, s: from, me: at, kind: /^0x0$/i.test(String(D.Status ?? '0x0')) ? 'ticket' : 'badlogin' }); else if (e === 7045 || e === 4697) out.late.push({ t, s: '', me: at, kind: 'service' })
  return true
}
const WANTED = new Set(['3', '22', '4625', '4768', '4769', '4771', '7045', '4697'])          // everything else in a Windows log says nothing about the network
const guessPath = (name: string, r: Record<string, any>) => String(r['@stream'] ?? r._path ?? '') || (name.match(/(conn|kerberos|ntlm|ssh|dce_rpc|smb_files|smb_mapping|dns)[^/]*$/)?.[1] ?? ('conn_state' in r ? 'conn' : ''))

/** A split that respects quotes. */
const cells = (l: string, sep: string) => { if (!l.includes('"')) return l.split(sep); const o: string[] = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { o.push(c); c = '' } else c += ch } o.push(c); return o }
const COL: [string, RegExp][] = [['s', /^(src|source|orig)[ _.]?(ip|addr|address|h)?$|^srcaddr$|^sa$|^ipv4_src_addr$|^id\.orig_h$/i], ['d', /^(dst|dest|destination|resp)[ _.]?(ip|addr|address|h)?$|^dstaddr$|^da$|^ipv4_dst_addr$|^id\.resp_h$/i], ['port', /^(dst|dest|destination|resp)[ _.]?(port|p)$|^dport$|^dp$|^l4_dst_port$/i],
  ['t', /^(ts|timestamp|time|start[ _]?time|first[ _]?seen|date[ _]?first[ _]?seen|stime|flow_start.*)$/i], ['dur', /^(flow[ _]?)?(dur|duration)(_ms|_milliseconds)?$|^td$|^flow_duration_milliseconds$/i], ['proto', /^(proto|protocol|pr)$/i], ['state', /^(state|conn_state|connection_state)$/i],
  ['up', /^(src[ _]?bytes|sbytes|orig_bytes|in_bytes|ibyt|bytes_sent|tot(al)?[ _]?len(gth)?[ _]?(of[ _])?fwd[ _]?(pkts|packets?))$/i], ['down', /^(dst[ _]?bytes|dbytes|resp_bytes|out_bytes|obyt|bytes_received|tot(al)?[ _]?len(gth)?[ _]?(of[ _])?bwd[ _]?(pkts|packets?))$/i], ['all', /^(tot(al)?[ _]?bytes|bytes)$/i]]
function when(v: string): number {
  if (/^\d{9,}(\.\d+)?$/.test(v)) { const n = +v; return n > 1e14 ? n / 1e6 : n > 1e11 ? n / 1e3 : n }
  let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i)       // day first, as CICFlowMeter writes it
  if (m) { const pm = m[7]?.toUpperCase(), h = (+m[4] % (pm ? 12 : 24)) + (pm === 'PM' ? 12 : 0), [dd, mm] = +m[2] > 12 ? [+m[2], +m[1]] : [+m[1], +m[2]]; return Date.UTC(+m[3], mm - 1, dd, h, +m[5], +(m[6] ?? 0)) / 1000 }
  m = v.match(/^(\d{4})[/-](\d{2})[/-](\d{2})[T ](\d{2}):(\d{2}):(\d{2})(\.\d+)?/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 + +(m[7] ?? 0) : NaN
}
/** Reads text a line at a time, so a big file never has to be held as a table. */
export class TextReader {
  out: Records; name: string; private rest = ''; private tsv: string[] | null = null; private path = ''; private csv: { i: Record<string, number>; sep: string; ms: number; day: boolean } | null = null; private seen = 0
  constructor(name: string, out: Records) { this.name = name; this.out = out }
  push(chunk: string) { const L = (this.rest + chunk).split('\n'); this.rest = L.pop()!; for (const l of L) this.line(l.endsWith('\r') ? l.slice(0, -1) : l) }
  end() { if (this.rest) this.line(this.rest); this.rest = '' }
  private line(l: string) {
    if (!l) return; const o = this.out
    if (l[0] === '{') { const e = /"(?:EventID|event_id)": ?"?(\d+)/.exec(l); if (e && !WANTED.has(e[1])) { o.kind ||= 'Windows event logs'; return } try { const r = JSON.parse(l); if (!('ts' in r) && windows(r, o)) { o.kind ||= 'Windows event logs'; return } const p = guessPath(this.name, r); o.kind ||= 'Zeek logs'; zeek(r, p, o) } catch { o.skipped++ } return }
    if (l[0] === '#') { if (l.startsWith('#fields')) this.tsv = l.split('\t').slice(1); if (l.startsWith('#path')) this.path = l.split('\t')[1]; o.kind ||= 'Zeek logs'; return }
    if (this.tsv) { const v = l.split('\t'), r: Record<string, any> = {}; this.tsv.forEach((k, i) => { if (v[i] !== '-' && v[i] !== '(empty)') r[k] = v[i] }); zeek(r, this.path || guessPath(this.name, r), o); return }
    if (!this.csv) {
      if (this.seen++ > 20) return
      const sep = [',', ';', '\t', '|'].sort((a, b) => l.split(b).length - l.split(a).length)[0], h = cells(l, sep).map(x => x.trim().replace(/^\ufeff/, '')), i: Record<string, number> = {}
      for (const [k, re] of COL) { const q = h.findIndex(x => re.test(x)); if (q >= 0) i[k] = q }
      if (i.s !== undefined && i.d !== undefined && i.t !== undefined) { const dn = h[i.dur] ?? ''; this.csv = { i, sep, ms: /^flow duration$/i.test(dn) ? 1e-6 : /ms|milli/i.test(dn) ? 1e-3 : 1, day: true }; o.kind ||= 'Flow table' }
      return
    }
    const { i, sep, ms } = this.csv, v = cells(l, sep), s = (v[i.s] ?? '').trim(), d = (v[i.d] ?? '').trim(), t = when((v[i.t] ?? '').trim()); if (!isIp(s) || !isIp(d) || !Number.isFinite(t)) { o.skipped++; return }
    const up = num(v[i.up]), all = num(v[i.all]), st = (v[i.state] ?? '').trim(), pr = (v[i.proto] ?? '').trim().toLowerCase(), dp = (v[i.port] ?? '').trim(), port = dp.startsWith('0x') ? parseInt(dp, 16) : num(dp)
    let state: Conn['state'] = st ? (/^[A-Z][A-Z0-9]{0,6}$/.test(st) && !st.includes('_') ? zeekState(st) : /^S_(RA|R)?$/.test(st) ? (st === 'S_' ? 'half' : 'refused') : /^S_RA/.test(st) ? 'refused' : 'ok') : 'ok'
    if (/^(INT|REQ)$/.test(st)) state = 'half'
    o.conns.push({ t, s, d, port, udp: pr === 'udp' || pr === '17', dur: num(v[i.dur]) * ms, up, down: i.down !== undefined ? num(v[i.down]) : Math.max(0, all - up), state })
  }
}
/** Rebuilds conversations from raw packets. Only headers are looked at, never the contents. */
export function packets(buf: ArrayBuffer, out: Records) {
  const D = new DataView(buf), B = buf.byteLength, live = new Map<string, Conn & { last: number; syn: boolean; ack: boolean; rst: boolean }>(); out.kind ||= 'Packet capture'
  const packet = (o: number, len: number, t: number, link: number) => {
    let p = o; const end = Math.min(o + len, B); if (link === 1) { if (len < 14) return; let e = D.getUint16(p + 12); p += 14; while (e === 0x8100 || e === 0x88a8) { e = D.getUint16(p + 2); p += 4 } if (e !== 0x0800) return } else if (link === 113) p += 16; else if (link === 276) p += 20; else if (link === 0) p += 4; else if (link !== 101 && link !== 228) return
    if (p + 20 > end || D.getUint8(p) >> 4 !== 4) return
    const ih = (D.getUint8(p) & 15) * 4, total = D.getUint16(p + 2), pr = D.getUint8(p + 9), ip = (q: number) => [0, 1, 2, 3].map(k => D.getUint8(q + k)).join('.'), a = ip(p + 12), b = ip(p + 16), q = p + ih; if ((pr !== 6 && pr !== 17) || q + 8 > end || D.getUint16(p + 6) & 0x1fff) return
    const sp = D.getUint16(q), dp = D.getUint16(q + 2), fl = pr === 6 && q + 14 <= end ? D.getUint8(q + 13) : 0, size = Math.max(0, total - ih - (pr === 6 && q + 13 <= end ? (D.getUint8(q + 12) >> 4) * 4 : 8)), k1 = `${pr}${a}:${sp}>${b}:${dp}`, k2 = `${pr}${b}:${dp}>${a}:${sp}`; let c = live.get(k1), back = false; if (!c && (c = live.get(k2))) back = true
    if (c && (t - c.last > 300 || ((fl & 0x12) === 2 && c.syn && t - c.t > 5 && !back))) { close(c); live.delete(back ? k2 : k1); c = undefined; back = false }
    if (!c) { const flip = !(fl & 2) && sp < 1024 && dp >= 1024; c = { t, s: flip ? b : a, d: flip ? a : b, port: flip ? sp : dp, udp: pr === 17, dur: 0, up: 0, down: 0, state: 'ok', last: t, syn: false, ack: false, rst: false }; live.set(flip ? k2 : k1, c); back = flip }
    c.last = t; if (back) { c.down += size; if (fl & 0x10 && !(fl & 4)) c.ack = true; if (fl & 4) c.rst = true } else { c.up += size; if ((fl & 0x12) === 2) c.syn = true }
  }
  const close = (c: any) => { c.dur = c.last - c.t; c.state = !c.udp && c.syn && !c.ack ? (c.rst ? 'refused' : 'half') : 'ok'; out.conns.push(c) }
  const magic = B > 24 ? D.getUint32(0) : 0
  if ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(magic)) { const le = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1, div = magic === 0xa1b23c4d || magic === 0x4d3cb2a1 ? 1e9 : 1e6, link = D.getUint32(20, le); for (let o = 24; o + 16 <= B;) { const n = D.getUint32(o + 8, le); if (n > 262144) break; packet(o + 16, n, D.getUint32(o, le) + D.getUint32(o + 4, le) / div, link); o += 16 + n } }
  else if (magic === 0x0a0d0d0a) { let le = true; let ifs: { link: number; res: number }[] = []; for (let o = 0; o + 12 <= B;) { const ty = D.getUint32(o, le); if (ty === 0x0a0d0d0a || D.getUint32(o) === 0x0a0d0d0a) { le = D.getUint32(o + 8) === 0x4d3c2b1a; ifs = [] } const n = D.getUint32(o + 4, le); if (n < 12 || o + n > B) break
    if (ty === 1) { let res = 1e-6; for (let q = o + 16; q + 4 <= o + n - 4;) { const c = D.getUint16(q, le), l = D.getUint16(q + 2, le); if (!c) break; if (c === 9) { const v = D.getUint8(q + 4); res = v & 128 ? 2 ** -(v & 127) : 10 ** -v } q += 4 + Math.ceil(l / 4) * 4 } ifs.push({ link: D.getUint16(o + 8, le), res }) }
    if (ty === 6) { const f = ifs[D.getUint32(o + 8, le)]; if (f) packet(o + 28, D.getUint32(o + 20, le), (D.getUint32(o + 12, le) * 4294967296 + D.getUint32(o + 16, le)) * f.res, f.link) } o += n } }
  else throw new Error('This is not a packet capture I can read.')
  live.forEach(close)
}

// ── from records to a company ───────────────────────────────
const private4 = (s: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(s)
const skip = (s: string) => /^(22[4-9]|23\d|255|0|127|169\.254)\b/.test(s) || /\.255$/.test(s) || s.includes(':')
const REMOTE = new Set([22, 23, 3389, 5900, 5985, 5986]), DBS = new Set([1433, 1521, 3306, 5432, 6379, 9042, 9200, 27017]), QUIET = new Set([53, 123, 137, 138, 1900, 5353, 5355, 67, 68])
/** The address block that belongs to the company: the private range that starts most conversations. */
export function homeRange(c: Conn[]) {
  const n = new Map<string, Set<string>>(), hits = new Map<string, number>(); for (const x of c) { if (!private4(x.s) || skip(x.s)) continue; const k = x.s.startsWith('10.') ? '10.' : x.s.split('.').slice(0, 2).join('.') + '.'; (n.get(k) ?? n.set(k, new Set()).get(k)!).add(x.s); hits.set(k, (hits.get(k) ?? 0) + 1) }
  return [...n.keys()].sort((a, b) => n.get(b)!.size * 1e6 + hits.get(b)! - n.get(a)!.size * 1e6 - hits.get(a)!)[0] ?? ''
}
export interface Case { net: Net; ips: string[]; minutes: Minute[]; t0: number; home: string; left: number; conns: number; /** other stretches of activity in the same files, days apart */ sessions: { from: number; to: number; conns: number }[] }
export function build(rec: Records, home = homeRange(rec.conns), most = 40, session = -1): Case {
  if (rec.late.length) { const by = new Map([...rec.names].map(([ip, n]) => [n, ip])); for (const e of rec.late.splice(0)) { const d = by.get(e.me); if (!d) continue; if (e.kind === 'service') rec.extra.push({ t: e.t, s: d, d, kind: 'write' }); else rec.extra.push({ t: e.t, s: e.s || d, d, kind: e.kind }) } }
  const isIn = (s: string) => (home ? s.startsWith(home) : private4(s)) && !skip(s), twice = new Map<string, number>()
  let C = rec.conns.filter(c => !(skip(c.d) || skip(c.s)) && (isIn(c.s) || isIn(c.d))).sort((a, b) => a.t - b.t)
  C = C.filter(c => { if (!c.sp) return true; const k = `${c.s}:${c.sp}>${c.d}:${c.port}`, was = twice.get(k); twice.set(k, c.t); return was === undefined || c.t - was > 3 })          // two sensors often record the same conversation
  if (!C.length) throw new Error('I could not find any computers in that file.')
  // Files often hold several stretches of activity with days of silence between them. Look at one at a time: the busiest, unless told otherwise.
  const parts: Conn[][] = [[]]; C.forEach((c, i) => { if (i && c.t - C[i - 1].t > 7200) parts.push([]); parts[parts.length - 1].push(c) }); const sessions = parts.map(p => ({ from: p[0].t, to: p[p.length - 1].t, conns: p.length })); C = parts[session >= 0 ? session : parts.indexOf(parts.reduce((a, b) => (b.length > a.length ? b : a)))]
  const act = new Map<string, number>(), serves = new Map<string, Map<number, Set<string>>>(); for (const c of C) { for (const h of [c.s, c.d]) if (isIn(h)) act.set(h, (act.get(h) ?? 0) + 1); if (isIn(c.d) && c.state !== 'half' && c.state !== 'refused') { const m = serves.get(c.d) ?? serves.set(c.d, new Map()).get(c.d)!; (m.get(c.port) ?? m.set(c.port, new Set()).get(c.port)!).add(isIn(c.s) ? c.s : 'outside') } }
  const alive = [...act.keys()].filter(h => serves.has(h) || C.some(c => c.s === h)), ips = alive.sort((a, b) => act.get(b)! - act.get(a)!).slice(0, most), at = new Map(ips.map((h, i) => [h, i])), t0 = Math.floor(C[0].t / 60) * 60
  const users = (h: string, ...p: number[]) => { const o = new Set<string>(); for (const q of p) serves.get(h)?.get(q)?.forEach(x => o.add(x)); return o }
  const role = (h: string): NType => {
    if (users(h, 88, 389, 636).size > 0 && users(h, 88).size > 0 || users(h, 389).size > 1) return 'identity'
    if (users(h, ...DBS).size) return 'data'; if (users(h, 25, 465, 587, 993, 1194, 1723).has('outside')) return 'gateway'; if (users(h, 80, 443, 8080, 8443).has('outside')) return 'web'
    if (users(h, 445, 2049, 139).size >= 3) return 'files'; if (users(h, 80, 443, 8080, 8443, 3000, 5000, 8000).size >= 2) return 'app'; return 'desk'
  }
  const count: Record<string, number> = {}, LBL: Record<NType, string> = { web: 'Website', gateway: 'Mail or remote access', desk: 'Computer', app: 'Business system', files: 'File server', identity: 'Login server', admin: 'IT room', data: 'Database', backup: 'Backups' }
  const hosts = ips.map((h, id) => { const type = role(h); count[type] = (count[type] ?? 0) + 1; return { id, type, name: rec.names.get(h) ?? `${LBL[type]} ${h.split('.').slice(-2).join('.')}`, people: type === 'desk' ? 1 : Math.max(0, new Set([...(serves.get(h)?.values() ?? [])].flatMap(s => [...s])).size), weak: .5, value: VALUE[type], x: 0, z: 0 } })
  const reach = hosts.map(a => hosts.map(b => a.id !== b.id && (allowed(a.type, b.type) || a.type === 'desk')))
  for (const c of C) { const a = at.get(c.s), b = at.get(c.d); if (a !== undefined && b !== undefined && a !== b && c.state === 'ok') reach[a][b] = true }
  place(hosts); return { net: { hosts, reach }, ips, minutes: signals(C, rec, at, hosts.map(h => h.type), isIn, t0), t0, home, left: alive.length - ips.length, conns: C.length, sessions }
}
/** Puts each kind of computer in its own district. */
export function place(hosts: Net['hosts']) {
  if (hosts.length <= 9) { const mid = hosts.filter(h => h.type !== 'desk'), L = hosts.filter(h => h.type === 'desk'), half = Math.ceil(L.length / 2), row = [...L.slice(0, half), ...mid, ...L.slice(half)], gap = Math.min(17, 78 / row.length); row.forEach((h, i) => { h.x = (i - (row.length - 1) / 2) * gap; h.z = h.type === 'desk' ? (i % 2 ? 9 : 3) : -8 }); return }
  const Z: Record<NType, [number, number, number]> = { web: [-29, -6, 7], gateway: [-29, 8, 7], desk: [-8, 15, 6.5], app: [-6, -13, 6.5], files: [9, -9, 7], identity: [8, 1, 7], admin: [20, 14, 7], data: [28, -3, 7], backup: [26, 14, 7] }
  for (const ty in Z) { const L = hosts.filter(h => h.type === ty), [cx, cz, gap] = Z[ty as NType], per = Math.max(3, Math.ceil(Math.sqrt(L.length * 2.2))); L.forEach((h, k) => { const row = Math.floor(k / per), inRow = Math.min(per, L.length - row * per); h.x = cx + (k % per - (inRow - 1) / 2) * gap; h.z = cz + (cz >= 0 ? 1 : -1) * row * gap }) }
}
function signals(C: Conn[], rec: Records, at: Map<string, number>, type: NType[], isIn: (s: string) => boolean, t0: number): Minute[] {
  const X = rec.extra, users = new Map<string, Set<string>>(); for (const c of C) if (isIn(c.s) && !isIn(c.d)) (users.get(c.d) ?? users.set(c.d, new Set()).get(c.d)!).add(c.s)
  // A steady line to the outside is ordinary when the address was looked up by name or many computers use it, and strange when it was not.
  const odd = (d: string) => (rec.lookups ? (rec.named.has(d) ? .35 : 1) : .7) * ((users.get(d)?.size ?? 0) >= 3 && users.get(d)!.size > at.size * .3 ? .4 : 1)
  // Many computers sending to one over the remote-management port is log collection, not an attacker spreading: an attacker goes from one to many.
  const fans = new Map<string, Set<string>>(); for (const c of C) if ((c.port === 5985 || c.port === 5986) && at.has(c.s) && at.has(c.d)) (fans.get(c.d) ?? fans.set(c.d, new Set()).get(c.d)!).add(c.s)
  const collector = (d: string, p: number) => (p === 5985 || p === 5986) && (fans.get(d)?.size ?? 0) >= 3
  const T = Math.min(60 * 24, Math.floor((C[C.length - 1].t - t0) / 60) + 1), n = at.size, out: Minute[] = []
  const by: Conn[][] = Array.from({ length: T }, () => []), ex: Extra[][] = Array.from({ length: T }, () => []); for (const c of C) { const m = Math.floor((c.t - t0) / 60); if (m >= 0 && m < T) by[m].push(c) } for (const e of X) { const m = Math.floor((e.t - t0) / 60); if (m >= 0 && m < T) ex[m].push(e) }
  const MB = Array.from({ length: T }, () => new Float64Array(n * 3))              // up to the internet, sent inside, received inside: spread over the life of each conversation
  for (const c of C) { const a = at.get(c.s), b = at.get(c.d), m0 = Math.floor((c.t - t0) / 60), m1 = Math.min(T - 1, Math.floor((c.t + c.dur - t0) / 60)), k = 1e-6 / (m1 - m0 + 1); if (m0 < 0) continue; for (let m = m0; m <= m1; m++) { if (a !== undefined && !isIn(c.d)) MB[m][a * 3] += c.up * k; else if (b !== undefined && !isIn(c.s)) MB[m][b * 3] += c.down * k; else { if (a !== undefined) { MB[m][a * 3 + 1] += c.up * k; MB[m][a * 3 + 2] += c.down * k } if (b !== undefined) { MB[m][b * 3 + 1] += c.down * k; MB[m][b * 3 + 2] += c.up * k } } } }
  const known = Array.from({ length: n }, () => new Set<string>()), calls = new Map<string, number[]>(), lines: { a: number; from: number; to: number; v: number }[] = []
  for (let m = 0; m < T; m++) {
    const x = Array.from({ length: n }, () => new Float32Array(SIGNALS.length)), peers = x.map(() => new Set<number>()), ports = x.map(() => new Set<number>()), adm = new Map<number, number>(), admin: Minute['admin'] = [], F = new Map<string, Flow>(), beat = new Set<string>()
    const flow = (s: number, t: number, kind: Flow['kind'], k: number) => { const q = `${s},${t},${kind}`, f = F.get(q); if (f) f.n += k; else F.set(q, { s, t, kind, n: k }) }
    for (const c of by[m]) {
      const a = at.get(c.s), b = at.get(c.d), bad = c.state === 'half' || c.state === 'refused'
      if (a !== undefined && b !== undefined) { if (!QUIET.has(c.port)) { peers[a].add(b); ports[a].add(c.port > 49151 ? 49152 : c.port) } if (bad) x[a][S.refused]++; const remote = !bad && !collector(c.d, c.port) && (REMOTE.has(c.port) || ((c.port === 445 || c.port === 135) && type[b] === 'desk')); if (remote) adm.set(a * 1000 + b, (adm.get(a * 1000 + b) ?? 0) + 1); if (!X.length && c.port === 88) x[a][S.tickets]++; flow(a, b, remote ? 'admin' : c.up + c.down > 2e5 ? 'data' : 'normal', 1) }
      else if (a !== undefined && !isIn(c.d) && !QUIET.has(c.port)) { if (!known[a].has(c.d)) { known[a].add(c.d); x[a][S.newplace]++ } const k = `${a}>${c.d}:${c.port}`; const L = calls.get(k) ?? calls.set(k, []).get(k)!; L.push(c.t); if (L.length > 60) L.shift(); beat.add(k); if (c.dur > 240 && !bad) lines.push({ a, from: m, to: m + Math.floor(c.dur / 60), v: .85 * odd(c.d) }); flow(a, -1, 'normal', 1) }
      else if (b !== undefined && !isIn(c.s)) { x[b][S.knocks]++; if (bad) x[b][S.halfopen]++; if (!bad && REMOTE.has(c.port) && c.up < 4000) x[b][S.badlogins] += .5; flow(-1, b, 'normal', 1) }
    }
    for (const e of ex[m]) { const a = at.get(e.s), b = at.get(e.d); if (a !== undefined) { if (e.kind === 'ticket') x[a][S.tickets]++; if (e.kind === 'badlogin') x[a][S.badlogins]++; if (e.kind === 'lookup') x[a][S.ports] += .5 } if (b !== undefined && e.kind === 'write') x[b][S.rewrites]++; if (a !== undefined && b !== undefined && e.kind === 'remote') adm.set(a * 1000 + b, (adm.get(a * 1000 + b) ?? 0) + 1) }
    adm.forEach((k, q) => { const a = Math.floor(q / 1000), b = q % 1000, v = Math.min(6, 1 + Math.log2(k)); admin.push([a, b, v]); x[a][S.adminout] += v; x[b][S.adminin] += v })
    beat.forEach(k => { const L = calls.get(k)!.filter(t => t > t0 + (m - 14) * 60); if (L.length < 6) return; const g = L.slice(1).map((t, i) => t - L[i]), mean = g.reduce((p, q) => p + q) / g.length, sd = Math.sqrt(g.reduce((p, q) => p + (q - mean) ** 2, 0) / g.length); const a = +k.split('>')[0], span = (L[L.length - 1] - L[0]) / 60; if (span >= 2) x[a][S.rhythm] = Math.max(x[a][S.rhythm], odd(k.split('>')[1].split(':')[0]) * Math.min(1, 1 / (1 + .3 * sd / Math.max(mean, .5)))) })
    for (const l of lines) if (m - l.from >= 4 && m <= l.to) x[l.a][S.rhythm] = Math.max(x[l.a][S.rhythm], l.v)       // a line held open to the outside for minutes
    for (let i = 0; i < n; i++) { x[i][S.peers] = peers[i].size; x[i][S.ports] += ports[i].size; x[i][S.internet] = MB[m][i * 3]; x[i][S.dataout] = MB[m][i * 3 + 1]; x[i][S.datain] = MB[m][i * 3 + 2] }
    out.push({ x, admin, flows: [...F.values()] })
  }
  return out
}
