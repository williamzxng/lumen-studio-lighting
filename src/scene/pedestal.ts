import * as T from 'three'
import { baseHeight, plinthRadius, type StageSettings } from './subject.ts'

// Turned stone in millimetres, from the recessed foot up to the flat seat.
// Pairs close to a corner keep the highlight confined to the eased edge.
// prettier-ignore
const foot = [
  [188, 0], [190, 0], [191, 1], [191, 7],
  [192, 8], [199, 8], [201, 8.5], [204, 11], [205, 13],
  [205, 43], [204.5, 45], [202, 48], [199, 49],
  [191, 49], [188, 50], [187, 52], [187, 57],
  [188, 59], [191, 61], [192, 64], [191, 67], [187, 71],
  [179, 75], [175, 80], [173, 86], [173, 91],
  [176, 92], [177, 94], [177, 99], [176, 101], [172, 102],
]
// prettier-ignore
const crown = [
  [157, 932], [162, 934], [163, 936], [163, 942], [162, 944],
  [159, 945], [159, 949], [161, 954], [166, 959], [175, 964],
  [182, 967], [185, 970], [185, 973], [184, 975],
  [180, 976], [180, 983], [182, 985], [197, 985], [200, 986],
  [204, 990], [205, 993], [205, 1032], [204, 1035], [201, 1039],
  [198, 1040], [193, 1040],
]
const shaft = [
  104, 113, 118, 121, 126, 132, 139, 144, 180, 345, 520, 695, 856, 888, 893, 900, 906, 911, 914, 922,
  930,
]
const flutes = 16
// Cluster samples at each arris to preserve a crisp land between the cuts.
const fullSection = [0, 0.075, 0.114, 0.218, 0.35, 0.5, 0.65, 0.782, 0.886, 0.925]
const compactSection = [0, 0.11, 0.3, 0.5, 0.7, 0.89]

// The mesh is scaled to the requested overall height by placePodium. Compensate
// inside the mesh so each moulding scales uniformly with the diameter instead.
// Even the shortest stand needs some shaft between the foot and the crown.
export function podiumTrim(stage: StageSettings) {
  return Math.min(3.75, stage.diameter / (2 * plinthRadius) / (stage.height / baseHeight))
}

const footTop = foot[foot.length - 1][1] / 1000
const crownBottom = crown[0][1] / 1000

export class PedestalGeometry extends T.BufferGeometry {
  private trim = 1
  private original?: { heights: Float32Array; normals: Float32Array }

  setTrim(trim: number) {
    if (trim === this.trim) return
    this.trim = trim
    const p = this.getAttribute('position')
    const n = this.getAttribute('normal')
    // Always resize from the original profile, including after many slider moves.
    const { heights, normals } = (this.original ??= {
      heights: Float32Array.from({ length: p.count }, (_, i) => p.getY(i)),
      normals: new Float32Array(n.array),
    })
    const shaftScale =
      (baseHeight - (footTop + baseHeight - crownBottom) * trim) / (crownBottom - footTop)
    const normal = new T.Vector3()
    for (let i = 0; i < p.count; i++) {
      // Recover the half-millimetre profile values at the joins and seat.
      const y = Math.round(heights[i] * 2000) / 2000
      if (y <= footTop) p.setY(i, y * trim)
      else if (y >= crownBottom) p.setY(i, baseHeight - (baseHeight - y) * trim)
      else p.setY(i, footTop * trim + (y - footTop) * shaftScale)
      normal.fromArray(normals, i * 3)
      if (trim !== 1) {
        normal.y /= y <= footTop || y >= crownBottom ? trim : shaftScale
        normal.normalize()
      }
      n.setXYZ(i, normal.x, normal.y, normal.z)
    }
    p.needsUpdate = n.needsUpdate = true
  }
}

export function pedestalGeometry(view: 'studio' | 'monitor' = 'studio') {
  // The 256 × 150 camera display always uses a lighter mesh. The editor
  // and the photograph keep full geometry at every zoom and during motion.
  const compact = view === 'monitor'
  const section = compact ? compactSection : fullSection
  const segments = flutes * section.length
  const position: number[] = [0, 0, 0]
  const indices: number[] = []
  const yScale = baseHeight / 1040
  const xScale = plinthRadius / 205
  const ring = (r: number, y: number, carved = false) => {
    const start = position.length / 3
    // The stonecutter's round-ended channel shallows towards each end.
    const v = Math.max(0, 144 - y, y - 888) / 26
    for (let i = 0; i < segments; i++) {
      const phase = section[i % section.length]
      const theta = ((Math.floor(i / section.length) + phase) * 2 * Math.PI) / flutes
      const u = (2 * phase - 1) / 0.84
      const cut = carved ? 8.1 * Math.max(0, 1 - u * u - v * v) : 0
      const radius = (r - cut) * xScale
      position.push(radius * Math.sin(theta), y * yScale, radius * Math.cos(theta))
      const a = start + i
      const b = start + ((i + 1) % segments)
      if (start === 1) indices.push(0, b, a)
      else indices.push(a - segments, b - segments, a, b - segments, b, a)
    }
  }
  const turned = (profile: number[][]) => {
    for (let i = 0; i < profile.length; i++) {
      const [r, y] = profile[i]
      // Retain both ends of the cylindrical faces, plus the flat seat.
      if (!compact || i % 2 === 0 || r === 205 || y === 1040) ring(r, y)
    }
  }
  turned(foot)
  const compactShaft = [104, 118, 139, 180, 520, 856, 893, 914, 930]
  for (const y of compact ? compactShaft : shaft) {
    const t = (y - 102) / (932 - 102)
    // A slight convex taper keeps the middle from looking pinched.
    ring(172 - t * 15 + 1.8 * Math.sin(t * Math.PI), y, true)
  }
  turned(crown)
  const centre = position.length / 3
  position.push(0, baseHeight, 0)
  for (let i = 0; i < segments; i++) {
    const top = centre - segments
    indices.push(top + i, top + ((i + 1) % segments), centre)
  }

  // Angle bisectors are independent of the spacing between rings. In
  // particular a long shaft section cannot flatten the narrow mouldings.
  const normals = new Float32Array(position.length)
  const vertex = (i: number, v: T.Vector3) => v.fromArray(position, i * 3)
  const point = new T.Vector3(),
    across = new T.Vector3(),
    up = new T.Vector3(),
    other = new T.Vector3()
  normals[1] = -1
  normals[centre * 3 + 1] = 1
  for (let i = 1; i < centre; i++) {
    const j = (i - 1) % segments
    vertex(i, point)
    const before = j === 0 ? i + segments - 1 : i - 1
    const after = j === segments - 1 ? i + 1 - segments : i + 1
    vertex(after, across).sub(point).normalize()
    vertex(before, other).sub(point).normalize()
    across.sub(other)
    vertex(Math.min(centre, i + segments), up)
      .sub(point)
      .normalize()
    vertex(Math.max(0, i - segments), other)
      .sub(point)
      .normalize()
    across
      .cross(up.sub(other))
      .normalize()
      .toArray(normals, i * 3)
  }
  const geometry = new PedestalGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  return geometry
}
