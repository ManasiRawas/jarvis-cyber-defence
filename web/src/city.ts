// The living city: every building is a computer, every light is traffic.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { type Net, type Host, rng } from '../../sim/net.ts'
import type { Flow } from '../../sim/attack.ts'
const CALM = new THREE.Color('#ffdfae'), DATA = new THREE.Color('#9ff0d8'), BAD = new THREE.Color('#ff4b3a'), NEXT = new THREE.Color('#5ec8ff'), OFF = new THREE.Color('#26343a')
export interface Look { owned: number[]; next: { t: number; p: number; from: number }[]; iso: boolean[]; cut: boolean[]; pick: number[]; truth: boolean[] | null }
interface Bld { h: Host; g: THREE.Group; mats: THREE.MeshStandardMaterial[]; top: number; heat: number; dome: THREE.Mesh; beam: THREE.Mesh; ring: THREE.Mesh; label: HTMLElement; wake: number }
interface Spark { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; t: number; v: number; color: THREE.Color; size: number }

function windows(seed: number, cols: number, rows: number, lit: number) {
  const c = document.createElement('canvas'); c.width = cols * 8; c.height = rows * 10; const g = c.getContext('2d')!, r = rng(seed); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height)
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const k = r() < lit ? .55 + r() * .45 : r() * .1; g.fillStyle = `rgb(${k * 255},${k * 255},${k * 255})`; g.fillRect(x * 8 + 2, y * 10 + 3, 4, 5) }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}
export class City {
  scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(38, 1, .5, 400); ren: THREE.WebGLRenderer; ctl: OrbitControls; comp: EffectComposer; bloom: UnrealBloomPass
  B: Bld[] = []; sparks: Spark[] = []; pts: THREE.Points; look: Look | null = null; world = new THREE.Group(); fill?: THREE.InstancedMesh; arcs = new THREE.Group(); roads?: THREE.LineSegments
  awake = 0; waking = false; net!: Net; onpick: (i: number) => void = () => {}; goal: { p: THREE.Vector3; t: THREE.Vector3 } | null = null; k = 1; gate = new THREE.Vector3(-56, 7, 0); outside!: HTMLElement; tower?: THREE.Mesh; hover = -1; calm = matchMedia('(prefers-reduced-motion:reduce)').matches; labels: HTMLElement; box: HTMLElement; side = 0; low = 0; dirty = true; last = 0; fillMat!: THREE.MeshStandardMaterial
  constructor(box: HTMLElement, labels: HTMLElement) {
    this.box = box; this.labels = labels
    this.ren = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.ren.setPixelRatio(Math.min(devicePixelRatio, 1.75)); this.ren.toneMapping = THREE.ACESFilmicToneMapping; this.ren.toneMappingExposure = 1.05; box.append(this.ren.domElement)
    const S = this.scene; S.background = new THREE.Color('#16343f'); S.fog = new THREE.Fog('#16343f', 80, 230)
    S.add(new THREE.HemisphereLight('#a6d8e6', '#1c3f48', 1.9)); const sun = new THREE.DirectionalLight('#bfe4ff', .7); sun.position.set(-30, 50, 20); S.add(sun)
    const ground = new THREE.Mesh(new THREE.CircleGeometry(190, 64), new THREE.MeshStandardMaterial({ color: '#21505a', roughness: .85, metalness: .1 })); ground.rotation.x = -Math.PI / 2; S.add(ground)
    const grid = new THREE.GridHelper(300, 120, '#d9b77c', '#8d7a55'); (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = .34; grid.position.y = .02; S.add(grid)
    this.cam.position.set(-34, 40, 62); this.ctl = new OrbitControls(this.cam, this.ren.domElement); Object.assign(this.ctl, { enableDamping: true, maxPolarAngle: 1.38, minDistance: 16, maxDistance: 120, autoRotate: !this.calm, autoRotateSpeed: .25 }); this.ctl.target.set(0, 2, 0)
    this.ctl.addEventListener('start', () => { this.goal = null; this.ctl.autoRotate = false })
    const N = 700, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(N), 1))
    this.pts = new THREE.Points(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute float size;attribute vec3 color;varying vec3 c;void main(){c=color;vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=size*260./-m.z;gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec3 c;void main(){float d=length(gl_PointCoord-.5);if(d>.5)discard;gl_FragColor=vec4(c*2.2*(1.-2.*d),1.);}' })); this.pts.frustumCulled = false
    S.add(this.world, this.arcs, this.pts)
    this.comp = new EffectComposer(this.ren); this.comp.addPass(new RenderPass(S, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(400, 300), .42, .35, .72); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass())
    new ResizeObserver(() => this.size()).observe(box); this.size()
    const ray = new THREE.Raycaster(), at = (e: PointerEvent) => { const r = box.getBoundingClientRect(); return this.hit(ray, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }
    let down = [0, 0]; const el = this.ren.domElement
    el.addEventListener('pointermove', e => { const i = at(e); if (i !== this.hover) { this.hover = i; el.style.cursor = i >= 0 ? 'pointer' : 'grab' } })
    el.addEventListener('pointerdown', e => (down = [e.clientX, e.clientY])); el.addEventListener('pointerup', e => { if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { const i = at(e); if (i >= 0) this.onpick(i) } })
    this.ren.setAnimationLoop(t => this.frame(t / 1000))
  }
  hit(ray: THREE.Raycaster, u: number, v: number) { ray.setFromCamera(new THREE.Vector2(u * 2 - 1, 1 - v * 2), this.cam); const h = ray.intersectObjects(this.B.map(b => b.g), true).find(q => q.object.userData.solid); return h ? h.object.userData.id as number : -1 }
  pickAt(u: number, v: number) { return this.hit(new THREE.Raycaster(), u, v) }
  size() { const w = this.box.clientWidth || 1, h = this.box.clientHeight || 1; this.ren.setSize(w, h); this.comp.setSize(w, h); this.bloom.setSize(w / 2, h / 2); this.cam.aspect = w / h; this.cam.fov = w < 700 ? 52 : 38; this.cam.setViewOffset(w, h, this.side / 2, this.low / 2, w, h); this.cam.updateProjectionMatrix() }
  room(side: number, low: number) { this.side = side; this.low = low; this.size() }
  load(net: Net) {
    this.net = net; const n = net.hosts.length; this.k = n <= 6 ? 2.1 : n <= 12 ? 1.6 : n <= 24 ? 1.3 : 1.05; const minX = Math.min(...net.hosts.map(h => h.x)); this.gate.set(minX - (n <= 12 ? 17 : 26), 9, 0); this.world.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose() }); this.world.clear(); this.labels.replaceChildren(); this.B = []; this.sparks = []
    for (const h of net.hosts) this.B.push(this.build(h))
    this.outside = document.createElement('div'); this.outside.className = 'lb out'; this.outside.textContent = 'The internet'; this.labels.append(this.outside)
    this.tower = new THREE.Mesh(new THREE.CylinderGeometry(.12, .9, 15, 24), new THREE.MeshStandardMaterial({ color: '#20343b', roughness: .4, emissive: '#ffdfae', emissiveIntensity: 1.1 })); this.tower.position.set(this.gate.x, 7.5, 0); this.world.add(this.tower)
    const L: number[] = []; net.reach.forEach((r, i) => r.forEach((v, j) => { if (v && (i < j || !net.reach[j][i])) { const a = net.hosts[i], b = net.hosts[j]; L.push(a.x, .06, a.z, b.x, .06, b.z) } }))
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L, 3)); this.roads = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#3f8a8c', transparent: true, opacity: 0 })); this.world.add(this.roads)
    // unnamed buildings around, so the company sits inside a city
    const r = rng(9), P: number[][] = []; for (let k = 0; k < 9000 && P.length < 2100; k++) { const a = r() * 6.283, d = 10 + Math.sqrt(r()) * 150, x = Math.round(Math.cos(a) * d / 2.5) * 2.5, z = Math.round(Math.sin(a) * d * .82 / 2.5) * 2.5; if (net.hosts.some(h => Math.hypot(h.x - x, h.z - z) < 3.4 + 1.6 * this.k) || P.some(q => q[0] === x && q[1] === z)) continue; if (n > 12 && d < 40 && r() < .5) continue; P.push([x, z, d > 40 ? 1.2 + r() * r() * 14 : .8 + r() * r() * 4.5, .85 + r() * .5]) }
    this.fillMat = new THREE.MeshStandardMaterial({ color: '#2b525d', roughness: .8, emissive: '#ffe2ae', emissiveMap: windows(5, 6, 9, .42), emissiveIntensity: 0 }); this.fill = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 1, 1.5).translate(0, .5, 0), this.fillMat, P.length); const M = new THREE.Matrix4(); P.forEach((p, i) => this.fill!.setMatrixAt(i, M.makeScale(p[3], p[2], p[3]).setPosition(p[0], 0, p[1]))); this.world.add(this.fill)
  }
  private build(h: Host): Bld {
    const g = new THREE.Group(), mats: THREE.MeshStandardMaterial[] = []; g.position.set(h.x, 0, h.z); g.scale.setScalar(this.k); let top = 0; const tone = h.type === 'data' ? DATA : CALM
    const part = (geo: THREE.BufferGeometry, y: number, x = 0, z = 0, cols = 7, rows = 9, lit = .6) => { const m = new THREE.MeshStandardMaterial({ color: '#28434b', roughness: .5, metalness: .25, emissive: tone.clone(), emissiveMap: windows(h.id * 13 + rows, cols, rows, lit), emissiveIntensity: 0 }); mats.push(m); const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.userData = { solid: true, id: h.id }; g.add(o); geo.computeBoundingBox(); top = Math.max(top, y + geo.boundingBox!.max.y) }
    const box = (w: number, t: number, d: number, x = 0, z = 0, y = 0, c = 7, r = 9) => part(new THREE.BoxGeometry(w, t, d), y + t / 2, x, z, c, r)
    const cyl = (r: number, t: number, x = 0, z = 0, y = 0, r2 = r) => part(new THREE.CylinderGeometry(r2, r, t, 28), y + t / 2, x, z, 22, 7)
    const big = .8 + Math.sqrt(h.people) / 14
    if (h.type === 'web') { box(1.6, 6.5, 1.6, -1, 0); box(1.6, 5, 1.6, 1, .3) } else if (h.type === 'gateway') { box(1.2, 4.2, 2.2, -1.7); box(1.2, 4.2, 2.2, 1.7); box(4.6, .9, 2.2, 0, 0, 4.2, 12, 2) }
    else if (h.type === 'desk') { box(2.6 * big, 2 + big * 1.6, 2.4, 0, 0, 0, 9, 6) } else if (h.type === 'app') { box(3, 2.6, 3); box(2.2, 2.2, 2.2, 0, 0, 2.6, 6, 6); box(1.4, 1.8, 1.4, 0, 0, 4.8, 4, 5) }
    else if (h.type === 'files') { box(4.4, 1.5, 2.8, 0, 0, 0, 14, 3); box(4, 1.3, 2.4, 0, 0, 1.6, 12, 3); box(3.6, 1.1, 2, 0, 0, 3, 11, 3) } else if (h.type === 'identity') { cyl(1.8, 4.5); cyl(1.35, 4.2, 0, 0, 4.5); cyl(.9, 3.6, 0, 0, 8.7, .25) }
    else if (h.type === 'admin') { cyl(.8, 6.5); cyl(1.2, 1.7, 0, 0, 6.5, 2) } else if (h.type === 'data') { cyl(1.5, 4.6, -1.7, .4); cyl(1.5, 6, 1.6, -.4) } else { box(4, 2.2, 3.2, 0, 0, 0, 10, 3); cyl(1.1, 1.2, 0, 0, 2.2, .7) }
    const add = (geo: THREE.BufferGeometry, c: THREE.Color, o: number, side: THREE.Side = THREE.DoubleSide) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, side, depthWrite: false, blending: THREE.AdditiveBlending })); m.visible = false; g.add(m); return m }
    const dome = add(new THREE.SphereGeometry(Math.max(3.4, top * .72), 28, 14, 0, 6.2832, 0, 1.5708), new THREE.Color('#8fd8ff'), .16), beam = add(new THREE.CylinderGeometry(1.1, 1.5, 22, 24, 1, true).translate(0, 11, 0), NEXT, .22, THREE.FrontSide), ring = add(new THREE.RingGeometry(3, 3.35, 48).rotateX(-Math.PI / 2).translate(0, .1, 0), NEXT, .9)
    { const c = document.createElement('canvas'); c.width = 4; c.height = 64; const q = c.getContext('2d')!, f = q.createLinearGradient(0, 0, 0, 64); f.addColorStop(0, '#000'); f.addColorStop(1, '#fff'); q.fillStyle = f; q.fillRect(0, 0, 4, 64); (beam.material as THREE.MeshBasicMaterial).map = new THREE.CanvasTexture(c) }
    const label = document.createElement('div'); label.className = 'lb'; label.textContent = h.name; this.labels.append(label); this.world.add(g)
    return { h, g, mats, top: top * this.k, heat: 0, dome, beam, ring, label, wake: Math.hypot(h.x, h.z) / 34 }
  }
  wake() { this.waking = true; if (this.calm) this.awake = 3 }
  focus(i: number) { const h = this.net.hosts[i], t = new THREE.Vector3(h.x, 2, h.z), d = this.cam.position.clone().sub(this.ctl.target).setLength(30 + 12 * this.k); d.y = Math.max(d.y, 15); this.goal = { t, p: t.clone().add(d) }; this.ctl.autoRotate = false }
  /** Frames the whole company, whatever its shape and the window's. */
  home() {
    if (!this.net) return; const X = this.net.hosts.map(h => h.x), Z = this.net.hosts.map(h => h.z), cx = (Math.min(...X, this.gate.x + 12) + Math.max(...X)) / 2, cz = (Math.min(...Z) + Math.max(...Z)) / 2, w = Math.max(...X) - Math.min(...X, this.gate.x + 12) + 12 * this.k, d = Math.max(...Z) - Math.min(...Z) + 12 * this.k, tan = Math.tan(this.cam.fov * Math.PI / 360)
    const far = Math.max(w / 2 / tan / this.cam.aspect * 1.02, (d * .62 + 10 * this.k) / 2 / tan * 1.05, 30), v = new THREE.Vector3(-.28, .56, .78).normalize().multiplyScalar(Math.min(far, 125)); this.goal = { t: new THREE.Vector3(cx, 3, cz), p: new THREE.Vector3(cx, 3, cz).add(v) }; if (!this.calm) this.ctl.autoRotate = true }
  orbit(dx: number, dy: number, zoom = 0) { this.goal = null; this.ctl.autoRotate = false; const s = new THREE.Spherical().setFromVector3(this.cam.position.clone().sub(this.ctl.target)); s.theta -= dx; s.phi = Math.min(1.35, Math.max(.25, s.phi - dy)); s.radius = Math.min(115, Math.max(18, s.radius * (1 + zoom))); this.cam.position.setFromSpherical(s).add(this.ctl.target) }
  /** Traffic only shows what it looks like from outside. The attacker's own lights turn red only when the truth is revealed. */
  traffic(flows: Flow[], reveal: boolean) {
    const P = (i: number, o: number) => i < 0 ? this.gate.clone().setY(13) : new THREE.Vector3(this.net.hosts[i].x, 1.4, this.net.hosts[i].z)
    for (const f of flows) { const n = f.kind === 'normal' ? 1 : Math.min(9, 2 + Math.round(Math.log2(1 + f.n))), a = P(f.s, f.t), b = P(f.t, f.s), c = a.clone().add(b).multiplyScalar(.5); c.y += 3 + a.distanceTo(b) * .16
      for (let k = 0; k < n && this.sparks.length < 690; k++) this.sparks.push({ a, b, c, t: -k * .06 - Math.random() * .25, v: .55 + Math.random() * .3, color: reveal && f.kind === 'bad' ? BAD : f.kind === 'normal' ? CALM : DATA, size: reveal && f.kind === 'bad' ? .75 : f.kind === 'normal' ? .38 : .5 }) }
  }
  show(l: Look) {
    this.look = l; this.arcs.traverse(o => (o as THREE.Mesh).geometry?.dispose()); this.arcs.clear()
    const best = Math.max(...l.next.map(n => n.p), .001)
    for (const n of l.next) if (n.from >= -1 && n.from !== n.t) { const b = this.net.hosts[n.t], a = n.from < 0 ? { x: this.gate.x, z: 0 } : this.net.hosts[n.from], A = new THREE.Vector3(a.x, 3, a.z), Z = new THREE.Vector3(b.x, this.B[n.t].top + .4, b.z), C = A.clone().add(Z).multiplyScalar(.5); if (n.from < 0) A.y = 14; C.y += 6 + A.distanceTo(Z) * .28; this.arcs.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, C, Z), 40, .05 + .1 * n.p / best, 6), new THREE.MeshBasicMaterial({ color: NEXT, transparent: true, opacity: .25 + .6 * n.p / best, blending: THREE.AdditiveBlending, depthWrite: false }))) }
  }
  frame(t: number) {
    const real = Math.min(.5, t - this.last), dt = Math.min(.1, real); this.last = t; if (this.waking && this.awake < 3) this.awake += real * .75
    if (this.goal) { this.cam.position.lerp(this.goal.p, 1 - Math.exp(-3 * dt)); this.ctl.target.lerp(this.goal.t, 1 - Math.exp(-3 * dt)); if (this.cam.position.distanceTo(this.goal.p) < .3) this.goal = null }
    this.ctl.update(); const l = this.look, col = new THREE.Color(), v = new THREE.Vector3(), W = this.box.clientWidth, H = this.box.clientHeight, spots: number[][] = []
    const nx = new Map(l?.next.map(n => [n.t, n.p]) ?? []), order = this.B.slice().sort((a, b) => this.rank(b, nx) - this.rank(a, nx))
    for (const b of order) {
      const i = b.h.id, on = Math.min(1, Math.max(0, (this.awake - b.wake) * 2.2)), owned = l?.truth ? +l.truth[i] : l?.owned[i] ?? 0, iso = l?.iso[i]; b.heat += ((owned > .18 ? owned : 0) - b.heat) * (1 - Math.exp(-4 * dt))
      col.copy(b.h.type === 'data' ? DATA : CALM).lerp(BAD, Math.min(1, b.heat * 1.15)); if (iso) col.copy(OFF); const pulse = this.calm ? 1 : 1 + (b.heat > .4 && !iso ? .25 * Math.sin(t * 5) : 0)
      for (const m of b.mats) { m.emissive.copy(col); m.emissiveIntensity = on * pulse * (iso ? .5 : i === this.hover ? 2.6 : 1.5 + b.heat * 1.2) }
      b.dome.visible = !!iso; b.ring.visible = !!l && (l.pick.includes(i) || !!l.cut[i]); (b.ring.material as THREE.MeshBasicMaterial).color.set(l?.pick.includes(i) ? '#ffe08a' : '#8fd8ff'); const p = nx.get(i) ?? 0; b.beam.visible = p > 0; (b.beam.material as THREE.MeshBasicMaterial).opacity = Math.min(.2, .07 + p * .4) * (this.calm ? 1 : .8 + .2 * Math.sin(t * 3))
      v.set(b.h.x, b.top + 1.4, b.h.z).project(this.cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H, w = b.label.offsetWidth || 80, key = this.rank(b, nx) > 1, small = W < 760
      const free = v.z < 1 && on > .6 && (!small || key) && x > w / 2 && x < W - w / 2 && y > 60 && !spots.some(s => Math.abs(s[0] - x) < (s[2] + w) / 2 + 4 && Math.abs(s[1] - y) < 22)
      b.label.style.opacity = free ? '1' : '0'; if (free) { spots.push([x, y, w]); b.label.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; b.label.className = 'lb' + (iso ? ' iso' : b.heat > .5 ? ' bad' : p ? ' nx' : key ? ' key' : '') }
    }
    if (this.outside) { v.set(this.gate.x, 16.5, 0).project(this.cam); const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H; this.outside.style.opacity = v.z < 1 && this.awake > .5 && x > 40 && x < W - 60 && y > 40 ? '1' : '0'; this.outside.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)` }
    if (this.fillMat) this.fillMat.emissiveIntensity = Math.min(.95, Math.max(0, this.awake - .4) * .9); if (this.roads) (this.roads.material as THREE.LineBasicMaterial).opacity = Math.min(this.net.hosts.length < 10 ? .5 : .16, Math.max(0, this.awake - .5) * .3)
    const g = this.pts.geometry, P = g.attributes.position.array as Float32Array, C = g.attributes.color.array as Float32Array, Z = g.attributes.size.array as Float32Array; this.sparks = this.sparks.filter(s => s.t < 1); let k = 0
    for (const s of this.sparks) { s.t += dt * s.v; if (s.t < 0) continue; const u = s.t, q = 1 - u; P[k * 3] = q * q * s.a.x + 2 * q * u * s.c.x + u * u * s.b.x; P[k * 3 + 1] = q * q * s.a.y + 2 * q * u * s.c.y + u * u * s.b.y; P[k * 3 + 2] = q * q * s.a.z + 2 * q * u * s.c.z + u * u * s.b.z; C[k * 3] = s.color.r; C[k * 3 + 1] = s.color.g; C[k * 3 + 2] = s.color.b; Z[k++] = s.size }
    g.setDrawRange(0, k); for (const n of ['position', 'color', 'size']) g.attributes[n].needsUpdate = true
    this.comp.render()
  }
  private rank(b: Bld, nx: Map<number, number>) { const i = b.h.id; return (i === this.hover ? 9 : 0) + (b.heat > .4 ? 5 : 0) + (nx.has(i) ? 6 : 0) + (this.look?.iso[i] || this.look?.pick.includes(i) ? 4 : 0) + (b.h.type === 'data' ? 2 : 0) + b.h.value * .5 }
}
