import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { StudioView } from '../src/scene/studioView.ts'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import {
  applyLighting,
  shotRig,
  cameraPosition,
  portraitCamera,
  portraitAim,
  portraitZoom,
  studioHome,
  localEdit,
  worldRig,
  wrap,
  baseHeight,
  defaultFrame,
  newLamp,
  plinthRadius,
  position,
  presets,
  seat,
  target,
  types,
} from '../src/lighting.ts'
import { pedestalGeometry, surround } from '../src/scene/model.ts'
import { lightingUniforms, setLighting } from '../src/scene/emitters.ts'
import { fixture } from '../src/scene/equipment.ts'
import { labelLayout, lift, moveOnFloor, constrainGrip } from '../src/scene/movement.ts'

test('Studio home frames the tripod to the right of the centred pedestal', () => {
  assert.equal(studioHome.target[0], portraitCamera[0])
  const camera = new T.PerspectiveCamera()
  const controls = new OrbitControls(camera)
  Object.defineProperty(controls, 'domElement', { value: { clientWidth: 734, clientHeight: 619 } })
  const view = new StudioView(camera, controls)
  const checkHome = () => {
    camera.updateMatrixWorld()
    const offset = camera.position.clone().sub(controls.target)
    const elevation = T.MathUtils.radToDeg(Math.asin(offset.y / offset.length()))
    assert.ok(Math.abs(elevation - 13.8) < 0.1)
    const tripod = new T.Vector3(...portraitCamera).project(camera)
    const centre = new T.Vector3(0, baseHeight, 0).project(camera)
    assert.ok(Math.abs(centre.x) < 1e-6)
    // Same angle, with the tripod about 6% closer to the centre than before.
    assert.ok(Math.abs(309.5 * (1 - centre.y) - 326) < 2)
    assert.ok(Math.abs(367 * (1 + tripod.x) - 460) < 2)
    assert.ok(Math.abs(309.5 * (1 - tripod.y) - 350) < 2)
  }
  checkHome()
  view.rotate(100, 20)
  view.go(true, false)
  view.go(false, true)
  view.advance(Infinity)
  checkHome()
})

test('The wider studio has its own home zoom without changing orbit, dolly or Top', () => {
  const camera = new T.PerspectiveCamera()
  const controls = new OrbitControls(camera)
  const panel = { clientWidth: 734, clientHeight: 619 }
  Object.defineProperty(controls, 'domElement', { value: panel })
  const view = new StudioView(camera, controls)
  const scale = () => camera.projectionMatrix.elements[5]
  const normal = scale()
  const home = camera.position.clone()
  const resize = (width: number) => {
    panel.clientWidth = width
    view.project(width / 734)
  }
  resize(900)
  const middle = scale()
  resize(1200)
  const wide = scale()
  assert.ok(middle > normal && wide > middle && wide > normal * 1.1)
  assert.ok(camera.position.equals(home))
  view.rotate(33, -12)
  controls.dollyIn(1.1)
  controls.update()
  const edited = camera.position.clone()
  resize(734)
  assert.equal(scale(), normal)
  resize(1200)
  assert.ok(camera.position.equals(edited))
  assert.equal(scale(), wide)
  view.go(true, false)
  const top = scale()
  resize(734)
  assert.equal(scale(), top)
  resize(1200)
  view.go(false, true)
  view.advance(Infinity)
  assert.ok(camera.position.distanceTo(home) < 1e-6)
  assert.equal(scale(), wide)
  resize(734)
  assert.equal(scale(), normal)
})

test('The studio lens follows the same point as the portrait', () => {
  for (const cameraAngle of [-170, -90, 0, 75, 168]) {
    for (const zoom of [100, 180]) {
      const rig = { ...presets[0], turn: -48, sceneTurn: 142, cameraAngle, zoom }
      const subject = new T.Vector3(...portraitAim(worldRig(rig)))
      const target = new T.Vector3(...portraitAim(shotRig(rig)))
      target.applyAxisAngle(new T.Vector3(0, 1, 0), T.MathUtils.degToRad(cameraAngle))
      assert.ok(subject.distanceTo(target) < 1e-8)
    }
  }
})

test('The default 100% portrait matches the previous 90% framing', () => {
  assert.equal(defaultFrame.zoom, 100)
  assert.equal(portraitZoom(defaultFrame.zoom), 0.9)
  assert.deepEqual(portraitAim(defaultFrame), portraitAim({ ...defaultFrame, zoom: 90 }))
})

