import type { BakeMesh } from './importLighting.ts'

// In fitted studio metres. These budgets limit extra geometry only. For
// example, a large unindexed STL may already contain 300,000 corners.
const maxVertices = 175_000
const maxTriangles = 325_000
const target = 0.0025

function squaredDistance(p: Float32Array, a: number, b: number) {
  const x = p[a * 3] - p[b * 3]
  const y = p[a * 3 + 1] - p[b * 3 + 1]
  const z = p[a * 3 + 2] - p[b * 3 + 2]
  return x * x + y * y + z * z
}

// Match the two signed bands of prepare-museum.py on the measured surface.
// Never infer curvature from the artificial midpoints or modify positions.
function curvature({ position, normal, index }: BakeMesh) {
  const count = position.length / 3
  const relief = new Uint8Array(count * 2).fill(128)
  // The outgoing half-edges of a consistently wound mesh describe one
  // ring. Separate triangle corners (common in CAD) have no usable ring.
  const start = new Uint32Array(count + 1)
  for (const i of index) start[i + 1]++
  if (!start.some((n) => n >= 3)) return relief
  for (let i = 1; i <= count; i++) start[i] += start[i - 1]
  const cursor = start.slice()
  const ring = new Uint32Array(index.length)
  const weights = new Float32Array(index.length)
  const confidence = new Float32Array(count)
  let active = false
  for (let j = 0; j < index.length; j++) {
    const a = index[j],
      b = index[j % 3 === 2 ? j - 2 : j + 1]
    const slot = cursor[a]++
    ring[slot] = b
    const distance = Math.sqrt(squaredDistance(position, a, b))
    confidence[a] += distance
    // Do not diffuse across a hard fold or across a duplicated seam.
    const cosine =
      normal[a * 3] * normal[b * 3] +
      normal[a * 3 + 1] * normal[b * 3 + 1] +
      normal[a * 3 + 2] * normal[b * 3 + 2]
    if (cosine > 0.6 && distance > 0) weights[slot] = 1 / Math.max(0.0004, distance)
  }
  for (let i = 0; i < count; i++) {
    let total = 0,
      usable = 0
    for (let k = start[i]; k < start[i + 1]; k++) {
      total += weights[k]
      if (weights[k]) usable++
    }
    // A centimetre-wide facet is not evidence of a local ridge. A dense
    // scan retains its full signal while coarse, uneven patches fade out.
    const degree = start[i + 1] - start[i]
    const spacing = confidence[i] / degree
    confidence[i] =
      usable < 3 ? 0 : Math.min(1, 0.002 / spacing) * Math.max(0, Math.min(1, (0.01 - spacing) / 0.005))
    if (!confidence[i]) continue
    active = true
    for (let k = start[i]; k < start[i + 1]; k++) weights[k] *= 0.55 / total
  }
  if (!active) return relief
  let current = position.slice(),
    next = position.slice()
  const previous = new Float32Array(count)
  for (let step = 1; step <= 39; step++) {
    for (let i = 0; i < count; i++) {
      if (!confidence[i]) continue
      const a = i * 3
      let x = current[a],
        y = current[a + 1],
        z = current[a + 2]
      for (let k = start[i]; k < start[i + 1]; k++) {
        const b = 3 * ring[k],
          w = weights[k]
        x += (current[b] - current[a]) * w
        y += (current[b + 1] - current[a + 1]) * w
        z += (current[b + 2] - current[a + 2]) * w
      }
      next[a] = x
      next[a + 1] = y
      next[a + 2] = z
      if (step !== 1 && step !== 6 && step !== 39) continue
      const height =
        (x - position[a]) * normal[a] +
        (y - position[a + 1]) * normal[a + 1] +
        (z - position[a + 2]) * normal[a + 2]
      if (step !== 1) {
        const band = Math.tanh((previous[i] - height) * (step === 6 ? 3500 : 710))
        relief[i * 2 + (step === 6 ? 0 : 1)] = Math.round(127.5 * (1 + confidence[i] * band))
      }
      previous[i] = height
    }
    const swap = current
    current = next
    next = swap
  }
  return relief
}

// Encode by index, never by location. Coincident UV or normal seams must
// interpolate their own attributes. The key fits exactly in a JS number.
const edgeKey = (a: number, b: number) => Math.min(a, b) * maxVertices + Math.max(a, b)

