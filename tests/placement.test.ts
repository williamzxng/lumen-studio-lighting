import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box2, Mesh, PerspectiveCamera, Vector2, Vector3 } from 'three'
import {
  face,
  MAX_LIGHTS,
  modifier,
  newLamp,
  passive,
  placeLamp,
  presets,
  studioHome,
  types,
  wrap,
  type Lamp,
} from '../src/lighting.ts'
import { fixture } from '../src/scene/equipment.ts'

test('Added emitters have space on the floor and in the default 3D view, up to six lights', () => {
  // Measure the actual mounts and label anchors independently of the placement
  // approximation. Project into a 480px square viewport at the home angle.
  const view = new PerspectiveCamera(22, 1, 0.08, 90)
  view.position.fromArray(studioHome.position)
  view.lookAt(...studioHome.target)
  view.updateMatrixWorld(true)
  const project = (world: Vector3) => {
    const p = world.clone().project(view)
    return new Vector2(p.x * 240, p.y * 240)
  }
  const subject = project(new Vector3(...face))
  const equipment = new Map(types.map((type) => [type, fixture(type)]))
  const points = (light: Lamp) => {
    const model = equipment.get(light.type)!
    model.update(light, false)
    return {
      base: new Vector2(model.foot.x, model.foot.z),
      head: project(model.anchor),
      feet: project(model.foot),
    }
  }
  for (const preset of presets)
    for (const type of types.filter((t) => !passive(t))) {
      const lights = preset.lights.slice()
      const previous = lights.map(points)
      while (lights.length < MAX_LIGHTS) {
        const request = newLamp(type, lights.length + 1)
        const added = placeLamp(request, lights)
        const current = points(added)
        const label = preset.name + ' / ' + type + ' / ' + added.name
        for (const existing of previous) {
          assert.ok(existing.base.distanceTo(current.base) > 0.54, label + ' stand spacing')
          assert.ok(
            existing.head.distanceTo(current.head) > (preset.id === 'three' ? 70 : 50),
            label + ' emitter spacing',
          )
          assert.ok(existing.feet.distanceTo(current.feet) > 48, label + ' foot spacing')
        }
        assert.ok(current.head.distanceTo(subject) > 54, label + ' face clearance')
        if (preset.id === 'three') {
          // Check the diffuser itself. Its stand can clear the bust even when
          // the closest corner of a large tilted softbox covers the forehead.
          const model = equipment.get(type)!
          model.group.updateMatrixWorld(true)
          const panel = model.group.getObjectByName('Diffuser') as Mesh
          const vertices = panel.geometry.attributes.position
          const bounds = new Box2()
          for (let i = 0; i < vertices.count; i++) {
            const world = new Vector3().fromBufferAttribute(vertices, i).applyMatrix4(panel.matrixWorld)
            bounds.expandByPoint(project(world))
          }
          assert.ok(bounds.distanceToPoint(subject) > 38, label + ' diffuser clearance')
        }
        assert.ok(added.distance >= 0.45 && added.distance <= 1.84)
        assert.ok(Math.abs(added.azimuth) <= 180)
        assert.deepEqual({ ...added, distance: request.distance, azimuth: request.azimuth }, request)
        previous.push(current)
        lights.push(added)
      }
    }
})

test('Duplicating a light respects switched-off stands and leaves authored positions alone', () => {
  const rig = presets[0]
  const before = structuredClone(rig)
  const copy = {
    ...rig.lights[0],
    id: 'copy',
    name: 'Light 4',
    azimuth: wrap(rig.lights[0].azimuth + 32),
  }
  const lights = [...rig.lights, { ...copy, id: 'occupied', on: false }]
  const placed = placeLamp(copy, lights)
  assert.notEqual(placed.azimuth, copy.azimuth)
  assert.deepEqual(placed, placeLamp(copy, lights))
  assert.deepEqual(rig, before)
})

test('A flag, card or background light stays near its intended source or direction', () => {
  for (const rig of presets) {
    const source = rig.lights.find((l) => !passive(l.type))!
    for (const type of ['Black flag', 'Reflector'] as const) {
      const request = modifier(type, rig.lights.length + 1, source)
      const added = placeLamp(request, rig.lights)
      assert.ok(Math.abs(wrap(added.azimuth - request.azimuth)) <= (type === 'Black flag' ? 12 : 36))
      assert.ok(Math.abs(added.distance - request.distance) <= 0.161)
    }
    const bg = rig.lights.find((l) => l.aim === 'Backdrop')
    if (bg) {
      const added = placeLamp(bg, rig.lights)
      assert.equal(added.aim, 'Backdrop')
      assert.ok(Math.abs(wrap(added.azimuth - bg.azimuth)) <= 45)
    }
  }
})