test('All looks share one composition, and applying a saved rig preserves the current crop', () => {
  const frame = { zoom: 173, turn: -39, sceneTurn: 40, cameraAngle: -68 }
  for (const p of presets) {
    assert.equal(p.turn, defaultFrame.turn)
    assert.equal(p.zoom, defaultFrame.zoom)
    for (const look of [p, { ...p, turn: 83, zoom: 65, category: 'Saved' }]) {
      const rig = applyLighting(look, frame)
      assert.equal(rig.turn, frame.turn)
      assert.equal(rig.zoom, frame.zoom)
      assert.equal(rig.cameraAngle, frame.cameraAngle)
      assert.equal(rig.sceneTurn, frame.sceneTurn)
      assert.equal(rig.sweep, p.sweep)
      assert.equal(rig.lights, p.lights)
    }
  }
})

test('Every mesh rotates about the centre of its base and its entire footprint clears the plinth rim', async () => {
  await MeshoptDecoder.ready
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  for (const name of ['david', 'david-hd', 'stand-in']) {
    const doc = await io.read('public/models/' + name + '.glb')
    const node = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getMesh())!
    const p = node.getMesh()!.listPrimitives()[0].getAttribute('POSITION')!
    const world = new T.Matrix4().fromArray(node.getWorldMatrix())
    const offset = new T.Vector3(-seat.x, baseHeight, -seat.z)
    const v = new T.Vector3(),
      bounds = new T.Box3()
    let radius = 0
    for (let i = 0; i < p.getCount(); i++) {
      v.fromArray(p.getElement(i, [])).applyMatrix4(world).multiplyScalar(0.49).add(offset)
      if (v.y > baseHeight + 0.001) continue
      bounds.expandByPoint(v)
      radius = Math.max(radius, Math.hypot(v.x, v.z))
    }
    const centre = bounds.getCenter(v)
    assert.ok(Math.abs(bounds.min.y - baseHeight) < 0.001)
    assert.ok(Math.hypot(centre.x, centre.z) < 0.001)
    assert.ok(radius + 0.012 < plinthRadius)
  }
})

test('Dragging uses the same angular convention and limits as the position controls', () => {
  for (const p of presets)
    for (const l of p.lights) {
      const [x, , z] = position(l)
      const moved = moveOnFloor(x, z)
      assert.ok(Math.abs(moved.azimuth - l.azimuth) < 1e-9)
      assert.ok(Math.abs(moved.distance - l.distance) < 1e-9)
    }
  assert.equal(moveOnFloor(0, 0).distance, 0.45)
  assert.equal(moveOnFloor(8, 1).distance, 1.84)
  assert.equal(lift(4).height, 2.85)
  assert.equal(lift(-0.5).height, 0.58)
  assert.equal(lift(1.568).height, 1.568)
})

test('Small drags preserve sub-degree angles and sub-centimetre movement', () => {
  const lamp = { ...presets[0].lights[0], azimuth: -32.46, distance: 1.1245 }
  const [x, , z] = position(lamp)
  const moved = moveOnFloor(x, z)
  assert.ok(Math.abs(moved.azimuth - lamp.azimuth) < 1e-9)
  assert.ok(Math.abs(moved.distance - lamp.distance) < 1e-9)
  assert.ok(lift(1.565).height < lift(1.567).height)
})

test('Dragging and adjusting any fixture reuses its meshes and keeps the front aimed at the target', () => {
  for (const type of types) {
    const lamp = newLamp(type, 1),
      obj = fixture(type)
    const meshes = () => {
      const ids: string[] = []
      obj.group.traverse((o) => {
        if (o instanceof T.Mesh) ids.push(o.geometry.uuid)
      })
      return ids
    }
    obj.update(lamp, true)
    const ids = meshes()
    assert.ok(ids.length >= 8)
    for (const aim of ['Face', 'Chest', 'Backdrop'] as const) {
      const l = { ...lamp, aim, azimuth: 117, height: 2.14, size: 89, distance: 1.56, color: '#c54349' }
      obj.update(l, false)
      assert.deepEqual(meshes(), ids)
      assert.deepEqual(obj.pivot.position.toArray(), position(l))
      const front = new T.Vector3(0, 0, -1).applyQuaternion(obj.pivot.quaternion)
      const axis = new T.Vector3(...target(l)).sub(obj.pivot.position).normalize()
      assert.ok(front.dot(axis) > 0.999999)
    }
  }
})

test('All six labels remain reachable even when lamps share a position', () => {
  const anchors = Array.from({ length: 6 }, () => ({ x: 176, y: 152, w: 78 }))
  const held = { x: 100, y: 123, w: 102 }
  const placed = labelLayout(anchors, 352, 300, 3, held)
  assert.deepEqual(placed[3], held)
  placed.forEach(({ x, y, w }, i) => {
    assert.ok(x >= w / 2 && x <= 352 - w / 2 && y >= 14 && y <= 286)
    for (const other of placed.slice(i + 1)) {
      assert.ok(Math.abs(other.x - x) >= (other.w + w) / 2 || Math.abs(other.y - y) >= 29)
    }
  })
})

