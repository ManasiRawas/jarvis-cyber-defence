// The company network: buildings (computers) and which of them may talk to each other.
export const TYPES = ['web', 'gateway', 'desk', 'app', 'files', 'identity', 'admin', 'data', 'backup'] as const
export type NType = (typeof TYPES)[number]
export interface Host { id: number; name: string; type: NType; people: number; weak: number; value: number; x: number; z: number }
export interface Net { hosts: Host[]; reach: boolean[][] }

export function rng(seed: number) {
  let a = seed >>> 0
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return Object.assign(r, {
    int: (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1)),
    pick: <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)],
    norm: () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r()),
    pois: (l: number) => { let k = 0, p = Math.exp(-l), s = p, u = r(); while (u > s && k < 60) { k++; p *= l / k; s += p } return k },
    weighted: (w: number[]) => { let s = 0; for (const x of w) s += x; let u = r() * s; for (let i = 0; i < w.length; i++) { u -= w[i]; if (u <= 0) return i } return w.length - 1 },
  })
}
export type Rng = ReturnType<typeof rng>

export const VALUE: Record<NType, number> = { web: .3, gateway: .3, desk: .1, app: .45, files: .6, identity: .85, admin: .7, data: 1, backup: .75 }
const MAY: Record<NType, NType[]> = {
  web: ['app', 'files'], gateway: ['desk', 'app', 'identity'], desk: ['desk', 'files', 'app', 'identity', 'gateway'],
  app: ['app', 'data', 'files', 'identity'], files: ['identity', 'backup', 'app'], identity: ['desk', 'app', 'files', 'admin', 'data', 'backup', 'gateway'],
  admin: ['web', 'gateway', 'desk', 'app', 'files', 'identity', 'data', 'backup'], data: ['backup', 'app'], backup: ['files', 'data'],
}
export const facing = (h: Host) => h.type === 'web' || h.type === 'gateway'
export const allowed = (a: NType, b: NType) => MAY[a].includes(b)

/** Rules decide most links; a few are missing or left open by mistake, as in real companies. */
export function wire(hosts: Host[], r: Rng, drop = .12, extra = .02): boolean[][] {
  return hosts.map(a => hosts.map(b => {
    if (a.id === b.id) return false
    const sameTeam = a.type === 'desk' && b.type === 'desk' ? r() < .35 : true
    return allowed(a.type, b.type) && sameTeam ? r() > drop : r() < extra
  }))
}
const host = (id: number, type: NType, name: string, people: number, weak: number, x = 0, z = 0): Host => ({ id, type, name, people, weak, value: VALUE[type], x, z })

/** A random company, so the brain never learns one map by heart. */
export function randomNet(r: Rng): Net {
  if (r() < .4) return smallNet(r)
  const n: [NType, number][] = [['web', r.int(1, 3)], ['gateway', r.int(1, 2)], ['desk', r.int(4, 10)], ['app', r.int(2, 5)], ['files', r.int(1, 2)], ['identity', r.int(1, 2)], ['admin', 1], ['data', r.int(1, 2)], ['backup', r.int(0, 1)]]
  const hosts: Host[] = []
  for (const [t, k] of n) for (let i = 0; i < k; i++) hosts.push(host(hosts.length, t, `${t} ${i + 1}`, Math.round(Math.exp(r() * 5.4)), r()))
  return { hosts, reach: wire(hosts, r) }
}

/** A small office: a few computers, one login server, and almost everything can reach everything. */
export function smallNet(r: Rng): Net {
  const n: [NType, number][] = [['web', r.int(0, 1)], ['gateway', r.int(0, 1)], ['desk', r.int(2, 7)], ['app', r.int(0, 1)], ['files', r.int(0, 1)], ['identity', 1], ['admin', r() < .3 ? 1 : 0], ['data', r.int(0, 1)]], hosts: Host[] = []
  for (const [t, k] of n) for (let i = 0; i < k; i++) hosts.push(host(hosts.length, t, `${t} ${i + 1}`, r.int(1, 4), .5))
  return { hosts, reach: hosts.map(a => hosts.map(b => a.id !== b.id && (allowed(a.type, b.type) || a.type === 'desk') && r() > .04)) }
}
/** The company in the live app (invented). It is never used in training. */
export function aurelia(): Net {
  const L: [NType, string, number, number, number, number][] = [
    ['web', 'Customer website', 0, .55, -30, -9], ['web', 'Mobile app gateway', 0, .35, -30, 9],
    ['gateway', 'Email', 210, .5, -20, -17], ['gateway', 'Remote login', 64, .6, -20, 17],
    ['desk', 'Reception', 6, .7, -9, -22], ['desk', 'Marketing', 18, .6, -1, -22], ['desk', 'HR team', 9, .5, 7, -22], ['desk', 'Finance team', 14, .45, 15, -22],
    ['desk', 'Support desk', 42, .75, -9, 22], ['desk', 'Sales team', 31, .65, -1, 22], ['desk', 'Developers', 26, .4, 7, 22], ['desk', 'Legal', 7, .5, 15, 22],
    ['app', 'HR system', 210, .5, -12, -8], ['app', 'Payments', 55, .3, -3, -8], ['app', 'Support tool', 60, .6, -12, 8], ['app', 'Build server', 26, .55, -3, 8],
    ['files', 'Shared files', 210, .5, 7, -9], ['files', 'Document store', 80, .45, 7, 9],
    ['identity', 'Login server', 210, .35, 5, 0], ['admin', 'IT admin room', 5, .3, 18, 0],
    ['data', 'Customer database', 0, .3, 29, -7], ['data', 'Accounts database', 0, .25, 29, 7], ['backup', 'Backups', 0, .4, 24, 17],
  ]
  const hosts = L.map(([t, name, p, w, x, z], i) => host(i, t, name, p, w, x, z))
  return { hosts, reach: wire(hosts, rng(2026)) }
}
export { host }
