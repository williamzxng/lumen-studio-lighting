import { Matrix4, PerspectiveCamera, type Camera, type Mesh } from 'three'
import { clamp } from '../lighting.ts'

export type Label = { x: number; y: number; w: number }
export type Bounds = { left: number; right: number; top: number; bottom: number }

// Follow the projected lamp 1:1 on the frame it moves. Only ease the extra
// travel when the layout solver needs to switch sides or rows. An ordinary
// CSS transition would make the label trail the fixture on every frame.
export function trackLabel(
  from: Label,
  to: Label,
  anchor: Label,
  lastAnchor: Label,
  elapsed: number,
  subject?: Bounds,
  neighbours: Label[] = [],
) {
  const follow = (delta: number, travel: number) =>
    clamp(delta, Math.min(0, travel), Math.max(0, travel))
  const x = from.x + follow(anchor.x - lastAnchor.x, to.x - from.x)
  const y = from.y + follow(anchor.y - lastAnchor.y, to.y - from.y)
  const dx = to.x - x,
    dy = to.y - y
  const distance = Math.hypot(dx, dy)
  if (distance < 0.25) return to
  const dt = clamp(elapsed, 0, 32)
  const t = Math.min(1 - Math.exp(-dt / 42), (dt * 0.7) / distance)
  const step = { x: x + dx * t, y: y + dy * t, w: to.w }
  // The two endpoints are clear, but a straight interpolation can run
  // right through the face or another name. Slide to the nearer corner
  // at the same speed, then continue along the other edge.
  function slide(left: number, right: number, top: number, bottom: number) {
    if (step.x <= left || step.x >= right || step.y <= top || step.y >= bottom) return
    const across = to.x <= left || to.x >= right
    const vertical = to.y <= top || to.y >= bottom
    if (!across && !vertical) return
    const travel = Math.hypot(step.x - from.x, step.y - from.y)
    // A moving obstacle may have just reached the previous position.
    // Use its nearest boundary even when the old point is slightly inside.
    const dx = Math.min(from.x - left, right - from.x),
      dy = Math.min(from.y - top, bottom - from.y)
    const side = dx <= 0 || (dx <= dy && dy > 0)
    const end = dy <= 0 || (dy < dx && dx > 0)
    if (side && (!end || vertical)) {
      const y = vertical ? to.y : from.y + to.y < top + bottom ? top : bottom
      const edge = from.x * 2 <= left + right ? left : right
      step.x = from.x + clamp(edge - from.x, -travel, travel)
      step.y = from.y + clamp(y - from.y, -travel, travel)
    } else if (end) {
      const x = across ? to.x : from.x + to.x < left + right ? left : right
      const edge = from.y * 2 <= top + bottom ? top : bottom
      step.y = from.y + clamp(edge - from.y, -travel, travel)
      step.x = from.x + clamp(x - from.x, -travel, travel)
    }
  }
  for (const p of neighbours) {
    const gap = (p.w + to.w) / 2 + 2
    slide(p.x - gap, p.x + gap, p.y - 28, p.y + 28)
  }
  if (subject)
    slide(subject.left - to.w / 2, subject.right + to.w / 2, subject.top - 13, subject.bottom + 13)
  return step
}

// The stand-in has a small irregular silhouette. Project its actual vertices
// only when the view or bust rotates. A rotated world box overestimates the
// space needed by as much as half a label, especially in the top view.
export function subjectBounds(
  head: Mesh,
  camera: Camera,
  width: number,
  height: number,
  padding = 11,
): Bounds {
  const m = new Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(head.matrixWorld).elements
  const a = head.geometry.getAttribute('position')
  const near = camera instanceof PerspectiveCamera ? camera.near : 0
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i),
      y = a.getY(i),
      z = a.getZ(i)
    // The lens can reach the surface in close-ups. Do not project clipped
    // vertices backwards through the eye, or divide by zero there.
    const depth = m[3] * x + m[7] * y + m[11] * z + m[15]
    if (depth <= near) continue
    const w = 1 / depth
    const u = (m[0] * x + m[4] * y + m[8] * z + m[12]) * w
    const v = (m[1] * x + m[5] * y + m[9] * z + m[13]) * w
    left = Math.min(left, u)
    right = Math.max(right, u)
    top = Math.max(top, v)
    bottom = Math.min(bottom, v)
  }
  if (left === Infinity) return { left: 0, right: width, top: 0, bottom: height }
  return {
    left: ((1 + left) * width) / 2 - padding,
    right: ((1 + right) * width) / 2 + padding,
    top: ((1 - top) * height) / 2 - padding,
    bottom: ((1 - bottom) * height) / 2 + padding,
  }
}

// The original 340 × 300 cards have about 15 pixels above and below David.
// The desktop strip trims the sides to a square, so reserve that width too.
export function thumbnailCrop({ left, right, top, bottom }: Bounds) {
  const height = Math.max(right - left, bottom - top) / 0.9
  const width = height * (340 / 300)
  return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height }
}

export function covers(label: Label, box?: Bounds, halfHeight = 15) {
  return (
    !!box &&
    label.x + label.w / 2 > box.left + 1e-6 &&
    label.x - label.w / 2 < box.right - 1e-6 &&
    label.y + halfHeight > box.top + 1e-6 &&
    label.y - halfHeight < box.bottom - 1e-6
  )
}

export function overlaps(a: Label, b: Label, spacing = 32) {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 5 && Math.abs(a.y - b.y) < spacing
}

export function toolbarEdge(x: number, w: number, width: number) {
  return x - w / 2 < 124 || x + w / 2 > width - 90 ? 65 : 17
}

// Keep the coordinate line separate from the hit target. Its own width never
// changes the pin's centre as the angle gains a digit or switches sign.
export function measurementLabel(
  pin: Label,
  w: number,
  width: number,
  height: number,
  subject?: Bounds,
  neighbours: Label[] = [],
  previous?: Label,
) {
  let best: Label | undefined,
    cost = Infinity
  const side = (pin.w + w) / 2 + 6
  for (const dy of [-31, 31, 0, -62, 62])
    for (const dx of [0, -side, side]) {
      const x = clamp(pin.x + dx, w / 2 + 6, width - w / 2 - 6)
      const y = clamp(pin.y + dy, toolbarEdge(x, w, width), height - 21)
      const candidate = { x, y, w }
      if (overlaps(pin, candidate, 29) || covers(candidate, subject, 12)) continue
      const collisions = neighbours.filter((p) => overlaps(p, candidate, 29)).length
      const drift = previous ? Math.min(48, Math.hypot(x - previous.x, y - previous.y) * 0.5) : 0
      const penalty =
        collisions * 100 + drift + Math.hypot(x - pin.x, y - pin.y) * 0.4 + (dy > 0 ? 10 : 0)
      if (penalty < cost) {
        best = candidate
        cost = penalty
      }
    }
  return best
}
