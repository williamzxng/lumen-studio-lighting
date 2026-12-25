import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  newLamp,
  passive,
  portraitAim,
  portraitCamera,
  presets,
  types,
  type Lamp,
} from '../src/lighting.ts'
import { fixture, photoCamera } from '../src/scene/equipment.ts'
import { StudioView } from '../src/scene/studioView.ts'

function budget(group: T.Group) {
  let draws = 0,
    shadows = 0,
    triangles = 0
  group.traverseVisible((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    const geometry = mesh.geometry as T.BufferGeometry
    const vertices = geometry.index?.count ?? geometry.getAttribute('position').count
    const copies = mesh instanceof T.InstancedMesh ? mesh.count : 1
    triangles += (vertices / 3) * copies
    draws += Array.isArray(mesh.material) ? geometry.groups.length : 1
    if (mesh.castShadow) shadows++
  })
  return { draws, shadows, triangles }
}

test('Detailed equipment stays batched and the front of every modifier remains pickable', () => {
  for (const type of types) {
    const model = fixture(type)
    model.update(newLamp(type, 1), true)
    model.group.updateMatrixWorld(true)
    const { draws, shadows, triangles } = budget(model.group)
    assert.ok(draws <= 10 && shadows <= 6 && triangles < 12000, type)

    const axis = new T.Vector3(0, 0, -1).applyQuaternion(model.pivot.quaternion)
    const from = model.pivot.position.clone().addScaledVector(axis, 0.9)
    const ray = new T.Raycaster(from, axis.negate())
    const [hit] = ray.intersectObject(model.group)
    assert.equal(hit?.object.name, passive(type) ? type : 'Diffuser', type)
  }
  const { draws, shadows, triangles } = budget(photoCamera(new T.Texture()))
  assert.ok(draws <= 4 && shadows <= 2 && triangles < 10000)
})

test('The tripod gap and folding display accept a drag, while adjacent floor stays free', () => {
  const camera = photoCamera()
  camera.updateMatrixWorld(true)
  const pick = (x: number, y: number) =>
    camera.grip(new T.Ray(new T.Vector3(x, y, 5), new T.Vector3(0, 0, -1)), 0.04)
  assert.ok(pick(0, 0.65))
  assert.ok(pick(-0.22, 1.6))
  assert.equal(pick(0.65, 0.6), undefined)
})

test('All three rubber feet sit flat at floor level, including on a shortened stand', () => {
  const verify = (mesh: T.Mesh) => {
    mesh.updateWorldMatrix(true, false)
    const points = mesh.geometry.getAttribute('position')
    const feet: T.Vector3[] = []
    const centre = mesh.getWorldPosition(new T.Vector3())
    for (let i = 0; i < points.count; i++) {
      const p = new T.Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld)
      assert.ok(p.y >= -1e-6)
      if (p.y > 1e-6 || feet.some((foot) => p.distanceTo(foot) < 0.1)) continue
      assert.ok(p.distanceTo(centre) > 0.25)
      feet.push(p)
    }
    assert.equal(feet.length, 3)
  }
  verify(photoCamera().getObjectByName('Twin-tube camera tripod') as T.Mesh)
  const light = fixture('Fresnel')
  for (const height of [0.54, 2.5]) {
    light.update({ ...newLamp('Fresnel', 1), height }, false)
    verify(light.group.getObjectByName('Folding light stand') as T.Mesh)
  }
})

