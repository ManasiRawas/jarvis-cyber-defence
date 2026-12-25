// Sees: reads a drawn network diagram (boxes joined by lines) and turns it into a company.
// Plain computer vision, on this device: light removal, closed shapes, then which lines touch which boxes.
export interface Found { boxes: { x: number; y: number; w: number; h: number }[]; links: [number, number][]; w: number; h: number }
export function read(rgba: Uint8ClampedArray, w: number, h: number): Found {
  const n = w * h, g = new Float32Array(n), I = new Float64Array((w + 1) * (h + 1))
  for (let i = 0; i < n; i++) g[i] = .3 * rgba[i * 4] + .59 * rgba[i * 4 + 1] + .11 * rgba[i * 4 + 2]
  let mean = 0; for (const v of g) mean += v / n; if (mean < 110) for (let i = 0; i < n; i++) g[i] = 255 - g[i]          // dark mode drawings
  for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s } }
  const R = Math.round(w / 28), ink = new Uint8Array(n)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1), a = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)); ink[y * w + x] = +(g[y * w + x] < a - 14) }
  const fat = new Uint8Array(n); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (ink[y * w + x]) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) fat[(y + b) * w + x + a] = 1   // close small pen gaps
  const seen = new Int32Array(n), Q = new Int32Array(n)
  const flood = (s: number, id: number, on: Uint8Array, v: number, eight: boolean) => { let a = 0, b = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; Q[b++] = s; seen[s] = id
    while (a < b) { const p = Q[a++], x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { if (!eight && dx && dy) continue; const X = x + dx, Y = y + dy, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[q] && on[q] === v) { seen[q] = id; Q[b++] = q } } }
    return { size: b, x0, x1, y0, y1 } }
  let boxes: Found['boxes'] = [], id = 1
  for (let i = 0; i < n; i++) if (!seen[i] && !fat[i]) { const c = flood(i, id++, fat, 0, false), W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1; if (c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1 && W > w * .035 && H > h * .025 && W < w * .5 && H < h * .5 && c.size > .45 * W * H) boxes.push({ x: c.x0 - 3, y: c.y0 - 3, w: W + 6, h: H + 6 }) }
  // a real box has ink along all four sides; a gap between crossing lines does not
  const tol = Math.round(w / 130) + 3, edge = (x: number, y: number, dx: number, dy: number) => { for (let k = -tol; k <= tol; k++) { const X = Math.round(x + dx * k), Y = Math.round(y + dy * k); if (X >= 0 && Y >= 0 && X < w && Y < h && ink[Y * w + X]) return 1 } return 0 }
  boxes = boxes.filter(b => { let s = 0; for (let q = 1; q < 30; q++) { const x = b.x + b.w * q / 30, y = b.y + b.h * q / 30; s += edge(x, b.y, 0, 1) + edge(x, b.y + b.h, 0, 1) + edge(b.x, y, 1, 0) + edge(b.x + b.w, y, 1, 0) } return s > 116 * .86 })
  boxes = boxes.filter((b, i) => !boxes.some((o, j) => j !== i && o.w * o.h > b.w * b.h && b.x + b.w / 2 > o.x && b.x + b.w / 2 < o.x + o.w && b.y + b.h / 2 > o.y && b.y + b.h / 2 < o.y + o.h))
  // rub the boxes out; whatever ink still reaches two of them is a line between them
  const pad = 4, near = pad + Math.round(w / 110) + 3; for (const b of boxes) for (let y = Math.max(0, b.y - pad); y < Math.min(h, b.y + b.h + pad); y++) fat.fill(0, y * w + Math.max(0, b.x - pad), y * w + Math.min(w, b.x + b.w + pad))
  // several lines often meet at one box; then follow each straight path and check that ink really runs along it
  const inkNear = (x: number, y: number) => { for (let b = -3; b < 4; b++) for (let a = -3; a < 4; a++) if (fat[(Math.round(y) + b) * w + Math.round(x) + a]) return true; return false }
  const inside = (x: number, y: number, k: number, m: number) => { const b = boxes[k]; return x > b.x - m && x < b.x + b.w + m && y > b.y - m && y < b.y + b.h + m }
  const ends = (k: number) => { const b = boxes[k], cx = b.x + b.w / 2, cy = b.y + b.h / 2; return [[cx, cy], [b.x, cy], [b.x + b.w, cy], [cx, b.y], [cx, b.y + b.h]] }
  const straight = (a: number, b: number) => { let top = 0; for (const [x0, y0] of ends(a)) for (const [x1, y1] of ends(b)) { let n2 = 0, hit = 0, cross = false; for (let q = 0; q <= 80; q++) { const x = x0 + (x1 - x0) * q / 80, y = y0 + (y1 - y0) * q / 80; if (inside(x, y, a, pad + 2) || inside(x, y, b, pad + 2)) continue; if (boxes.some((_, k) => k !== a && k !== b && inside(x, y, k, 0))) { cross = true; break } n2++; if (inkNear(x, y)) hit++ } if (!cross && n2 > 3) top = Math.max(top, hit / n2) } return top }
  seen.fill(0); id = 1; const S = new Set<string>()
  for (let i = 0; i < n; i++) if (!seen[i] && fat[i]) { const c = flood(i, id, fat, 1, true); if (c.size > w * .02) { const t: number[] = []; boxes.forEach((b, k) => { let hit = 0; for (let y = Math.max(0, b.y - near); y < Math.min(h, b.y + b.h + near); y++) for (let x = Math.max(0, b.x - near); x < Math.min(w, b.x + b.w + near); x++) if (seen[y * w + x] === id) hit++; if (hit > 2) t.push(k) }); for (const a of t) for (const b of t) if (a < b && (t.length === 2 || straight(a, b) > .86)) S.add(a + ',' + b) } id++ }
  return { boxes, links: [...S].map(s => s.split(',').map(Number) as [number, number]), w, h }
}
