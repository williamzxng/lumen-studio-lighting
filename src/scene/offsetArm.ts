import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Fixture } from '../lighting.ts'
import { Parts, finishes as f, type Point } from './equipmentParts.ts'

type Section = { down: number; back: number }
const profiles = new Map<Fixture, Section[]>()

// Take the lower outline of each modifier in the centre plane of its
// stand. A handful of profile points describe even a deep octabox.
function profile(type: Fixture, head: T.Group) {
  const known = profiles.get(type)
  if (known) return known
  const points: Section[] = []
  for (const part of head.children) {
    if (!(part instanceof T.Mesh)) continue
    const geometry: T.BufferGeometry = part.geometry
    const index = geometry.index!
    const p = geometry.getAttribute('position')
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i)
      const b = index.getX(i % 3 === 2 ? i - 2 : i + 1)
      // Offset a micron so the cut never runs along a centre seam.
      const x = p.getX(a) - 1e-6
      const end = p.getX(b) - 1e-6
      if (x * end >= 0) continue
      const t = x / (x - end)
      const down = -T.MathUtils.lerp(p.getY(a), p.getY(b), t)
      if (down < 0) continue
      points.push({ down, back: T.MathUtils.lerp(p.getZ(a), p.getZ(b), t) + part.position.z })
    }
  }
  points.sort((a, b) => a.back - b.back || b.down - a.down)
  const hull: Section[] = []
  for (const c of points) {
    if (c.back === hull.at(-1)?.back) continue
    while (hull.length >= 2) {
      const a = hull.at(-2)!,
        b = hull.at(-1)!
      if ((b.down - a.down) * (c.back - b.back) > (c.down - b.down) * (b.back - a.back)) break
      hull.pop()
    }
    hull.push(c)
  }
  profiles.set(type, hull)
  return hull
}

// The upright slides as the last section of the mast. Offset it with
// two hinged rails only while the head is close to the post.
function rails() {
  const p = new Parts()
  const shaft = p.rod([0, 0, 1], [0, -1, 1], 0.016, f.satin, 12)
  const sleeve = p.rod([0, -0.5, 1], [0, -1, 1], 0.019, f.graphite, 12, true)
  const collar = p.rod([0, -0.5, 1], [0, -0.525, 1], 0.021, f.black, 12)
  const tube = [shaft, sleeve, collar]
  const nodes: Point[] = [
    [0, 0, 0],
    [0, 0, 1],
    [0, -1, 1],
    [0, -1, 0],
  ]
  for (const [i, node] of nodes.entries()) {
    const [, y, z] = node
    if (i % 2) p.rod(nodes[i - 1], node, 0.018, f.graphite, 12, true)
    p.rod([-0.025, y, z], [0.025, y, z], 0.027, f.black, 12)
    p.rod([-0.028, y, z], [0.028, y, z], 0.017, f.satin, 10)
    p.rod([-0.031, y, z], [0.031, y, z], 0.009, f.brass, 6)
  }
  return {
    rail: p.geometry(),
    upright: tube.reduce((sum, g) => sum + g.getAttribute('position').count, 0),
    uprightCount: tube.reduce((sum, g) => sum + g.index!.count, 0),
  }
}

const { rail, upright, uprightCount } = rails()
const source = rail.getAttribute('position')
const directions = rail.getAttribute('normal')

// Available tilt in radians before the yoke needs to follow the head.
// Large globes, broad hoods and barn-door hinges have less room to turn.
function tiltLimit(type: Fixture, height: number) {
  if (type.endsWith('box')) return 0.56 - 0.32 * T.MathUtils.smoothstep(height, 0.92, 1.45)
  if (type === 'Bare bulb') return 0.42 - 0.3 * T.MathUtils.smoothstep(height, 0.13, 0.28)
  return type === 'Fresnel' ? 0.38 : 0.42
}

