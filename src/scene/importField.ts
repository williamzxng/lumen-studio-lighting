// Browser equivalent of scripts/distance-field.cpp. Work in voxel coordinates
// until the final logarithmic encoding, which field.glsl decodes in metres.
import type { BakeMesh } from './importLighting.ts'

type Triple = [number, number, number]
export type ImportField = { data: Uint8Array; size: Triple; min: Triple; extent: Triple }
const padding = 6
const side = 256
const band = 1.65
const far = 100

function bounds(position: Float32Array, index: Uint32Array) {
  if (
    !index.length ||
    index.length % 3 ||
    position.length % 3 ||
    position.length > 900000 ||
    index.length > 450000
  )
    throw new RangeError('Invalid distance field mesh')
  const low: Triple = [Infinity, Infinity, Infinity]
  const high: Triple = [-Infinity, -Infinity, -Infinity]
  for (let j = 0; j < index.length; j++) {
    const i = index[j] * 3
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], position[i + k])
      high[k] = Math.max(high[k], position[i + k])
    }
  }
  const spans = low.map((v, i) => high[i] - v)
  const longest = Math.max(...spans)
  if (!(longest > 0) || !Number.isFinite(longest)) throw new RangeError('Invalid distance field bounds')
  // The importer fits subjects before baking. The two dense arrays occupy
  // at most 256³ × 5 bytes, regardless of aspect ratio or source units.
  const pitch = Math.max(0.0016, longest / (side - 2 * padding))
  const size = spans.map((d) => Math.min(side, Math.ceil(d / pitch) + 2 * padding)) as Triple
  const extent = size.map((d) => d * pitch) as Triple
  const min = low.map((v, k) => v - (extent[k] - spans[k]) / 2) as Triple
  const grid = new Float32Array(position.length)
  for (let j = 0; j < position.length; j++) grid[j] = (position[j] - min[j % 3]) / pitch - 0.5
  return { grid, size, pitch, extent, min }
}

// For each ray, toggle on triangle crossings. A tiny, consistent offset keeps
// samples off shared edges and vertices of regularly tessellated CAD surfaces.
function crossings(
  grid: Float32Array,
  a: number,
  b: number,
  c: number,
  axis: number,
  stride: Triple,
  hits: Uint8Array,
) {
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3
  const x0 = grid[a + u],
    y0 = grid[a + v]
  const bx = grid[b + u] - x0,
    by = grid[b + v] - y0
  const cx = grid[c + u] - x0,
    cy = grid[c + v] - y0
  const det = bx * cy - by * cx
  if (Math.abs(det) < 1e-10) return
  const inv = 1 / det,
    sx = stride[u],
    sy = stride[v],
    sz = stride[axis]
  const left = Math.ceil(Math.min(0, bx, cx) + x0 - 1e-5),
    right = Math.floor(Math.max(0, bx, cx) + x0 - 1e-5)
  const top = Math.ceil(Math.min(0, by, cy) + y0 - 3e-5),
    bottom = Math.floor(Math.max(0, by, cy) + y0 - 3e-5)
  const z0 = grid[a + axis],
    bz = grid[b + axis] - z0,
    cz = grid[c + axis] - z0
  for (let y = top; y <= bottom; y++) {
    const dy = y + 3e-5 - y0
    for (let x = left; x <= right; x++) {
      const dx = x + 1e-5 - x0
      const s = (dx * cy - dy * cx) * inv
      if (s < 0 || s > 1) continue
      const t = (dy * bx - dx * by) * inv
      if (t < 0 || s + t > 1) continue
      hits[x * sx + y * sy + Math.ceil(z0 + s * bz + t * cz) * sz] ^= 1 << axis
    }
  }
}

function segment(d2: number, dot: number, length2: number) {
  if (dot <= 0) return d2
  return dot >= length2 ? d2 - 2 * dot + length2 : d2 - (dot * dot) / length2
}

