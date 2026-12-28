import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, PlaneGeometry, TorusGeometry, type BufferGeometry } from 'three'
import { bakeField, type ImportField } from '../src/scene/importField.ts'
import type { BakeMesh } from '../src/scene/importLighting.ts'

function mesh(g: BufferGeometry): BakeMesh {
  return {
    position: new Float32Array(g.attributes.position.array),
    normal: new Float32Array(g.attributes.normal.array),
    index: new Uint32Array(g.index!.array),
  }
}

// The shader interpolates the log bytes first and applies the inverse once.
function sample(field: ImportField, x: number, y: number, z: number) {
  const { data, size, min, extent } = field
  const [w, h] = size
  const q = [x, y, z].map((p, i) => ((p - min[i]) * size[i]) / extent[i] - 0.5)
  const [i, j, k] = q.map(Math.floor)
  const first = i + w * (j + h * k)
  let sum = 0
  for (let code = 0; code < 8; code++) {
    const a = code & 1,
      b = (code >> 1) & 1,
      c = code >> 2
    const weight =
      (1 - Math.abs(q[0] - i - a)) * (1 - Math.abs(q[1] - j - b)) * (1 - Math.abs(q[2] - k - c))
    sum += weight * (data[first + a + w * (b + h * c)] - 128)
  }
  return Math.sign(sum) * 0.006 * (2 ** (Math.abs(sum) / 31.75) - 1)
}

test('field uses fitted metres, texel centres and direct David log bytes without delta encoding', () => {
  const subject = mesh(new BoxGeometry(0.39, 0.052, 0.078).translate(-0.07, 1.34, 0.12))
  // A GLB accessor can include vertices outside the indexed primitive.
  subject.position = new Float32Array([...subject.position, 1, 2, 3])
  const original = structuredClone(subject)
  const field = bakeField(subject)
  assert.deepEqual(subject, original)
  const { size, extent, min, data } = field
  const [w, h, d] = size
  assert.equal(data.length, w * h * d)
  assert.ok(size.every((n) => n <= 256))
  const pitch = extent[0] / w
  assert.ok(pitch >= 0.0016 && pitch <= 0.0022)
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(extent[k] / size[k] - pitch) < 1e-9)
    assert.ok(Math.abs(min[k] + extent[k] / 2 - [-0.07, 1.34, 0.12][k]) < 1e-6)
  }
  const x = w >> 1,
    z = d >> 1
  // Use the actual float32 faces. At exactly 18 mm the log level rounds
  // at a half-integer, so a double precision translation can change a byte.
  const ys = subject.position.filter((_, i) => i % 3 === 1 && i < subject.position.length - 3)
  const low = Math.min(...ys),
    high = Math.max(...ys)
  for (let y = 0; y < h; y++) {
    const centre = min[1] + (y + 0.5) * pitch
    const distance = Math.max(low - centre, centre - high)
    const level = Math.round(31.75 * Math.log2(1 + Math.abs(distance) / 0.006))
    assert.equal(data[x + w * (y + h * z)], 128 + Math.sign(distance) * level)
  }
  assert.ok(Math.abs(sample(field, -0.07, 1.366, 0.12)) < 0.00015)
})

test('a curved rim casts a solid shadow while its opening stays clear, independent of winding', () => {
  const ring = mesh(new TorusGeometry(0.045, 0.014, 48, 96))
  const field = bakeField(ring)
  assert.ok(sample(field, 0, 0, 0) > 0.028)
  assert.ok(sample(field, 0.045, 0, 0) < -0.012)
  for (let n = 0; n < 64; n++) {
    const theta = (n * Math.PI) / 32
    const r = 0.045 + 0.014 * Math.cos(theta)
    const d = sample(field, r, 0, 0.014 * Math.sin(theta))
    assert.ok(Math.abs(d) < 0.00025, 'surface error in metres ' + d)
  }
  ring.index.reverse()
  assert.deepEqual(bakeField(ring), field)
})

test('open sheets leave both sides outside, while two intact axes still resolve an open box', () => {
  const sheet = mesh(new PlaneGeometry(0.11, 0.08).rotateX(0.57).rotateY(0.37))
  sheet.index = new Uint32Array([...sheet.index, 2, 2, 2])
  const flat = bakeField(sheet)
  assert.ok(flat.data.every((value) => value >= 128))
  assert.ok(Math.abs(sample(flat, 0, 0, 0)) < 0.001)
  const box = mesh(new BoxGeometry(0.06, 0.06, 0.06))
  box.index = box.index.slice(6)
  const open = bakeField(box)
  assert.ok(sample(open, 0, 0, 0) < -0.026)
  assert.ok(sample(open, 0.036, 0, 0) > 0)
})

test('invalid and excessive projected work fail before rasterization', () => {
  const triangle = mesh(new PlaneGeometry(0.1, 0.1))
  for (const index of [new Uint32Array(), new Uint32Array([0, 1]), new Uint32Array([0, 1, 99])])
    assert.throws(() => bakeField({ ...triangle, index }), RangeError)
  const index = new Uint32Array(30000)
  for (let i = 0; i < index.length; i++) index[i] = i % 3
  const large = mesh(new PlaneGeometry(0.6, 0.6))
  assert.throws(() => bakeField({ ...large, index }), /work limit/)
  triangle.position[0] = NaN
  assert.throws(() => bakeField(triangle), RangeError)
})

test('deep interior saturates at David’s signed range, zero-area faces cannot seed a field', () => {
  const cube = mesh(new BoxGeometry(0.2, 0.2, 0.2))
  const field = bakeField(cube)
  assert.equal(sample(field, 0, 0, 0), -0.09)
  cube.index = new Uint32Array([0, 1, 1])
  assert.throws(() => bakeField(cube), /No triangle surfaces/)
})
