import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LinearFilter, RepeatWrapping } from 'three'
import { grainField } from '../src/scene/grain.ts'

test('The cast finish is repeatable and its gradient wraps across all three seams', () => {
  const texture = grainField()
  const copy = grainField()
  const { data, width: n, height, depth } = texture.image
  assert.deepEqual([n, height, depth], [64, 64, 64])
  assert.deepEqual(data, copy.image.data)
  assert.equal(texture.minFilter, LinearFilter)
  assert.equal(texture.magFilter, LinearFilter)
  for (const mode of [texture.wrapS, texture.wrapT, texture.wrapR]) assert.equal(mode, RepeatWrapping)
  const index = (x: number, y: number, z: number) => 4 * (x + n * (y + n * z))
  const offsets = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  let minimum = 255,
    maximum = 0
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = index(x, y, z)
        minimum = Math.min(minimum, data[i + 3])
        maximum = Math.max(maximum, data[i + 3])
        for (let c = 0; c < 3; c++) {
          const [a, b, d] = offsets[c]
          const hi = index((x + a) % n, (y + b) % n, (z + d) % n)
          const lo = index((x + n - a) % n, (y + n - b) % n, (z + n - d) % n)
          const gradient = (data[hi + 3] - data[lo + 3]) / 2
          assert.ok(Math.abs(data[i + c] - 128 - gradient) <= 0.5)
        }
      }
  assert.deepEqual([minimum, maximum], [0, 255])
  texture.dispose()
  copy.dispose()
})
