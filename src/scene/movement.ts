import { Plane, Raycaster, Vector2, Vector3, type Camera } from 'three'
import { clamp, mountDepth, position, standPosition, target, wrap, type Lamp } from '../lighting.ts'
import { aboveFloor } from './clearance.ts'
import { covers, overlaps, toolbarEdge, type Label, type Bounds } from './markerBounds.ts'

const innerRadius = 0.45

export function moveOnFloor(x: number, z: number, spacing = 1) {
  return {
    azimuth: (Math.atan2(x, z) * 180) / Math.PI,
    distance: clamp(Math.hypot(x, z), innerRadius * spacing, 1.84 * spacing),
  }
}
export function lift(y: number) {
  return { height: clamp(y, 0.58, 2.85) }
}

type Point = { x: number; y: number; route?: { horizontal: boolean; low: boolean } }
type Pointer = { clientX: number; clientY: number; shiftKey: boolean }
type View = { camera: Camera; width: number; height: number; top: boolean }

// Invert the tilt axle offset. The distance from target to stand is
// r + mount * r / hypot(r, rise), where r is the horizontal throw to
// the diffuser. The monotone solve also works for offset backdrop aims.
export function sourceAtStand(lamp: Lamp, base: Vector3) {
  const [x, y, z] = target(lamp)
  const dx = base.x - x,
    dz = base.z - z,
    span = Math.hypot(dx, dz)
  const depth = mountDepth(lamp),
    rise = lamp.height - y
  let lo = Math.max(0, span - depth),
    hi = span
  for (let i = 0; i < 26; i++) {
    const r = (lo + hi) * 0.5
    if (r + (depth * r) / Math.max(1e-10, Math.hypot(r, rise)) < span) lo = r
    else hi = r
  }
  const ratio = span > 0 ? ((lo + hi) * 0.5) / span : 0
  return new Vector3(x + dx * ratio, lamp.height, z + dz * ratio)
}

// Keep the original cursor-to-emitter offset, including when dragging a leg.
// A mode change starts at the most recent pose, even before React commits it.
export function beginLightDrag(
  lamp: Lamp,
  pointer: Pointer,
  grip: Point,
  mode: 'fixture' | 'label' | 'height' | 'base',
  view: View,
  grabbed?: Vector3,
) {
  const point = new Vector3(...position(lamp))
  const base = mode === 'base' ? new Vector3(...standPosition(lamp)) : undefined
  const origin = base ? (grabbed ?? base) : point
  return {
    lamp,
    mode,
    view,
    grip,
    x: pointer.clientX,
    y: pointer.clientY,
    changed: false,
    lifting: mode === 'height' || (mode !== 'base' && pointer.shiftKey),
    baseOffset: base?.clone().sub(origin),
    projected: origin.clone().project(view.camera),
    hit: point,
    guide: undefined as number | undefined,
    ray: new Raycaster(),
    plane: new Plane(new Vector3(0, 1, 0), -origin.y),
  }
}

export type LightDrag = ReturnType<typeof beginLightDrag>

// Map a chord through the plinth onto an arc. At the rim we track the
// pointer directly. At the centre we use the perpendicular to the entry
// direction, choosing the closer side once to keep small reversals steady.
function floorDrag(d: LightDrag, point: Vector3) {
  const spacing = d.lamp.stage?.scale ?? 1
  const inner = innerRadius * spacing
  const floor = moveOnFloor(point.x, point.z, spacing)
  const dx = point.x - d.hit.x,
    dz = point.z - d.hit.z
  const radius = Math.hypot(point.x, point.z)
  if (radius < inner) {
    if (d.guide === undefined) {
      const across = (Math.atan2(dx, dz) * 180) / Math.PI + 90
      const diff = Math.abs(wrap(across - d.lamp.azimuth))
      const reverse = Math.abs(diff - 90) < 1e-6 ? Math.abs(wrap(across)) > 90 : diff > 90
      d.guide = wrap(across + (reverse ? 180 : 0))
    }
    floor.azimuth = wrap(d.guide + (wrap(floor.azimuth - d.guide) * radius) / inner)
  } else d.guide = undefined

  // Turning back sharply inside the arc can cross atan2's seam. Limit the
  // turn to the actual distance travelled, with no queued motion on release.
  const limit = (180 * Math.hypot(dx, dz)) / inner
  const turn = wrap(floor.azimuth - d.lamp.azimuth)
  if (Math.abs(turn) > limit) floor.azimuth = wrap(d.lamp.azimuth + Math.sign(turn) * limit)
  d.hit.copy(point)
  return floor
}