export function refineSurface(mesh: BakeMesh) {
  const relief = curvature(mesh)
  const original = mesh.position.length / 3
  let vertices = original,
    index = mesh.index
  const ends = new Uint32Array(index.length / 3)
  for (let i = 0; i < ends.length; i++) ends[i] = 3 * (i + 1)
  if (vertices >= maxVertices || index.length >= maxTriangles * 3) {
    return { edges: new Uint32Array(0), index, ends, relief }
  }
  const p = new Float32Array(maxVertices * 3)
  p.set(mesh.position)
  const pairs = new Uint32Array((maxVertices - original) * 2)
  let written = 0
  for (let pass = 0; pass < 10 && vertices < maxVertices && index.length < 3 * maxTriangles; pass++) {
    // Halve the longest edges first, so a few very large faces can be split
    // repeatedly before the many near-target edges consume the budget.
    let longest = 0
    for (let j = 0; j < index.length; j++) {
      const b = index[j % 3 === 2 ? j - 2 : j + 1]
      longest = Math.max(longest, squaredDistance(p, index[j], b))
    }
    if (longest <= target * target) break
    const threshold = Math.max(target * target, longest / 4)
    // Splitting an edge adds one face per occurrence, even on a
    // non-manifold edge. Charge all uses together to avoid T-junctions.
    const uses = new Map<number, number>()
    let cost = 0
    for (let j = 0; j < index.length; j++) {
      const a = index[j],
        b = index[j % 3 === 2 ? j - 2 : j + 1]
      if (squaredDistance(p, a, b) <= threshold) continue
      const key = edgeKey(a, b)
      uses.set(key, (uses.get(key) ?? 0) + 1)
      cost++
    }
    const limited = uses.size + vertices > maxVertices || cost + index.length / 3 > maxTriangles
    const length = (key: number) => squaredDistance(p, Math.floor(key / maxVertices), key % maxVertices)
    const order = limited ? Array.from(uses.keys()).sort((a, b) => length(b) - length(a)) : uses.keys()
    let faces = index.length / 3
    for (const key of order) {
      const n = uses.get(key)!
      if (faces + n > maxTriangles) continue
      const a = Math.floor(key / maxVertices),
        b = key % maxVertices
      pairs[written++] = a
      pairs[written++] = b
      for (let k = 0; k < 3; k++) p[vertices * 3 + k] = (p[a * 3 + k] + p[b * 3 + k]) * 0.5
      uses.set(key, -vertices++)
      faces += n
      if (vertices === maxVertices || faces === maxTriangles) break
    }
    if (faces === index.length / 3) break
    const output = new Uint32Array(faces * 3)
    let offset = 0
    function face(a: number, b: number, c: number) {
      output[offset++] = a
      output[offset++] = b
      output[offset++] = c
    }
    // Negative entries in uses now carry the actual midpoint index.
    const midpoint = (a: number, b: number) => Math.max(0, -(uses.get(edgeKey(a, b)) ?? 0))
    function one(a: number, b: number, c: number, m: number) {
      face(a, m, c)
      face(m, b, c)
    }
    function two(a: number, b: number, c: number, m: number, n: number) {
      face(m, b, n)
      // Split the remaining quad along its shorter diagonal.
      if (squaredDistance(p, a, n) < squaredDistance(p, c, m)) {
        face(a, m, n)
        face(a, n, c)
      } else {
        face(a, m, c)
        face(c, m, n)
      }
    }
    let source = 0
    for (let j = 0; j < index.length; j += 3) {
      const a = index[j],
        b = index[j + 1],
        c = index[j + 2]
      const x = midpoint(a, b),
        y = midpoint(b, c),
        z = midpoint(c, a)
      if (x && y && z) {
        face(a, x, z)
        face(b, y, x)
        face(c, z, y)
        face(x, y, z)
      } else if (x && y) two(a, b, c, x, y)
      else if (y && z) two(b, c, a, y, z)
      else if (z && x) two(c, a, b, z, x)
      else if (x) one(a, b, c, x)
      else if (y) one(b, c, a, y)
      else if (z) one(c, a, b, z)
      else face(a, b, c)
      if (j + 3 === ends[source]) ends[source++] = offset
    }
    index = output
    if (limited) break
  }
  return { edges: pairs.slice(0, written), index, ends, relief }
}
