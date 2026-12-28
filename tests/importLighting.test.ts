import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from 'three'
import { bakeLighting, type BakeMesh } from '../src/scene/importLighting.ts'
import { pendingLighting, prepareLighting } from '../src/scene/prepareLighting.ts'

// A small upward-facing floor inside a wider, downward-facing canopy.
function canopy(height: number): BakeMesh {
  return {
    position: new Float32Array([
      0,
      0,
      0,
      0.01,
      0,
      0,
      0,
      0,
      -0.01,
      -0.2,
      height,
      -0.2,
      0.2,
      height,
      -0.2,
      0.2,
      height,
      0.2,
      -0.2,
      height,
      0.2,
    ]),
    normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0]),
    index: new Uint32Array([0, 1, 2, 3, 4, 5, 3, 5, 6]),
  }
}

test('open and coplanar surfaces do not self-shadow, including duplicated triangle corners', () => {
  const mesh = canopy(0)
  mesh.index = new Uint32Array([...mesh.index, 3, 4, 5, 6, 6, 6])
  const { ao, bounce, axial, tensor } = bakeLighting(mesh)
  assert.ok(ao.every((value) => value === 255))
  assert.ok(bounce.every((value, i) => value === (i % 4 === 3 ? 0 : 128)))
  assert.ok(axial.every((value) => value === 128))
  assert.ok(tensor.every((value) => value === 128))
})

test('a close canopy blocks the sky and reflects directional light down to the floor', () => {
  const mesh = canopy(0.035)
  const original = structuredClone(mesh)
  const result = bakeLighting(mesh)
  const distant = bakeLighting(canopy(0.5))
  assert.ok(result.ao[0] < 30 && distant.ao[0] > 180)
  assert.ok(result.bounce[1] < 128 && result.bounce[3] > 0)
  assert.ok(result.bounce[3] > distant.bounce[3])
  assert.deepEqual(mesh, original)
  assert.deepEqual(bakeLighting(mesh), result)
})

test('the packed vector and all five tensor coefficients reconstruct a rotated Lambert lobe', () => {
  // A tiny floor completely covered by a broad, almost touching ceiling.
  // The ceiling corners see an open hemisphere, so the floor receives a
  // rotated cosine lobe scaled by the 65% diffuse reflectance.
  const mesh = canopy(0.00041)
  const n = new Vector3(0.5, -Math.SQRT1_2, 0.5)
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), n)
  for (const data of [mesh.position, mesh.normal])
    for (let i = 0; i < data.length; i += 3)
      new Vector3().fromArray(data, i).applyQuaternion(rotation).toArray(data, i)
  const { ao, bounce, tensor, axial } = bakeLighting(mesh)
  assert.deepEqual(
    [ao, bounce, tensor, axial].map((v) => v.byteLength),
    [7, 28, 28, 7],
  )
  assert.equal(ao[0], 0)
  assert.equal(bounce[3], 255) // 0.65 / 4 exceeds the encoded maximum of 0.155.
  const verify = (byte: number, range: number, expected: number) => {
    const v = (byte - 128) / 127
    assert.ok(Math.abs(v * Math.abs(v) * range - 0.65 * expected) < 0.003)
  }
  // For cosine sampling, E[d] = 2n/3 and E[d dᵀ] = (I + n nᵀ)/4.
  const { x, y, z } = n
  for (let k = 0; k < 3; k++) verify(bounce[k], 0.255, n.getComponent(k) / 2)
  verify(axial[0], 0.18, (5 / 32) * (3 * x * x - 1))
  verify(tensor[0], 0.16, (5 / 32) * (3 * y * y - 1))
  verify(tensor[1], 0.16, (15 / 32) * x * y)
  verify(tensor[2], 0.16, (15 / 32) * x * z)
  verify(tensor[3], 0.16, (15 / 32) * y * z)
})

test('the mean includes two diffuse reflections without counting direct light again', () => {
  const mesh = canopy(0.08)
  const ceiling = mesh.position.slice(9)
  const floor = ceiling.slice()
  for (let i = 1; i < floor.length; i += 3) floor[i] = 0
  const { ao, bounce } = bakeLighting({
    position: new Float32Array([...floor, ...ceiling]),
    normal: new Float32Array([...mesh.normal.slice(0, 9), 0, 1, 0, ...mesh.normal.slice(9)]),
    index: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]),
  })
  // These congruent facing squares have the same visibility at every corner.
  for (let i = 0; i < ao.length; i++) {
    const visible = ao[i] / 255
    const transfer = 0.65 * (1 - visible)
    const expected = (visible / 4) * (transfer + transfer * transfer)
    const decoded = 0.155 * (bounce[i * 4 + 3] / 255) ** 2
    assert.ok(Math.abs(decoded - expected) < 0.001)
  }
})

test('a single-sided receiver facing away from the floor does not occlude or reflect', () => {
  const mesh = canopy(0.035)
  mesh.index.set([3, 5, 4, 3, 6, 5], 3)
  const result = bakeLighting(mesh)
  assert.equal(result.ao[0], 255)
  assert.equal(result.bounce[3], 0)
})

test('the worker releases replaced geometry, reuses completed data and falls back on failure', async (t) => {
  const mesh = canopy(0.035)
  function create() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(mesh.position, 3))
    g.setAttribute('normal', new BufferAttribute(mesh.normal, 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(mesh.position.length).fill(1), 3))
    g.setIndex(new BufferAttribute(mesh.index, 1))
    return g
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'Worker', original)
    else Reflect.deleteProperty(globalThis, 'Worker')
  })
  let terminated = 0
  const jobs: Worker[] = []
  class StubWorker {
    postMessage() {
      jobs.push(this as unknown as Worker)
    }
    terminate() {
      terminated++
    }
  }
  Object.defineProperty(globalThis, 'Worker', { value: StubWorker, configurable: true })
  const stale = create()
  prepareLighting(stale, 'first')
  const pending = pendingLighting(stale)
  stale.dispose()
  assert.equal(await pending, false)
  assert.equal(terminated, 1)
  const current = create()
  prepareLighting(current, 'second')
  const done = pendingLighting(current)
  assert.equal(current.getAttribute('color').getX(0), 1)
  jobs[1].onmessage!(new MessageEvent('message', { data: bakeLighting(mesh) }))
  assert.equal(await done, true)
  assert.equal(terminated, 2)
  const repeated = create()
  prepareLighting(repeated, 'second')
  assert.equal(pendingLighting(repeated), undefined)
  assert.equal(jobs.length, 2)
  assert.ok(repeated.getAttribute('color').getX(0) < 0.2)
  assert.deepEqual(
    repeated.getAttribute('importBounce').array,
    current.getAttribute('importBounce').array,
  )
  const failed = create()
  prepareLighting(failed, '')
  const fallback = pendingLighting(failed)
  jobs[2].onmessageerror!(new MessageEvent('messageerror'))
  assert.equal(await fallback, false)
  assert.equal(terminated, 3)
  assert.equal(failed.getAttribute('color').getX(0), 1)
  assert.equal(failed.getAttribute('importBounce').getW(0), 0)
})