export function dragLight(d: LightDrag, pointer: Pointer) {
  const dx = pointer.clientX - d.x,
    dy = pointer.clientY - d.y
  if ((!dx && !dy) || (!d.changed && Math.hypot(dx, dy) < 2)) return
  const { lamp, view } = d
  const { camera, width, height } = view
  const lifting = d.mode === 'height' || (d.mode !== 'base' && pointer.shiftKey)
  const from = new Vector3(...position(lamp))
  const screen = from.clone().project(camera)
  if (lifting !== d.lifting) {
    d.projected.copy(screen)
    d.hit.copy(from)
    d.guide = undefined
    d.lifting = lifting
  }
  d.x = pointer.clientX
  d.y = pointer.clientY
  let next: Lamp
  if (lifting) {
    if (!dy) return
    from.y += 0.1
    const ppm = view.top
      ? height * 0.32
      : Math.max(64, Math.abs(from.project(camera).y - screen.y) * 5 * height)
    next = aboveFloor({ ...lamp, ...lift(lamp.height - dy / ppm) })
  } else {
    d.projected.x += (2 * dx) / width
    d.projected.y -= (2 * dy) / height
    d.ray.setFromCamera(new Vector2(d.projected.x, d.projected.y), camera)
    if (!d.baseOffset) d.plane.constant = -lamp.height
    const point = d.ray.ray.intersectPlane(d.plane, new Vector3())
    if (!point) return
    const emitter = d.baseOffset ? sourceAtStand(lamp, point.add(d.baseOffset)) : point
    next = aboveFloor({ ...lamp, ...floorDrag(d, emitter) })
    if (!d.baseOffset && next.height !== lamp.height) {
      // The stand raised itself to clear the floor. The drag plane moved too.
      d.guide = undefined
      d.hit.fromArray(position(next))
      d.projected.copy(d.hit).project(camera)
    }
  }
  if (next.azimuth === lamp.azimuth && next.distance === lamp.distance && next.height === lamp.height)
    return
  if (d.mode === 'fixture' || d.mode === 'base') {
    // Keep the label beside the fixture even when it crosses the screen
    // centre or reaches its limits while the pointer continues past them.
    const to = new Vector3(...position(next)).project(camera)
    d.grip.x += ((to.x - screen.x) * width) / 2
    d.grip.y -= ((to.y - screen.y) * height) / 2
  } else {
    if (!lifting) d.grip.x += dx
    d.grip.y += dy
  }
  d.changed = true
  d.lamp = next
  // Pointer hits and the next drag start are in metres. Only convert
  // the patch sent to the editor back to the setup's base distance.
  const distance = clamp(next.distance / (next.stage?.scale ?? 1), innerRadius, 1.84)
  return { azimuth: next.azimuth, distance, height: next.height }
}