test('Home and top views fit all preset hardware on narrow, default and widened panels', () => {
  const camera = new T.PerspectiveCamera()
  const controls = new OrbitControls(camera)
  const panel = { clientWidth: 510, clientHeight: 445 }
  Object.defineProperty(controls, 'domElement', { value: panel })
  const view = new StudioView(camera, controls)
  const defaultFrames: T.Matrix4[] = []
  const wideFrame = (lights: Lamp[]) => {
    panel.clientWidth = 1400
    view.frameSetup(lights)
    view.project(1400 / 510)
    view.go(false, false)
    camera.updateMatrixWorld()
    return new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  }
  for (const width of [340, 510]) {
    panel.clientWidth = width
    for (const top of [false, true]) {
      view.go(top, false)
      camera.updateMatrixWorld()
      defaultFrames.push(
        new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
    }
  }
  const models = new Map(types.map((type) => [type, fixture(type)]))
  const v = new T.Vector3()
  function check(group: T.Group, name: string, ...wideFrames: T.Matrix4[]) {
    const frames = [...defaultFrames, ...wideFrames]
    group.updateMatrixWorld(true)
    group.traverseVisible((mesh) => {
      // Ignore the diffuse contact shadow on the floor.
      if (!(mesh instanceof T.Mesh) || mesh.material instanceof T.ShaderMaterial) return
      const attr = mesh.geometry.getAttribute('position')
      const instance = new T.Matrix4()
      for (let n = 0; n < (mesh instanceof T.InstancedMesh ? mesh.count : 1); n++) {
        if (mesh instanceof T.InstancedMesh) mesh.getMatrixAt(n, instance)
        const world = new T.Matrix4().multiplyMatrices(mesh.matrixWorld, instance)
        for (const frame of frames) {
          const clip = new T.Matrix4().multiplyMatrices(frame, world)
          for (let i = 0; i < attr.count; i++) {
            v.fromBufferAttribute(attr, i).applyMatrix4(clip)
            if (Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98)
              assert.fail(`${name} / ${mesh.name} too close to the edge`)
          }
        }
      }
    })
  }
  const regular = wideFrame([])
  const tall = wideFrame(presets.find((p) => p.id === 'overhead')!.lights)
  check(photoCamera(new T.Texture()), 'Camera', regular, tall)
  for (const preset of presets) {
    const wide = wideFrame(preset.lights)
    for (const light of preset.lights) {
      const model = models.get(light.type)!
      model.update(light, false)
      check(model.group, preset.name, wide)
    }
  }
})

test('Reframing keeps the LCD clear and the swivel seated on the tripod', () => {
  const camera = photoCamera(new T.Texture())
  const screen = camera.getObjectByName('Framing monitor') as T.Mesh
  const tripod = camera.getObjectByName('Twin-tube camera tripod')!
  const lens = new T.PerspectiveCamera()
  lens.position.fromArray(portraitCamera)
  camera.updateMatrixWorld(true)
  const ray = new T.Raycaster(lens.position.clone(), new T.Vector3(0, -1, 0))
  const bowl = ray.intersectObject(tripod)[0].point.y
  const { position, normal } = screen.geometry.attributes

  for (const frame of [
    { turn: 0, zoom: 65 },
    { turn: 180, zoom: 190 },
  ]) {
    lens.lookAt(...portraitAim(frame))
    camera.body.quaternion.copy(lens.quaternion)
    camera.updateMatrixWorld(true)
    ray.set(camera.position, new T.Vector3(0, 1, 0))
    assert.ok(ray.intersectObject(camera.body, false)[0].point.y <= bowl)

    // Probe just inside the glass. An overextended hinge can pierce the LCD.
    const center = new T.Box3().setFromObject(screen).getCenter(new T.Vector3())
    const outward = new T.Vector3().fromBufferAttribute(normal, 0).transformDirection(screen.matrixWorld)
    for (let i = 0; i < position.count; i++) {
      const point = screen.localToWorld(new T.Vector3().fromBufferAttribute(position, i))
      for (const inset of [0.1, 0.55]) {
        const from = point.clone().lerp(center, inset).add(outward)
        ray.set(from, outward.clone().negate())
        assert.ok(ray.intersectObject(camera)[0]?.object === screen, 'LCD is obstructed')
        assert.ok(camera.grip(ray.ray, 0.01))
      }
    }
  }
})

test('Diffusion cloth has a neutral falloff and both indicators darken with the lamp', () => {
  for (const type of ['Softbox', 'Octabox', 'Stripbox'] as const) {
    const model = fixture(type)
    const lamp = { ...newLamp(type, 1), power: 95, color: '#ff5435' }
    model.update(lamp, true)
    const diffuser = model.group.getObjectByName('Diffuser') as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >
    const display = model.group.getObjectByName('Gel indicator and control display') as T.Mesh
    assert.equal(display.material, diffuser.material)
    const colour = diffuser.geometry.getAttribute('color')
    const p = diffuser.geometry.getAttribute('position')
    let center = 0,
      rim = 0
    for (let i = 0; i < p.count; i++) {
      const value = colour.getX(i)
      assert.ok(value > 0 && value === colour.getY(i) && value === colour.getZ(i))
      const distance = Math.hypot(p.getX(i), p.getY(i))
      if (distance < 0.001) center = value
      if (distance >= 0.499) rim = Math.max(rim, value)
    }
    assert.ok(rim > 0 && center > 1.5 * rim)
    const lit = diffuser.material.color.clone()
    for (const off of [
      { ...lamp, on: false },
      { ...lamp, power: 0 },
    ]) {
      model.update(off, true)
      const colour = diffuser.material.color
      assert.ok(Math.max(colour.r, colour.g, colour.b) * center < 0.1)
    }
    model.update(lamp, true)
    assert.ok(diffuser.material.color.equals(lit))
  }
})

test('Rear meters track power independently, turn off and reuse the diffuser shader', () => {
  const makeMeter = (type: 'LED panel' | 'Fresnel' | 'Octabox') => {
    const light = fixture(type)
    const indicator = light.group.getObjectByName('Gel indicator and control display') as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >
    const shader = { ...T.ShaderLib.basic, uniforms: { ...T.ShaderLib.basic.uniforms } }
    indicator.material.onBeforeCompile(shader, {} as T.WebGLRenderer)
    const digits = shader.uniforms.powerMeter.value as T.Vector4
    return (power: number, on = true) => {
      light.update({ ...newLamp(type, 1), power, on }, false)
      assert.equal(indicator.visible, on && power > 0)
      return digits
    }
  }
  for (const type of ['LED panel', 'Fresnel', 'Octabox'] as const) {
    const first = makeMeter(type)
    const other = makeMeter(type)
    const low = first(8)
    assert.deepEqual(low.toArray(), [0, 0, 0x7f, 0.04])
    assert.deepEqual(other(100).toArray(), [0x06, 0x3f, 0x3f, 0.5])
    assert.equal(low.w, 0.04)
    assert.deepEqual(first(95).toArray(), [0, 0x6f, 0x6d, 0.475])
    assert.equal(first(95, false).w, 0)
    assert.equal(first(0).w, 0)
    assert.deepEqual(first(200).toArray(), [0x5b, 0x3f, 0x3f, 1])
  }
})

test('All presets keep their tilt pivots attached and the riser locks between the feet and yokes', () => {
  const models = new Map(types.map((type) => [type, fixture(type)]))
  for (const preset of presets) {
    for (const light of preset.lights) {
      const model = models.get(light.type)!
      model.update(light, false)
      model.group.updateMatrixWorld(true)
      const point = (name: string) =>
        model.group.getObjectByName(name)!.getWorldPosition(new T.Vector3())
      const pivot = point('Tilt pivot')
      assert.ok(pivot.distanceTo(point('Lamp mount')) < 1e-6, preset.id)
      assert.ok(Math.hypot(model.foot.x - pivot.x, model.foot.z - pivot.z) < 1e-6, preset.id)
      const locks = model.group.getObjectByName('Riser locks') as T.InstancedMesh
      let previous = 0
      for (let i = 0; i < locks.count; i++) {
        const matrix = new T.Matrix4()
        locks.getMatrixAt(i, matrix)
        const height = matrix.elements[13]
        assert.ok(height > previous && height < model.foot.y, preset.id)
        previous = height
      }
    }
  }
})

test('Cached models release their own instance buffers without changing a second lamp', () => {
  const model = fixture('Fresnel')
  const other = fixture('Fresnel')
  const locks = model.group.getObjectByName('Riser locks') as T.InstancedMesh
  const second = other.group.getObjectByName('Riser locks') as T.InstancedMesh
  assert.notEqual(locks.geometry, second.geometry)
  assert.notEqual(
    locks.geometry.getAttribute('position').array,
    second.geometry.getAttribute('position').array,
  )
  let released = false
  let otherReleased = false
  second.addEventListener('dispose', () => {
    otherReleased = true
  })
  locks.addEventListener('dispose', () => {
    released = true
  })
  locks.geometry.dispose()
  assert.ok(released)
  assert.equal(otherReleased, false)
})
