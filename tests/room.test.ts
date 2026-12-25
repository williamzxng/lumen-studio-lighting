import assert from 'node:assert/strict'
import { test } from 'node:test'
import { presets, shotRig, worldRig, type Rig } from '../src/lighting.ts'
import { lightingUniforms, setLighting } from '../src/scene/emitters.ts'

function reflected(rig: Rig) {
  const u = lightingUniforms()
  setLighting(u, rig)
  return [...u.roomPositive.value.elements, ...u.roomNegative.value.elements]
}
function same(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++)
    assert.ok(Math.abs(a[i] - b[i]) < 1e-9, 'component ' + i + ' differs by ' + (a[i] - b[i]))
}
test('The portrait and miniature receive the same reflected light as either camera moves', () => {
  for (const p of presets) {
    const reference = reflected(p)
    assert.ok(reference.some((n) => n > 0))
    assert.ok(reference.every((n) => n >= 0 && Number.isFinite(n)))
    const rig = { ...p, turn: -67, cameraAngle: 117, sceneTurn: -93, monochrome: true }
    same(reference, reflected(worldRig(rig)))
    same(reference, reflected(shotRig(rig)))
  }
})

test('The light returned by the sweep follows power, paper reflectance and gel colour', () => {
  const rig = presets[0],
    [key, fill, rim] = rig.lights
  const blank = new Array(18).fill(0)
  same(blank, reflected({ ...rig, lights: [] }))
  same(blank, reflected({ ...rig, sweep: '#000000' }))
  same(blank, reflected({ ...rig, lights: rig.lights.map((l) => ({ ...l, on: false })) }))
  const single = reflected({ ...rig, lights: [key] })
  same(
    single.map((v) => v / 2),
    reflected({ ...rig, lights: [{ ...key, power: key.power / 2 }] }),
  )
  const rest = reflected({ ...rig, lights: [fill, rim] })
  same(
    single.map((n, i) => n + rest[i]),
    reflected(rig),
  )
  const red = reflected({ ...rig, sweep: '#ff0000' })
  assert.ok(red.some((v) => v > 0))
  assert.ok(red.every((v, i) => i % 3 === 0 || v === 0))
  same(blank, reflected({ ...rig, sweep: '#ff0000', lights: [{ ...key, color: '#00ff00' }] }))
  assert.ok(
    single[13] > single[4],
    'The floor under a high key should return more light than the open ceiling',
  )
})