// Keep the name reachable when the pointer moves beyond the fixture's
// travel limits, without stretching the line beyond its visible length.
export function constrainGrip(
  grip: Point,
  anchor: Label,
  width: number,
  height: number,
  subject?: Bounds,
  previous?: Label,
  toolbarShift = 0,
): Label {
  const { w } = anchor
  const dx = grip.x + toolbarShift - anchor.x,
    dy = grip.y - anchor.y
  const scale = 150 / Math.max(150, Math.hypot(dx, dy))
  const x = clamp(anchor.x + dx * scale, w / 2 + 6, width - w / 2 - 6)
  // Slide under the corner controls instead of popping 48px at their edge.
  const space = Math.min(x - w / 2 - 124, width - 90 - x - w / 2)
  const top = 65 - clamp(space, 0, 48)
  const y = clamp(anchor.y + dy * scale, top, Math.max(top, height - 43))
  const desired = { x, y, w }
  if (!subject || !covers(desired, subject)) {
    if (grip.route) delete grip.route
    return desired
  }
  // Route a straight crossing around one edge, instead of jumping to the
  // opposite side of the face the moment it becomes fractionally closer.
  const left = subject.left - w / 2,
    right = subject.right + w / 2
  const upper = subject.top - 15,
    lower = subject.bottom + 15
  if (
    previous &&
    left >= w / 2 + 6 &&
    right <= width - w / 2 - 6 &&
    upper >= 65 &&
    lower <= height - 43
  ) {
    if (!grip.route) {
      const horizontal = previous.x <= left || previous.x >= right
      const low = horizontal ? y - upper < lower - y : x - left < right - x
      grip.route = { horizontal, low }
    }
    const { horizontal, low } = grip.route
    const via = horizontal ? (low ? upper : lower) : low ? left : right
    const [along, across, start, end] = horizontal ? [x, y, left, right] : [y, x, upper, lower]
    const offset = Math.abs(across - via),
      span = end - start
    const travel = (along - start) * (1 + (2 * offset) / span)
    const u = clamp(start + travel - offset, start, end)
    const v = across + Math.sign(via - across) * Math.min(travel, offset, span + 2 * offset - travel)
    return horizontal ? { x: u, y: v, w } : { x: v, y: u, w }
  }
  // At close zoom one or more edges may be out of reach.
  let best = desired,
    cost = Infinity
  for (const cx of [x, subject.left - w / 2, subject.right + w / 2]) {
    if (cx < w / 2 + 6 || cx > width - w / 2 - 6) continue
    for (const cy of [y, subject.top - 15, subject.bottom + 15]) {
      if (cy < toolbarEdge(cx, w, width) || cy > height - 43) continue
      const candidate = { x: cx, y: cy, w }
      if (covers(candidate, subject)) continue
      const drift = previous ? Math.hypot(cx - previous.x, cy - previous.y) : 0
      const penalty = Math.hypot(cx - x, cy - y) + drift * 0.8
      if (penalty < cost) {
        cost = penalty
        best = candidate
      }
    }
  }
  return best
}

