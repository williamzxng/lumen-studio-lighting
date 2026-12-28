import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import {
  applyLighting,
  baseHeight,
  cameraDefaults,
  cameraPosition,
  defaultStage,
  fittedModel,
  spacingGain,
  position,
  portraitAim,
  presets,
  scaledHeight,
  shotRig,
  target,
  worldRig,
  type Rig,
} from '../src/lighting.ts'
import { frameCamera, placePodium } from '../src/scene/frameCamera.ts'
import { pickFocus, subjectFrame } from '../src/scene/subject.ts'
import { cameraFile, fragment, fromFragment, parseCamera, parseSetup, setup } from '../src/setup.ts'
import { blenderLights } from '../src/usd.ts'
import { importMesh } from '../src/scene/importMesh.ts'

const stage = { ...defaultStage, scale: 1.65, height: 0.48, diameter: 0.83 }
const model: Rig = { ...presets[0], subjectY: baseHeight + 0.24, modelPose: fittedModel, stage }
const near = (a: number, b: number) => assert(Math.abs(a - b) < 1e-7, a + ' != ' + b)

test('Podium dimensions stay independent of spacing, including floor placement', () => {
  const support = new Object3D()
  placePodium(support, model)
  near(support.scale.y * baseHeight, 0.48)
  near(support.scale.x * defaultStage.diameter, 0.83)
  near(subjectFrame(model).centre.y, 0.72)
  const floor = { ...model, stage: { ...stage, visible: false } }
  placePodium(support, floor)
  assert.equal(support.visible, false)
  near(subjectFrame(floor).centre.y, 0.24)
  near(portraitAim(floor)[1], 0.24)
  const shot = shotRig(floor)
  near(target(shot.lights[0])[1], 0.24)
  assert.equal(applyLighting(presets[2], floor).stage, floor.stage)
  assert.match(blenderLights('room', floor)!, /inputs:height = 0.68\n/)
})

test('Scene spacing translates the rig horizontally without shrinking a large grounded model', () => {
  const large = {
    ...presets[0],
    subjectY: scaledHeight(baseHeight + 0.305, 4),
    modelPose: { ...fittedModel, scale: 4 },
    stage: { ...defaultStage, visible: false },
  }
  const wide = { ...large, stage: { ...large.stage, scale: 4 } }
  const close = worldRig(large),
    far = worldRig(wide)
  const centre = new Vector3(...portraitAim(close))
  const camera = cameraFile(wide)
  near(camera.world.position[2], 8.48)
  near(camera.world.position[1], cameraDefaults.height)
  near(subjectFrame(far).centre.distanceTo(centre), 0)
  near(subjectFrame(far).scale, subjectFrame(close).scale)
  near(subjectFrame(far).scale, 4)
  for (const [index, light] of far.lights.entries()) {
    const original = close.lights[index]
    const [x, y, z] = position(original)
    near(new Vector3(...position(light)).distanceTo(new Vector3(x * 4, y, z * 4)), 0)
    assert.equal(light.power, original.power)
    assert.equal(light.size, original.size)
    const throwSquared = (l: typeof light) =>
      new Vector3(...position(l)).distanceToSquared(new Vector3(...target(l)))
    near(spacingGain(light) / throwSquared(light), 1 / throwSquared(original))
  }
  near(far.lights[0].distance, 4.56)
  assert.match(blenderLights('large', wide)!, /inputs:height = 0.68\n/)
  assert.deepEqual(fromFragment(fragment(wide)).stage, wide.stage)
  assert.deepEqual(parseSetup(JSON.stringify(setup(wide))).stage, wide.stage)
  assert.deepEqual(large.lights, presets[0].lights)
})

test('Spacing keeps the lens and lights at their chosen heights and bearings through a rotated setup', () => {
  for (const scale of [0.75, 1, 2.15, 4]) {
    for (const height of [0.25, 0.29, 1.455, 2.29, 2.3]) {
      const camera = { ...cameraDefaults, height, distance: 5 }
      const rig = worldRig({
        ...model,
        camera,
        cameraAngle: 46,
        sceneTurn: 35,
        stage: { ...stage, scale },
        subjectY: 2.25,
      })
      const [x, y, z] = cameraPosition(rig.cameraAngle, rig.camera)
      near(Math.hypot(x, z), 5 * scale)
      near((Math.atan2(x, z) * 180) / Math.PI, 46)
      near(y, height)
      near(rig.lights[0].height, model.lights[0].height)
      near(rig.lights[0].azimuth, model.lights[0].azimuth + 35)
      near(rig.lights[0].distance, model.lights[0].distance * scale)
    }
  }
})

