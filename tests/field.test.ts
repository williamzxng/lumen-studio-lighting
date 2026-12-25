import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { LinearFilter, RedFormat, UnsignedByteType } from 'three'
import { decodeField } from '../src/scene/field.ts'

test('The signed distance volume is decoded in place and aligned with the seated cast', () => {
  const data = gunzipSync(readFileSync(new URL('../public/models/david.sdf', import.meta.url)))
  const tex = decodeField(data)
  const { width, height, depth } = tex.image
  assert.equal(tex.image.data, data)
  assert.deepEqual([width, height, depth], [320, 456, 320])
  assert.equal(tex.magFilter, LinearFilter)
  assert.equal(tex.minFilter, LinearFilter)
  assert.equal(tex.format, RedFormat)
  assert.equal(tex.type, UnsignedByteType)
  const at = (x: number, y: number, z: number) => data[(z * height + y) * width + x]
  // In the signed encoding, the surface is 128. Check air, plaster
  // in the cranium and the narrow foot immediately above the plinth.
  assert.ok(at(0, 0, 0) > 245 && at(319, 455, 319) > 245)
  assert.ok(at(160, 340, 185) < 8)
  assert.ok(at(205, 40, 135) < 60)
  assert.ok(at(60, 244, 152) > 160)
  assert.ok(at(150, 410, 90) < 100)
  tex.dispose()
})

test('A clipped file never reaches the GPU', () => {
  assert.throws(() => decodeField(new Uint8Array(127)), /Invalid distance field/)
})
