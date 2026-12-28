import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { readClay } from '../src/scene/clay.ts'
import type { BakeMesh } from '../src/scene/importLighting.ts'
import { refineSurface } from '../src/scene/importSurface.ts'

function flat(points: number[], faces: number[]): BakeMesh {
  const position = new Float32Array(points)
  const normal = new Float32Array(points.length)
  for (let i = 2; i < points.length; i += 3) normal[i] = 1
  return { position, normal, index: new Uint32Array(faces) }
}

function replay(mesh: BakeMesh, result: ReturnType<typeof refineSurface>) {
  const { edges, index, ends, relief } = result
  const original = mesh.position.length / 3
  const count = original + edges.length / 2
  assert.equal(relief.length, original * 2)
  assert.equal(ends.length, mesh.index.length / 3)
  assert.equal(ends.at(-1), index.length)
  assert(ends.every((n, i) => n % 3 === 0 && n > (ends[i - 1] ?? 0)))
  assert(count <= Math.max(original, 175_000))
  assert(index.length <= 3 * 325_000)
  assert(index.every((i) => i < count))
  const p = new Float32Array(count * 3)
  p.set(mesh.position)
  for (let j = 0; j < edges.length; j += 2) {
    const a = edges[j],
      b = edges[j + 1],
      v = original + j / 2
    assert(a < v && b < v && a !== b)
    for (let k = 0; k < 3; k++) p[3 * v + k] = (p[3 * a + k] + p[3 * b + k]) * 0.5
  }
  return p
}

test('shared midpoints preserve winding, source triangle ranges and planar area across passes', () => {
  const mesh = flat([0, 0, 0, 0.04, 0, 0, 0.04, 0.013, 0, 0, 0.013, 0], [0, 1, 2, 0, 2, 3])
  const before = structuredClone(mesh)
  const result = refineSurface(mesh)
  assert.deepEqual(mesh, before)
  assert.deepEqual(refineSurface(mesh), result)
  const p = replay(mesh, result)
  const { index, ends } = result
  const shared = new Map<number, number>()
  const area = [0, 0]
  for (let i = 0; i < index.length; i += 3) {
    const source = i < ends[0] ? 0 : 1
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3
    const cross = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1])
    assert(cross > 0)
    area[source] += cross / 2
    for (let k = 0; k < 3; k++) {
      const u = index[i + k],
        v = index[i + ((k + 1) % 3)]
      const x = p[u * 3],
        y = p[u * 3 + 1]
      assert.equal(p[u * 3 + 2], 0)
      assert(Math.hypot(x - p[v * 3], y - p[v * 3 + 1]) <= 0.002501)
      const side = y * 0.04 - x * 0.013
      assert(source ? side >= -1e-9 : side <= 1e-9)
      if (Math.abs(side) < 1e-9) shared.set(u, (shared.get(u) ?? 0) | (1 << source))
    }
  }
  assert(area.every((a) => Math.abs(a - (0.04 * 0.013) / 2) < 1e-9))
  assert(shared.size > 3 && Array.from(shared.values()).every((mask) => mask === 3))
})

test('coincident corners with separate indices preserve normal and texture seams, even on CAD triangles', () => {
  const points = [0, 0, 0, 0.008, 0, 0, 0, 0.008, 0]
  const mesh = flat([...points, ...points], [0, 1, 2, 3, 5, 4])
  for (let i = 11; i < 18; i += 3) mesh.normal[i] = -1
  const result = refineSurface(mesh)
  replay(mesh, result)
  assert(result.relief.every((v) => v === 128))
  const first = new Set(result.index.subarray(0, result.ends[0]))
  assert(first.size > 3)
  assert(result.index.subarray(result.ends[0]).every((v) => !first.has(v)))
})

test('vertex budget splits a shared edge on all its faces or leaves it untouched', () => {
  const mesh = flat([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0, 0.01, 0.01, 0], [0, 1, 2, 1, 3, 2])
  const full = new Float32Array(174_999 * 3)
  full.set(mesh.position)
  const source = { position: full, normal: full.map((_, i) => Number(i % 3 === 2)), index: mesh.index }
  const result = refineSurface(source)
  replay(source, result)
  assert.deepEqual([...result.edges], [1, 2])
  assert.deepEqual([...result.ends], [6, 12])
  const over = {
    ...source,
    position: new Float32Array(180_000 * 3),
    normal: new Float32Array(180_000 * 3),
  }
  const unchanged = refineSurface(over)
  assert.equal(unchanged.edges.length, 0)
  assert.deepEqual(unchanged.index, over.index)
  assert.deepEqual([...unchanged.ends], [3, 6])
})

test('triangle budget accounts for every use of non-manifold edges', () => {
  const mesh = flat([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], [])
  mesh.index = Uint32Array.from({ length: 120_000 * 3 }, (_, i) => i % 3)
  const result = refineSurface(mesh)
  replay(mesh, result)
  assert.equal(result.edges.length, 2)
  assert.equal(result.index.length, 240_000 * 3)
  assert(result.ends.every((n, i) => n === (i + 1) * 6))
})

test('both local detail bands distinguish a ridge and a recess, fading out on coarse patches', () => {
  function patch(height: number, spacing: number) {
    const points = [],
      faces = []
    for (let y = 0; y < 15; y++)
      for (let x = 0; x < 15; x++) {
        const i = y * 15 + x
        const z = height * Math.exp(-((x - 7) ** 2 + (y - 7) ** 2) / 8)
        points.push(x * spacing, y * spacing, z)
        if (x && y) faces.push(i - 16, i - 15, i, i - 16, i, i - 1)
      }
    const result = refineSurface(flat(points, faces))
    return result.relief.slice(224, 226)
  }
  assert(patch(0.001, 0.001).every((v) => v > 135))
  assert(patch(-0.001, 0.001).every((v) => v < 120))
  assert(patch(0, 0.001).every((v) => v === 128))
  assert(patch(0.001, 0.012).every((v) => v === 128))
})

// Optional real-model regression. Never bundle an uploaded scan or depend
// on a particular user's home directory for the ordinary test suite.
const model = process.env.LUMEN_SURFACE_GLB
if (model)
  test('locally supplied GLB refines within the worker geometry budget', (t) => {
    const file = readFileSync(model)
    const g = readClay(Uint8Array.from(file).buffer).geometry
    const mesh = {
      position: g.getAttribute('position').array as Float32Array,
      normal: g.getAttribute('normal').array as Float32Array,
      index: g.index!.array as Uint32Array,
    }
    const start = performance.now()
    const result = refineSurface(mesh)
    const elapsed = performance.now() - start
    const p = replay(mesh, result)
    t.diagnostic(
      Math.round(elapsed) +
        ' ms, ' +
        p.length / 3 +
        ' vertices, ' +
        result.index.length / 3 +
        ' triangles',
    )
    assert(p.every(Number.isFinite))
  })
