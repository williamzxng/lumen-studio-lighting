import test from 'node:test'
import assert from 'node:assert/strict'
import { fittedModel, presets, modifier } from '../src/lighting.ts'
import { blenderLights } from '../src/usd.ts'

test('Every preset exports one parent and one named light per enabled emitter', () => {
  for (const p of presets) {
    const text = blenderLights(p.name, p)!
    assert.match(text, /^#usda 1.0/)
    assert.equal(text.match(/def Xform/g)?.length, 1)
    assert.equal(text.match(/inputs:normalize = true/g)?.length, p.lights.length)
    assert.doesNotMatch(text, /NaN|Infinity/)
  }
})
test('USD uses the camera-relative pivot, unique identifiers, original gels and no cards', () => {
  const rig = presets[4]
  const l = rig.lights[0]
  const lamps = [
    l,
    { ...l, on: false },
    modifier('Black flag', 3, l),
    modifier('Reflector', 4, l),
    l,
    rig.lights[3],
  ]
  const text = blenderLights('字"\n', {
    ...rig,
    lights: lamps,
    monochrome: true,
    sceneTurn: 70,
    cameraAngle: -20,
  })!
  assert.match(text, /Lumen_Setup/)
  assert.match(text, /L05_Key_Softbox/)
  assert.doesNotMatch(text, /L0[234]_/)
  assert.match(text, /ShapingAPI/)
  assert.match(text, /inputs:color = \(1, 0.119/)
  const z = l.distance * Math.sin((l.azimuth * Math.PI) / 180)
  const x = l.distance * Math.cos((l.azimuth * Math.PI) / 180) - 0.085
  assert(text.includes('(' + x.toFixed(10) + ', ' + z.toFixed(10) + ', 0.42, 1)'))
  assert.equal(blenderLights('', { ...rig, lights: lamps.slice(1, 4) }), null)
  assert.throws(() => blenderLights('', { ...rig, lights: [{ ...l, power: Infinity }] }))
})

test('Moving a custom subject shifts the USD pivot with the set and preserves light directions', () => {
  const rig = { ...presets[0], subjectY: 1.3, modelPose: fittedModel, sceneTurn: 53, cameraAngle: -37 }
  const matrices = (pose: typeof fittedModel) =>
    [...blenderLights('Test', { ...rig, modelPose: pose })!.matchAll(/xformOp:transform = (.*)/g)].map(
      (m) => m[1].match(/-?[0-9.]+/g)!.map(Number),
    )
  const before = matrices(fittedModel)
  const moved = matrices({ ...fittedModel, x: 0.11, y: 0.05, z: -0.04, rx: 63 })
  assert.equal(before.length, 3)
  for (const [i, matrix] of moved.entries()) {
    assert.deepEqual(matrix.slice(0, 12), before[i].slice(0, 12))
    for (const [j, delta] of [0.04, -0.11, -0.05].entries())
      assert(Math.abs(matrix[12 + j] - before[i][12 + j] - delta) < 1e-8)
  }
})