// Pin the selected fixture first. Try each side, then successive rows,
// so even six lights with identical transforms can still be reached.
export function labelLayout(
  anchors: Label[],
  width: number,
  height: number,
  selected: number,
  fixed?: Label,
  previous?: Label[],
  subject?: Bounds,
  measurement?: Label,
  hardware: Point[] = [],
) {
  const placed: Label[] = measurement ? [measurement] : []
  const layout: Label[] = []
  // A backdrop fixture can be labelled by its stand. Reserve its actual
  // head as well so a nearby fill label still points to the right light.
  const occupied: Point[] = hardware.length ? [...anchors, ...hardware] : anchors
  // A coordinate readout replaces the bottom hint during a drag, freeing
  // one extra row for the most crowded layouts on smaller phones.
  const lastRow = height - (measurement ? 18 : 43)
  const order = anchors.map((_, i) => i).sort((a, b) => Number(b === selected) - Number(a === selected))
  const gap = clamp(Math.min(width, height) * 0.105, 23, 62)
  for (const i of order) {
    if (i === selected && fixed) {
      layout[i] = fixed
      placed.push(fixed)
      continue
    }
    const { x, y, w } = anchors[i]
    const side = x < width * 0.5 ? -1 : 1
    let best = { x, y, w },
      score = Infinity
    const old = previous?.[i]
    function consider(cx: number, cy: number, base: number) {
      if (cx < w / 2 + 6 || cx > width - w / 2 - 6 || cy < toolbarEdge(cx, w, width) || cy > lastRow)
        return
      const candidate = { x: cx, y: cy, w }
      if (covers(candidate, subject)) return
      const collision = placed.some((p) => overlaps(p, candidate))
      // Ease in the penalty for grazing a fixture's edge. One pixel of
      // viewport rounding should not send a label to the opposite side.
      let cover = 0
      for (const a of occupied) {
        const dx = w / 2 + gap * 0.65 - Math.abs(cx - a.x)
        const dy = gap * 0.84 - Math.abs(cy - a.y)
        if (dx > 0 && dy > 0) cover = Math.max(cover, Math.min(10, dx) * Math.min(10, dy) * 2)
      }
      const drift = old ? Math.min(165, Math.hypot(cx - old.x, cy - old.y) * 1.3) : 0
      const leader = Math.max(0, Math.hypot(cx - x, cy - y) - gap - w * 0.5)
      const cost =
        base + drift + (collision ? 10000 : 0) + cover * (old ? 0.52 : 1) + leader * (old ? 1.65 : 0.65)
      if (cost < score) {
        score = cost
        best = candidate
      }
    }
    for (const dir of [side, -side, 0]) {
      const cx = clamp(x + dir * (gap + w * 0.42), w / 2 + 7, width - w / 2 - 7)
      const top = toolbarEdge(cx, w, width)
      const bias = dir === side ? 0 : dir === 0 ? 14 : 18
      for (const row of [-1, 0, 1, -2, 2, -3, 3, -4, 4, -5, 5]) {
        const cy = clamp(y + row * 33, top, Math.max(top, height - 43))
        consider(cx, cy, Math.abs(row + 1) * 10 + bias)
      }
      // A silhouette edge can fall between the regular label rows.
      if (subject)
        for (const cy of [subject.top - 15, subject.bottom + 15])
          consider(cx, cy, Math.abs(cy - y + 33) * 0.33 + bias + 2)
    }
    // A stationary layout uses the preferred slots above. During an orbit,
    // try sliding along the obstacle before crossing the entire fixture.
    if (old && score > 16) {
      const px = clamp(old.x, w / 2 + 7, width - w / 2 - 7)
      const py = clamp(old.y, toolbarEdge(px, w, width), lastRow)
      const nearby = (cx: number, cy: number) => {
        const off = Math.abs(Math.abs(cx - x) - gap - w * 0.42)
        consider(cx, cy, 12 + 0.22 * off + 0.3 * Math.abs(cy - y + 33))
      }
      nearby(px, py)
      if (subject) {
        nearby(subject.left - w / 2, py)
        nearby(subject.right + w / 2, py)
        nearby(px, subject.top - 15)
        nearby(px, subject.bottom + 15)
      }
      for (const p of placed) {
        const offset = (w + p.w) / 2 + 5
        nearby(p.x - offset, py)
        nearby(p.x + offset, py)
        nearby(px, p.y - 32)
        nearby(px, p.y + 32)
      }
    }
    // On short screens, use the open space between the two toolbars
    // for a high light before drawing a long line across a lower fixture.
    if (y < 90 && width < 440) {
      consider(124 + w / 2, 17, 20)
      consider(width - 90 - w / 2, 17, 20)
    }
    // A stack of six or a close orbit may push every anchor off screen.
    // Fill empty edge slots before allowing two buttons to overlap.
    if (score >= 10000) {
      const xs = [w / 2 + 6, width - w / 2 - 6, width / 2]
      const ys = [17, 65, lastRow]
      if (subject) {
        xs.push(subject.left - w / 2, subject.right + w / 2)
        ys.push(subject.top - 15, subject.bottom + 15)
      }
      for (const p of placed) {
        const offset = (w + p.w) / 2 + 5
        xs.push(p.x - offset, p.x + offset)
        ys.push(p.y - 32, p.y + 32)
      }
      for (const cx of xs) for (const cy of ys) consider(cx, cy, 350 + Math.hypot(cx - x, cy - y) * 0.1)
    }
    placed.push(best)
    layout[i] = best
  }
  return layout
}