test('Lamp labels keep clear of the floating studio tools', () => {
  for (const width of [320, 390, 512]) {
    const labels = labelLayout(
      [
        { x: 8, y: 8, w: 78 },
        { x: width - 10, y: 4, w: 58 },
      ],
      width,
      325,
      0,
    )
    for (const { x, y, w } of labels) assert.ok(y >= 65 || (x - w / 2 >= 124 && x + w / 2 <= width - 90))
  }
})

test('A released label keeps its grip point across the centre and stays clear of the toolbar', () => {
  const anchor = { x: 231, y: 150, w: 78 }
  const placed = constrainGrip({ x: 136, y: 121 }, anchor, 450, 400)
  assert.deepEqual(placed, { x: 136, y: 121, w: 78 })
  assert.deepEqual(labelLayout([anchor], 450, 400, 0, placed)[0], placed)
  const limited = constrainGrip({ x: 12, y: -42 }, { ...anchor, x: 43 }, 450, 400)
  assert.ok(limited.x >= 45 && limited.y >= 65)
})

test('Scene rotation carries all emitters, aims and modifiers without changing their local settings', () => {
  const axis = new T.Vector3(0, 1, 0)
  for (const preset of presets) {
    const before = structuredClone(preset)
    for (const sceneTurn of [-180, -91, -12, 0, 29, 122, 180]) {
      const frame = { turn: 166, zoom: 142, sceneTurn }
      const rig = worldRig(applyLighting(preset, frame))
      assert.equal(rig.turn, wrap(frame.turn + sceneTurn))
      assert.equal(rig.zoom, 142)
      for (const [index, l] of rig.lights.entries()) {
        const original = preset.lights[index]
        for (const project of [position, target]) {
          const expected = new T.Vector3(...project(original)).applyAxisAngle(
            axis,
            (sceneTurn * Math.PI) / 180,
          )
          assert.ok(expected.distanceTo(new T.Vector3(...project(l))) < 1e-9)
        }
        const patch = { azimuth: l.azimuth + 3.25, height: 1.113 }
        const local = localEdit(patch, sceneTurn)
        assert.ok(Math.abs(wrap(local.azimuth! - original.azimuth - 3.25)) < 1e-8)
        assert.equal(local.height, patch.height)
      }
    }
    assert.deepEqual(preset, before)
  }
})

test('Camera moves on a circle and the two views agree in camera space', () => {
  const rig = presets.find((p) => p.id === 'aqua')!
  const axis = new T.Vector3(0, 1, 0)
  for (const cameraAngle of [-180, -48.8, 0, 61, 180]) {
    const frame = { ...rig, cameraAngle, sceneTurn: 151 }
    const stage = worldRig(frame),
      portrait = shotRig(frame)
    const rotate = (v: T.Vector3) => v.clone().applyAxisAngle(axis, -T.MathUtils.degToRad(cameraAngle))
    assert.ok(
      rotate(new T.Vector3(...cameraPosition(cameraAngle))).distanceTo(
        new T.Vector3(...portraitCamera),
      ) < 1e-7,
    )
    assert.ok(Math.abs(wrap(portrait.turn - stage.turn + cameraAngle)) < 1e-7)
    const a = lightingUniforms(),
      b = lightingUniforms()
    setLighting(a, stage)
    setLighting(b, portrait)
    assert.equal(a.lampCount.value, b.lampCount.value)
    for (let i = 0; i < a.lampCount.value; i++) {
      const l = a.lamps.value[i],
        r = b.lamps.value[i]
      assert.ok(l.radiance.equals(r.radiance))
      assert.ok(rotate(l.origin).distanceTo(r.origin) < 1e-7)
      assert.ok(rotate(l.normal).distanceTo(r.normal) < 1e-7)
    }
  }
  const matched = shotRig({ ...rig, cameraAngle: 78, sceneTurn: 78 })
  assert.equal(matched.turn, rig.turn)
  assert.deepEqual(matched.lights, rig.lights)
})

test('The turned pedestal is seated and reverse angles stay on the seamless sweep', () => {
  const base = pedestalGeometry()
  base.computeBoundingBox()
  assert.ok(Math.abs(base.boundingBox!.max.y - baseHeight) < 1e-6)
  assert.equal(base.boundingBox!.min.y, 0)
  assert.ok(Math.abs(base.boundingBox!.max.x - plinthRadius) < 1e-6)
  const wall = new T.Mesh(surround(), new T.MeshBasicMaterial())
  const ray = new T.Raycaster()
  ray.ray.origin.set(0, 1.46, 0)
  for (let angle = 0; angle < 360; angle += 3) {
    const a = T.MathUtils.degToRad(angle)
    ray.ray.direction.set(Math.sin(a), 0, Math.cos(a))
    const hit = ray.intersectObject(wall)[0]
    assert.ok(hit && hit.distance >= 2.549 && hit.distance < 3.32, 'wall at ' + angle)
  }
})