// For a light pointed steeply down the pole would pass through the
// front cloth. Fold an offset grip around the lower lip as it approaches
// the stand. Both the photometric centre and the draggable base stay put.
export function offsetArm(type: Fixture, head: T.Group, lock: T.Mesh, pin: number) {
  const outline = profile(type, head)
  const rigid = lock.geometry as T.BufferGeometry
  const start = rigid.getAttribute('position').count
  const fixedCount = rigid.index!.count
  const deep = type.endsWith('box')
  const g = mergeGeometries([rigid, rail])!
  const vertices = g.getAttribute('position') as T.BufferAttribute
  const normals = g.getAttribute('normal') as T.BufferAttribute
  lock.geometry = g
  let lastReach = -1,
    lastDrop = -1,
    lastTurn = -1

  return (sine: number, mount: number, scale: number, height: number) => {
    const cosine = Math.sqrt(Math.max(0, 1 - sine * sine))
    const cut = pin * 0.8
    let intrusion = -1,
      lowest = 0,
      previousY = 0,
      previousZ = 0
    for (const p of outline) {
      const y = (p.down * head.scale.y) / scale
      const z = (mount - p.back * head.scale.z) / scale
      const drop = y * cosine + z * sine
      const rear = y * sine - z * cosine
      lowest = Math.max(lowest, drop)
      // Clip the profile at the lower edge of the tilt bracket.
      if (previousY > cut && drop < cut)
        intrusion = Math.max(
          intrusion,
          T.MathUtils.lerp(previousZ, rear, (previousY - cut) / (previousY - drop)),
        )
      intrusion = Math.max(intrusion, rear - 2 * Math.max(0, cut - drop))
      previousY = drop
      previousZ = rear
    }
    // The upper stage rises before it moves sideways. Separating its
    // travel from the tilt prevents a sudden drop at the clearance limit.
    const lift = T.MathUtils.smoothstep(height, 0.95, 1.23)
    const drop = T.MathUtils.lerp(pin, Math.max(pin, lowest + (deep ? 0.137 : 0.085)), lift)
    const shift = Math.max(0, intrusion + 0.045)
    const turn = Math.max(0, Math.asin(sine) - tiltLimit(type, head.scale.y))
    const c = Math.cos(turn),
      s = Math.sin(turn)
    const reach = Math.max(
      shift + T.MathUtils.smoothstep(shift, 0, 0.11) * (deep ? 0.061 : 0.04),
      pin * s + T.MathUtils.smoothstep(turn, 0, 0.24) * 0.068,
    )
    if (lastReach === reach && lastDrop === drop && lastTurn === turn) return drop * scale
    lastReach = reach
    lastDrop = drop
    lastTurn = turn
    // Share the tilt-lock draw. Only the rail ranges change as the
    // stand telescopes, with no buffer allocation during a drag.
    lock.rotation.x = -turn
    const gauge = deep ? 1.18 : 1
    const armRadius = gauge * Math.min(1, reach / 0.086)
    for (let i = 0; i < source.count; i++) {
      // The unit frame puts joints on rows 0 and -1, with the sleeve
      // at -0.5. Transform offsets around those joints into yoke space.
      const row = Math.round(source.getY(i) * 2) * 0.5,
        column = Math.round(source.getZ(i))
      const radius = i < upright ? gauge : armRadius
      const y = (source.getY(i) - row) * radius + row * drop - (1 + row) * pin * c
      const z = (source.getZ(i) - column) * radius + (column ? reach : row ? 0 : pin * s)
      vertices.setXYZ(start + i, source.getX(i) * radius, c * y - s * z, s * y + c * z)
      const ny = directions.getY(i),
        nz = directions.getZ(i)
      normals.setXYZ(start + i, directions.getX(i), c * ny - s * nz, s * ny + c * nz)
    }
    for (const attribute of [vertices, normals]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(start * 3, source.count * 3)
      attribute.needsUpdate = true
    }
    g.setDrawRange(0, reach > 0 ? g.index!.count : fixedCount + (drop > pin ? uprightCount : 0))
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return drop * scale
  }
}