// Scan down the dominant normal axis. Clipping each column to the plane's
// narrow band avoids iterating an entire cube for a large diagonal triangle.
function seed(grid: Float32Array, a: number, b: number, c: number, stride: Triple, dist: Float32Array) {
  const ux = grid[b] - grid[a],
    uy = grid[b + 1] - grid[a + 1],
    uz = grid[b + 2] - grid[a + 2]
  const vx = grid[c] - grid[a],
    vy = grid[c + 1] - grid[a + 1],
    vz = grid[c + 2] - grid[a + 2]
  const nx = Math.abs(uy * vz - uz * vy),
    ny = Math.abs(uz * vx - ux * vz),
    nz = Math.abs(ux * vy - uy * vx)
  const z = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2
  const x = (z + 1) % 3,
    y = (z + 2) % 3
  const ax = grid[a + x],
    ay = grid[a + y],
    az = grid[a + z]
  const bx = grid[b + x] - ax,
    by = grid[b + y] - ay,
    bz = grid[b + z] - az
  const cx = grid[c + x] - ax,
    cy = grid[c + y] - ay,
    cz = grid[c + z] - az
  const det = bx * cy - by * cx
  if (Math.abs(det) < 1e-10) return
  const dx = (bz * cy - by * cz) / det,
    dy = (bx * cz - bz * cx) / det
  const slope = 1 + dx * dx + dy * dy
  const radius = band * Math.sqrt(slope)
  const left = Math.ceil(ax + Math.min(0, bx, cx) - band),
    right = Math.floor(ax + Math.max(0, bx, cx) + band)
  const top = Math.ceil(ay + Math.min(0, by, cy) - band),
    bottom = Math.floor(ay + Math.max(0, by, cy) + band)
  const lo = Math.ceil(az + Math.min(0, bz, cz) - band),
    hi = Math.floor(az + Math.max(0, bz, cz) + band)
  const sx = stride[x],
    sy = stride[y],
    sz = stride[z]
  const bb = bx * bx + by * by + bz * bz,
    cc = cx * cx + cy * cy + cz * cz,
    bc = bx * cx + by * cy + bz * cz
  const denom = det * det * slope
  for (let j = top; j <= bottom; j++) {
    const py = j - ay
    for (let i = left; i <= right; i++) {
      const px = i - ax
      const plane = az + px * dx + py * dy
      const first = Math.max(lo, Math.ceil(plane - radius)),
        last = Math.min(hi, Math.floor(plane + radius))
      const ub = px * bx + py * by,
        uc = px * cx + py * cy,
        xy = px * px + py * py
      let p = i * sx + j * sy + first * sz
      for (let k = first; k <= last; k++, p += sz) {
        const plane2 = ((k - plane) * (k - plane)) / slope
        if (plane2 >= dist[p]) continue
        const pz = k - az,
          pb = ub + pz * bz,
          pc = uc + pz * cz
        const s = pb * cc - pc * bc,
          t = pc * bb - pb * bc
        if (s >= 0 && t >= 0 && s + t <= denom) dist[p] = plane2
        else {
          const d2 = xy + pz * pz
          const edge = Math.min(
            segment(d2, pb, bb),
            segment(d2, pc, cc),
            segment(d2 - 2 * pb + bb, pc - pb + bb - bc, cc + bb - 2 * bc),
          )
          if (edge < dist[p]) dist[p] = Math.max(0, edge)
        }
      }
    }
  }
}

function classify(size: Triple, stride: Triple, hits: Uint8Array) {
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3
    const bit = 1 << axis,
      step = stride[axis],
      length = size[axis] * step
    for (let y = 0; y < size[v]; y++)
      for (let x = 0; x < size[u]; x++) {
        const start = y * stride[v] + x * stride[u],
          end = start + length
        let mask = 0
        for (let j = start; j < end; j += step) {
          mask ^= hits[j] & bit
          hits[j] = (hits[j] & ~bit) | mask
        }
        // On open meshes an unpaired crossing must not fill the half-space
        // behind a sheet. Ignore that ray, trusting the other two axes instead.
        if (mask) for (let j = start; j < end; j += step) hits[j] &= ~bit
      }
  }
}

