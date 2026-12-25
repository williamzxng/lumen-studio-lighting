import { clamp } from '../lighting.ts'
import { covers, overlaps, toolbarEdge, type Bounds, type Label } from './markerBounds.ts'

type Point = { x: number; y: number }
type Placement = Point & { pin: Label }

// Layout the active number and hint together. Slide the pair along the
// edge of the frame where necessary, keeping other numbers accessible.
export function lessonNote(
  current: number,
  labels: Label[],
  fixtures: Point[],
  subject: Bounds | undefined,
  width: number,
  height: number,
  w: number,
  h: number,
  prior?: Placement,
  camera: Point[] = [],
): Placement {
  const pin = labels[current]
  const lamp = fixtures[current] ?? pin
  const gap = h / 2 + 21
  const edge = w / 2 + 8
  let best = { x: pin.x, y: pin.y, pin }
  let cost = Infinity
  const consider = (x: number, y: number, p: Label) => {
    const note = { x, y, w }
    // A legible name and an unobstructed view of David come first.
    if (covers(p, subject) || labels.some((l) => l !== pin && overlaps(p, l))) return
    let score = Math.hypot(p.x - lamp.x, p.y - lamp.y)
    score += Math.max(0, score - 125) * 18
    const centre = width / 2
    if (Math.abs(lamp.x - centre) > 35 && (lamp.x - centre) * (p.x - centre) < 0) score += 820
    score += Math.hypot(p.x - pin.x, p.y - pin.y) * 0.4
    if (prior) score += Math.min(125, Math.hypot(prior.x - x, prior.y - y) * 1.2)
    if (covers(note, subject, h / 2)) score += 4000
    for (const l of labels) if (l !== pin && overlaps(note, l, h / 2 + 18)) score += 5000
    for (const light of fixtures) {
      if (Math.abs(p.x - light.x) < p.w / 2 + 11 && Math.abs(p.y - light.y) < 25) score += 270
      if (Math.abs(x - light.x) < w / 2 + 22 && Math.abs(y - light.y) < h / 2 + 22)
        score += light === lamp ? 380 : 200
    }
    for (const a of camera) {
      if (Math.abs(x - a.x) < w / 2 + 33 && Math.abs(y - a.y) < h / 2 + 25) score += 310
    }
    if (score < cost) {
      best = { x, y, pin: p }
      cost = score
    }
  }
  const offset = (w - pin.w) / 2
  const test = (px: number, py: number) => {
    const x = clamp(px, pin.w / 2 + 8, width - pin.w / 2 - 8)
    const top = toolbarEdge(x, pin.w, width)
    for (const delta of [0, offset, -offset]) {
      const cx = clamp(x + delta, edge, width - edge)
      const headroom = toolbarEdge(cx, w, width) - 8
      const bottom = height - 8
      for (const sign of [-1, 1]) {
        const lo = Math.max(top, sign < 0 ? headroom + h + 21 : headroom - 21)
        const hi = sign < 0 ? height - 23 : bottom - h - 21
        if (lo > hi) continue
        const y = clamp(py, lo, hi)
        consider(cx, y + sign * gap, { x, y, w: pin.w })
      }
    }
  }
  test(pin.x, pin.y)
  for (const x of [lamp.x - pin.w / 2 - 24, lamp.x + pin.w / 2 + 24, lamp.x, 0, width]) {
    for (const dy of [-44, 0, 44, -87, 87]) test(x, lamp.y + dy)
  }
  // In a very tight cluster, try the rails beside the bust before
  // allowing a note to cross another step.
  if (cost >= 200) {
    const xs = [0, pin.x, width, lamp.x]
    for (const l of labels) {
      const dx = (l.w + pin.w) / 2 + 6
      xs.push(l.x - dx, l.x + dx)
    }
    for (const x of xs) {
      test(x, lamp.y)
      if (subject) {
        test(x, subject.top - 16)
        test(x, subject.bottom + 16)
      }
      for (const l of labels) {
        test(x, l.y - 34)
        test(x, l.y + 34)
      }
      test(x, height)
      test(x, 0)
    }
  }
  return best
}
