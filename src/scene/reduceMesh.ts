import { MeshoptSimplifier as simplify } from 'meshoptimizer/simplifier'
import type { MeshSource } from './clay.ts'

// Work only on typed arrays in the import worker. A material boundary owns
// separate vertices in the loader, even when positions coincide.
function materialSlots(mesh: MeshSource) {
  const slots = new Uint16Array(mesh.position.length / 3)
  if (mesh.surface) {
    for (const { start, count, slot } of mesh.surface.groups) {
      for (let i = start; i < start + count; i++) slots[mesh.index[i]] = slot
    }
  }
  return slots
}

function compact(mesh: MeshSource, index: Uint32Array): MeshSource {
  // compactMesh rewrites the index in place, in order of first use.
  const [remap, count] = simplify.compactMesh(index)
  function copy(array: Float32Array, stride: number) {
    const out = new Float32Array(count * stride)
    for (let i = 0; i < remap.length; i++) {
      const dest = remap[i]
      if (dest >= count) continue
      for (let k = 0; k < stride; k++) out[dest * stride + k] = array[i * stride + k]
    }
    return out
  }
  const s = mesh.surface
  return {
    ...mesh,
    index: index.buffer instanceof ArrayBuffer ? (index as Uint32Array<ArrayBuffer>) : index.slice(),
    position: copy(mesh.position, 3),
    normal: copy(mesh.normal, 3),
    surface: s && { ...s, uv: copy(s.uv, 2), second: copy(s.second, 2), tint: copy(s.tint, 3) },
  }
}

// OBJ/STL and some GLBs repeat all three corners of every triangle.
// Reconnect those triangles without merging UV islands or sharp edges.
function weld(mesh: MeshSource) {
  const { position, normal, index, surface } = mesh
  const slot = materialSlots(mesh)
  const locations = simplify.generatePositionRemap(position, 3)
  const remap = new Uint32Array(locations.length)
  const first = new Int32Array(locations.length).fill(-1)
  const next = new Int32Array(locations.length)
  const summed = new Float32Array(normal.length)
  const expanded = position.length === index.length * 3
  function same(a: Float32Array, i: number, j: number, n: number) {
    for (let k = 0; k < n; k++) if (a[i * n + k] !== a[j * n + k]) return false
    return true
  }
  for (let i = 0; i < locations.length; i++) {
    const root = locations[i]
    let match = i
    // Bound work on pathological stacks of coincident, unrelated corners.
    for (let j = first[root], n = 0; j >= 0 && n < 24; j = next[j], n++) {
      if (slot[i] !== slot[j]) continue
      if (
        surface &&
        (!same(surface.uv, i, j, 2) || !same(surface.second, i, j, 2) || !same(surface.tint, i, j, 3))
      )
        continue
      const dot =
        normal[i * 3] * normal[j * 3] +
        normal[i * 3 + 1] * normal[j * 3 + 1] +
        normal[i * 3 + 2] * normal[j * 3 + 2]
      if (dot < (expanded ? 0.9 : 0.99999)) continue
      match = j
      break
    }
    if (match === i) {
      next[i] = first[root]
      first[root] = i
    }
    remap[i] = match
    for (let k = 0; k < 3; k++) summed[3 * match + k] += normal[3 * i + k]
  }
  for (let i = 0; i < index.length; i++) index[i] = remap[index[i]]
  const result = compact({ ...mesh, normal: summed }, index)
  const normals = result.normal
  for (let i = 0; i < normals.length; i += 3) {
    const n = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    for (let k = 0; k < 3; k++) normals[i + k] /= n
  }
  return result
}

// Pin the six extrema to preserve the fitted dimensions, pivot and contact
// point. Shared material boundaries must survive on both sides of a seam.
function constraints(mesh: MeshSource, slot: Uint16Array) {
  const p = mesh.position
  const locations = simplify.generatePositionRemap(p, 3)
  const locks = new Uint8Array(locations.length)
  const extrema = new Int32Array(6).fill(0)
  for (let i = 0; i < locations.length; i++) {
    const j = locations[i]
    if (i !== j) {
      if (slot[i] !== slot[j]) locks[i] = locks[j] = 1
      else if (mesh.surface) {
        // In permissive mode preserve seams while allowing collapses along them.
        if (!locks[i]) locks[i] = 2
        if (!locks[j]) locks[j] = 2
      }
    }
    for (let k = 0; k < 3; k++) {
      if (p[3 * i + k] < p[3 * extrema[k] + k]) extrema[k] = i
      if (p[3 * i + k] > p[3 * extrema[k + 3] + k]) extrema[k + 3] = i
    }
  }
  for (const i of extrema) locks[i] = 1
  return locks
}

function reduce(mesh: MeshSource, limit: number) {
  const { position, normal, index, surface } = mesh
  const slot = materialSlots(mesh)
  const locks = constraints(mesh, slot)
  const weights = [0.5, 0.5, 0.5]
  if (surface) weights.push(1, 1, 1, 1, 1, 1, 1)
  const stride = weights.length
  let attributes = normal
  if (surface) {
    attributes = new Float32Array(slot.length * stride)
    for (let i = 0; i < slot.length; i++) {
      const j = i * stride
      for (let k = 0; k < 3; k++) {
        attributes[j + k] = normal[i * 3 + k]
        attributes[j + k + 7] = surface.tint[i * 3 + k]
      }
      for (let k = 0; k < 2; k++) {
        attributes[j + 3 + k] = surface.uv[i * 2 + k]
        attributes[j + 5 + k] = surface.second[i * 2 + k]
      }
    }
  }
  const target = limit * 3
  const run = (relax: boolean) =>
    simplify.simplifyWithAttributes(
      index,
      position,
      3,
      attributes,
      stride,
      weights,
      locks,
      target,
      relax ? 0.05 : 0.02,
      relax ? ['Permissive'] : [],
    )[0]
  let result = run(false)
  if (result.length > target) result = run(true)
  if (!result.length || result.length > target) throw new Error('No safe reduction')
  if (surface) {
    // Each triangle still references the original attribute records.
    // Rebuild draw ranges from the surviving triangles, never old offsets.
    const groups: typeof surface.groups = []
    const seen = new Set<number>()
    for (let i = 0; i < result.length; i += 3) {
      const id = slot[result[i]]
      if (id !== slot[result[i + 1]] || id !== slot[result[i + 2]]) throw new Error('Mixed material')
      const last = groups.at(-1)
      if (last?.slot === id) last.count += 3
      else groups.push({ start: i, count: 3, slot: id })
      seen.add(id)
    }
    if (groups.length > 256 || seen.size !== surface.slots.length) throw new Error('Lost material')
    return compact({ ...mesh, surface: { ...surface, groups } }, result)
  }
  return compact(mesh, result)
}

export async function reduceMesh(source: MeshSource, limit: number, vertices: number) {
  await simplify.ready
  const mesh = weld(source)
  let reduced = mesh.index.length > limit * 3 ? reduce(mesh, limit) : mesh
  // Disconnected geometry may still have three unique vertices per face.
  if (reduced.position.length > vertices * 3) reduced = reduce(mesh, Math.floor(vertices / 3))
  if (reduced.position.length > vertices * 3 || reduced.index.length > limit * 3)
    throw new Error('Mesh too large')
  return reduced
}
