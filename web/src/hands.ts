// Hand control. The camera picture stays in this tab: nothing is recorded or sent.
type P = { x: number; y: number; z: number }
export interface Hand { x: number; y: number; pose: 'open' | 'pinch' | 'thumb' | 'fist' | 'point'; size: number }
export function pose(l: P[]): Hand {
  const d = (a: number, b: number) => Math.hypot(l[a].x - l[b].x, l[a].y - l[b].y), s = d(0, 9) || .001, up = [8, 12, 16, 20].map((t, i) => d(0, t) > d(0, [6, 10, 14, 18][i]) * 1.12), n = up.filter(Boolean).length
  const pinch = d(4, 8) < s * .32 && (up[1] || up[2] || up[3]), thumb = n === 0 && l[4].y < l[3].y && l[4].y < Math.min(l[6].y, l[10].y) - s * .35
  return { x: 1 - (pinch ? (l[4].x + l[8].x) / 2 : l[9].x), y: pinch ? (l[4].y + l[8].y) / 2 : l[9].y, size: s, pose: pinch ? 'pinch' : thumb ? 'thumb' : n >= 3 ? 'open' : n === 0 ? 'fist' : 'point' }
}
let stream: MediaStream | null = null, live = false
export async function start(video: HTMLVideoElement, seen: (h: Hand | null) => void) {
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } }); video.srcObject = stream; await video.play()
  const base = new URL('./hands/', document.baseURI).href, W = window as any
  if (!W.Hands) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = base + 'hands.js'; s.onload = ok; s.onerror = () => no(new Error('hand tracking did not load')); document.head.append(s) })
  const H = new W.Hands({ locateFile: (f: string) => base + f }); H.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: .6, minTrackingConfidence: .6 }); H.onResults((r: any) => live && seen(r.multiHandLandmarks?.[0] ? pose(r.multiHandLandmarks[0]) : null))
  live = true; await H.initialize?.(); const loop = async () => { if (!live) return; try { if (video.readyState > 1) await H.send({ image: video }) } catch { stop(); seen(null); return } setTimeout(loop, 45) }; loop()
}
export function stop() { live = false; stream?.getTracks().forEach(t => t.stop()); stream = null }