// Solve |grad d| = 1 in the eight upwind octants, leaving exact near-surface
// samples alone. At each pass we only need the three incoming neighbours.
function sweep(d: Float32Array, size: Triple, dir: number, reach: number) {
  const [w, h, depth] = size
  const dx = dir & 1 ? -1 : 1,
    dy = dir & 2 ? -1 : 1,
    dz = dir & 4 ? -1 : 1
  const row = w * dy,
    plane = w * h * dz
  for (let z = dz > 0 ? 1 : depth - 2; z >= 0 && z < depth; z += dz) {
    for (let y = dy > 0 ? 1 : h - 2; y >= 0 && y < h; y += dy) {
      let p = (z * h + y) * w + (dx > 0 ? 1 : w - 2)
      for (let x = 1; x < w; x++, p += dx) {
        if (d[p] <= 1.6) continue
        let a = d[p - dx],
          b = d[p - row],
          c = d[p - plane],
          tmp
        if (a > b) {
          tmp = a
          a = b
          b = tmp
        }
        if (b > c) {
          tmp = b
          b = c
          c = tmp
        }
        if (a > b) {
          tmp = a
          a = b
          b = tmp
        }
        if (a > reach || d[p] <= a + 0.57) continue
        let t = a + 1
        if (b < t) {
          t = 0.5 * (a + b + Math.sqrt(2 - (a - b) ** 2))
          if (c < t)
            t = (a + b + c + Math.sqrt(Math.max(0, 3 - (a - b) ** 2 - (b - c) ** 2 - (c - a) ** 2))) / 3
        }
        if (t < d[p]) d[p] = t
      }
    }
  }
}

export function bakeField({ position, index }: BakeMesh): ImportField {
  const { grid, size, extent, min, pitch } = bounds(position, index)
  const stride: Triple = [1, size[0], size[0] * size[1]]
  const length = stride[2] * size[2]
  // Bound projected work independently of the triangle count. Thousands of
  // overlapping full-size faces otherwise defeat the importer's vertex limits.
  const span = (a: number, b: number, c: number) =>
    Math.max(grid[a], grid[b], grid[c]) - Math.min(grid[a], grid[b], grid[c]) + 4
  let budget = 65000000
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3
    const dx = span(a, b, c)
    const dy = span(a + 1, b + 1, c + 1)
    const dz = span(a + 2, b + 2, c + 2)
    budget -= dx * dy + dy * dz + dz * dx
    if (budget < 0) throw new RangeError('Distance field work limit exceeded')
  }
  const data = new Uint8Array(length)
  const dist = new Float32Array(length).fill(band ** 2)
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3
    for (let k = 0; k < 3; k++) crossings(grid, a, b, c, k, stride, data)
    seed(grid, a, b, c, stride, dist)
  }
  let seeds = 0
  for (let i = 0; i < length; i++) {
    if (dist[i] < 2.72) {
      dist[i] = Math.sqrt(dist[i])
      seeds++
    } else dist[i] = far
  }
  if (!seeds) throw new RangeError('No triangle surfaces in distance field')
  classify(size, stride, data)
  for (let pass = 0; pass < 8; pass++) sweep(dist, size, pass, 0.09 / pitch)
  for (let i = 0; i < length; i++) {
    const votes = data[i]
    // At least two of three bits set is a majority of the axis scans.
    const inside = (votes & (votes - 1)) !== 0
    const level = Math.min(127, Math.round(31.75 * Math.log2(1 + (dist[i] * pitch) / 0.006)))
    data[i] = 128 + (inside ? -level : level)
  }
  return { data, size, min, extent }
}