test('Picking a surface tracks the same feature through move, rotation, scale, camera and stage edits', () => {
  const initial = shotRig({ ...model, cameraAngle: 18, sceneTurn: -52 })
  const hit = subjectFrame(initial)
    .centre.clone()
    .add(new Vector3(0.09, 0.06, 0.04))
  const focus = pickFocus(initial, hit)
  const locked = { ...model, cameraAngle: 18, sceneTurn: -52, stage: { ...stage, focus } }
  near(new Vector3(...portraitAim(shotRig(locked))).distanceTo(hit), 0)
  const moved = {
    ...locked,
    sceneTurn: 22,
    cameraAngle: -45,
    turn: 75,
    modelPose: { ...fittedModel, rx: 24, ry: -13, rz: 32, y: 0.07, x: 0.08, scale: 1.5, seat: 0.03 },
    stage: { ...stage, visible: false, scale: 2, focus: { ...focus, lift: 0.1 } },
  }
  const shot = shotRig(moved)
  const subject = subjectFrame(shot)
  const point = new Vector3(...focus.point)
    .applyQuaternion(subject.rotation)
    .multiplyScalar(1.5)
    .add(subject.centre)
  point.y += 0.1
  near(new Vector3(...portraitAim(shot)).distanceTo(point), 0)
  for (const lamp of shot.lights) assert.deepEqual(target(lamp), portraitAim(shot))
  assert.deepEqual(
    target({ ...shot.lights[0], aim: 'Backdrop' }),
    target({ aim: 'Backdrop', aimTurn: shot.sceneTurn, stage: moved.stage }),
  )
  const chest = target({ ...shot.lights[0], aim: 'Chest' })
  near(chest[1], point.y - 0.24 / 2)
  near(chest[0], point.x)
  const monitor = new PerspectiveCamera()
  const portrait = new PerspectiveCamera()
  frameCamera(monitor, worldRig(moved), moved.cameraAngle, 1)
  frameCamera(portrait, shot, 0, 1)
  near(
    monitor
      .getWorldDirection(new Vector3())
      .applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 4)
      .distanceTo(portrait.getWorldDirection(new Vector3())),
    0,
  )
  assert.deepEqual(fromFragment(fragment(moved)).stage, moved.stage)
  assert.deepEqual(parseSetup(JSON.stringify(setup(moved))).stage, moved.stage)
})

test('Camera files carry the resolved metre pose and cropped gate, and import only shot settings', () => {
  const camera = { ...cameraDefaults, tilt: 13, roll: -6, height: 0.29, focalLength: 85 }
  const rig = { ...model, camera, cameraAngle: 90, zoom: 126 }
  const viewport = new PerspectiveCamera(23, 1.5)
  viewport.zoom = 1.2
  const file = cameraFile(rig, viewport)
  near(file.world.position[0], camera.distance * stage.scale)
  const lens = new PerspectiveCamera()
  frameCamera(lens, shotRig(rig), 0, 1)
  near(file.world.position[1], lens.position.y)
  near(file.world.position[1], 0.29)
  near(file.world.verticalFovDegrees, viewport.getEffectiveFOV())
  assert.equal(file.world.aspect, 1.5)
  assert.deepEqual(parseCamera(JSON.stringify(file)), {
    camera,
    zoom: 126,
    cameraAngle: 90,
    exposure: rig.exposure,
  })
  assert(!('lights' in file || 'modelPose' in file || 'stage' in file))
  assert.throws(() => parseSetup(JSON.stringify(file)))
  assert.throws(() => parseCamera(JSON.stringify(setup(model))))
  assert.throws(() => parseCamera(JSON.stringify({ ...file, camera: { ...camera, tilt: 61 } })))
})

test('Reject invalid stage and focus data without changing defaults for old setups', () => {
  const original = setup(presets[0])
  assert.equal(parseSetup(JSON.stringify(original)).stage, undefined)
  for (const changed of [
    { height: -1 },
    { diameter: 0 },
    { visible: 1 },
    { scale: 10 },
    { scale: 4.01 },
    { focus: { point: [0, 1], lift: 0 } },
    { focus: { point: [0, '0', 0], lift: 1 } },
    { focus: { point: [0, 0, 0], lift: 20 } },
  ]) {
    assert.throws(() => parseSetup(JSON.stringify({ ...original, stage: { ...stage, ...changed } })))
  }
})

const textFile = (name: string, text: string) => ({ name, data: new TextEncoder().encode(text).buffer })
const vertices = 'v -1 0 0\nv 1 0 0\nv 1 2 0\nv -1 2 0\n'
test('OBJ polygons, negative indices and explicitly supplied MTL materials support the shared fit', async () => {
  const obj = textFile('model.obj', vertices + 'usemtl pigment\nf -4 -3 -2 -1')
  const clay = await importMesh(obj, [])
  assert.equal(clay.hasMaterials, false)
  assert.equal(clay.geometry.index?.count, 6)
  clay.geometry.computeBoundingBox()
  near(clay.geometry.boundingBox!.min.y, baseHeight)
  const painted = await importMesh(obj, [
    textFile('finish.mtl', 'newmtl pigment\nKd .4 .5 .7\nPm .9\nPr .2'),
  ])
  assert.equal(painted.hasMaterials, true)
  assert.equal(painted.subjectY, clay.subjectY)
  clay.geometry.dispose()
  painted.geometry.dispose()
  await assert.rejects(importMesh(textFile('bad.obj', vertices + 'f 1 2 5'), []))
  await assert.rejects(importMesh(textFile('bad.obj', vertices + 'f 0 1 2'), []))
})

test('Binary and ASCII STL are grounded Z-up, with clay when no colours are present', async () => {
  const ascii = textFile(
    'a.stl',
    'solid test\nfacet normal 0 -1 0\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 0 1\nendloop\nendfacet\nendsolid test',
  )
  const data = new ArrayBuffer(134),
    view = new DataView(data)
  view.setUint32(80, 1, true)
  view.setFloat32(88, -1, true)
  view.setFloat32(108, 1, true)
  view.setFloat32(128, 1, true)
  for (const file of [ascii, { name: 'a.STL', data }]) {
    const imported = await importMesh(file, [])
    assert.equal(imported.hasMaterials, false)
    imported.geometry.computeBoundingBox()
    near(imported.geometry.boundingBox!.min.y, baseHeight)
    near(imported.geometry.boundingBox!.max.y, baseHeight + 0.53)
    imported.geometry.dispose()
  }
  view.setUint32(80, 0xffffffff, true)
  await assert.rejects(importMesh({ name: 'bad.stl', data }, []))
})
