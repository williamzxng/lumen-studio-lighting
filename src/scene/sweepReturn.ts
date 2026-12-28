import { Color, Matrix3, Vector3 } from 'three'

type Source = {
  origin: Vector3
  normal: Vector3
  side: Vector3
  up: Vector3
  radiance: Color
  cutoff: number
  shape: number
}

// Fixed equal-solid-angle quadrature around the cast. The sphere sees
// the floor, the curved cyclorama and an open ceiling. Work in set space:
// a camera orbit must never change the sample positions on the paper.
const rings = 24,
  sectors = 32,
  castHeight = 1.39
function paperPoints(yc: number, spread = 1) {
  const points = []
  const delta = new Vector3()
  const wall = 2.55 * spread
  const core = wall - 0.7
  for (let row = 0; row < rings; row++) {
    const y = (2 * (row + 0.5)) / rings - 1
    const r = Math.sqrt(1 - y * y)
    for (let i = 0; i < sectors; i++) {
      const a = (2 * Math.PI * (i + (row % 2 ? 0.75 : 0.25))) / sectors
      const x = r * Math.cos(a),
        z = r * Math.sin(a)
      const bound = wall / Math.max(Math.abs(x), Math.abs(z))
      if (y > 0 && yc + bound * y >= 7) continue
      let hi = y < 0 ? Math.min(-yc / y, bound) : bound,
        lo = 0
      // Signed offset from the 70 cm rounded core in intersect.glsl.
      const offset = (t: number) =>
        delta.set(
          Math.sign(x) * Math.max(0, t * Math.abs(x) - core),
          Math.min(0, yc + t * y - 0.7),
          Math.sign(z) * Math.max(0, t * Math.abs(z) - core),
        )
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2
        if (offset(mid).lengthSq() < 0.49) lo = mid
        else hi = mid
      }
      const n = offset(hi).normalize().negate()
      points.push(x * hi, yc + y * hi, z * hi, n.x, n.y, n.z, x, y, z)
    }
  }
  return new Float32Array(points)
}
const castPoints = paperPoints(castHeight)
// Reuse the floor samples across both views and all lamp changes. A model
// on the floor sees a different solid angle than a bust on the column.
let floorSamples: { height: number; spread: number; points: Float32Array } | undefined
function pointsAt(height: number, spread: number) {
  if (height === castHeight && spread === 1) return castPoints
  const y = Math.min(6.999, Math.max(0.001, height))
  if (floorSamples?.height !== y || floorSamples.spread !== spread)
    floorSamples = { height: y, spread, points: paperPoints(y, spread) }
  return floorSamples.points
}
const origin = new Vector3(),
  normal = new Vector3()
const weights = new Float64Array(6)

// Irradiance at the bust from a single reflection off the sweep. Integrate
// each light in linear RGB and keep one value per face of an ambient cube.
// The scan's own interreflections are already in its baked bounce field.
export function sweepReturn(
  positive: Matrix3,
  negative: Matrix3,
  inverseSet: Matrix3,
  paper: Color,
  sources: Source[],
  count: number,
  height = castHeight,
  spread = 1,
) {
  const points = pointsAt(height, Math.max(1, spread))
  const plus = positive.elements,
    minus = negative.elements
  plus.fill(0)
  minus.fill(0)
  for (let k = 0; k < count; k++) {
    const source = sources[k]
    origin.copy(source.origin).applyMatrix3(inverseSet)
    normal.copy(source.normal).applyMatrix3(inverseSet)
    const size = (source.side.lengthSq() + source.up.lengthSq()) / 12
    // The integral of a tiny spot can be smaller than one sample. Broaden
    // its footprint for integration only, preserving total beam energy.
    const width = Math.max(0.032, 1 - source.cutoff)
    const power = (1 - source.cutoff) / width
    weights.fill(0)
    for (let i = 0; i < points.length; i += 9) {
      const x = origin.x - points[i],
        y = origin.y - points[i + 1],
        z = origin.z - points[i + 2]
      const nf = x * points[i + 3] + y * points[i + 4] + z * points[i + 5]
      if (nf <= 0) continue
      const d2 = x * x + y * y + z * z
      const inv = 1 / Math.sqrt(d2)
      let emit = source.shape > 1.5 ? 1 : -(x * normal.x + y * normal.y + z * normal.z) * inv
      if (emit <= 1 - width) continue
      if (source.cutoff > 0) {
        const f = Math.min(1, (emit + width - 1) / (0.87 * width))
        emit *= power * f * f * (3 - 2 * f)
      }
      const intensity = (emit * nf * inv) / (d2 + size)
      for (let j = 0; j < 3; j++) {
        const cos = points[i + j + 6]
        weights[cos >= 0 ? j : j + 3] += Math.abs(cos) * intensity
      }
    }
    const light = source.radiance
    const scale = (4 * 0.972) / (rings * sectors)
    for (let j = 0; j < 3; j++) {
      const c = j * 3,
        up = scale * weights[j],
        down = scale * weights[j + 3]
      plus[c] += light.r * paper.r * up
      plus[c + 1] += light.g * paper.g * up
      plus[c + 2] += light.b * paper.b * up
      minus[c] += light.r * paper.r * down
      minus[c + 1] += light.g * paper.g * down
      minus[c + 2] += light.b * paper.b * down
    }
  }
}
