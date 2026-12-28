import * as T from 'three'
import { subjectFrame } from './frameCamera.ts'
import { podiumTrim } from './pedestal.ts'
import { sweepReturn } from './sweepReturn.ts'
import {
  MAX_LIGHTS,
  plinthRadius,
  baseHeight,
  defaultStage,
  passive,
  studioAmbient,
  spacingGain,
  dimensions,
  position,
  target,
  type Lamp,
  type Rig,
} from '../lighting.ts'

export const makeEmitter = () => ({
  origin: new T.Vector3(),
  normal: new T.Vector3(),
  side: new T.Vector3(),
  up: new T.Vector3(),
  radiance: new T.Color(),
  cutoff: 0,
  shape: 0,
})
type Emitter = ReturnType<typeof makeEmitter>

// Side and up store the entire width and height in metres, with the normal
// pointing out of the front of the fixture. This matches its model in Studio.
export function orient(source: Emitter, l: Lamp) {
  const [width, height] = dimensions(l)
  source.origin.set(...position(l))
  source.normal.fromArray(target(l)).sub(source.origin).normalize()
  source.side.crossVectors(source.normal, T.Object3D.DEFAULT_UP).normalize()
  if (!source.normal.lengthSq()) source.normal.set(0, -1, 0)
  if (!source.side.lengthSq()) source.side.set(1, 0, 0)
  // Local +Z points behind the light, opposite its emission normal.
  if (l.roll) source.side.applyAxisAngle(source.normal, -T.MathUtils.degToRad(l.roll))
  source.up.crossVectors(source.side, source.normal).multiplyScalar(height)
  source.side.multiplyScalar(width)
  source.shape =
    l.type === 'Bare bulb' || l.type === 'Tube'
      ? 2
      : l.type === 'Fresnel' || l.type === 'Octabox'
        ? 1
        : 0
  source.cutoff = l.type === 'Fresnel' ? Math.cos(T.MathUtils.degToRad(l.beam / 2)) : 0
  const factor = l.type === 'Fresnel' ? (l.aim === 'Backdrop' ? 3.65 : 1.5) : 1
  source.radiance.set(l.color).multiplyScalar(l.power * 0.014 * factor * spacingGain(l))
}

// Treat a reflector as a diffuse rectangle lit by the active emitters at its
// centre. The reflected colour and strength depend on both angles and distance.
export function bounceCard(card: Emitter, l: Lamp, lamps: Emitter[], count: number) {
  orient(card, l)
  const incident = new T.Color(0)
  const wi = new T.Vector3()
  for (let i = 0; i < count; i++) {
    const source = lamps[i]
    wi.subVectors(source.origin, card.origin)
    const d2 = wi.lengthSq()
    wi.normalize()
    let emit = source.shape > 1.5 ? 1 : Math.max(0, -wi.dot(source.normal))
    if (source.cutoff > 0)
      emit *= T.MathUtils.smoothstep(emit, source.cutoff, T.MathUtils.lerp(source.cutoff, 1, 0.87))
    const cosine = Math.max(0, wi.dot(card.normal))
    incident.add(source.radiance.clone().multiplyScalar((emit * cosine) / Math.max(0.1, d2)))
  }
  const area = card.side.length() * card.up.length()
  card.radiance
    .set(l.color)
    .multiply(incident)
    .multiplyScalar((area * (l.power / 100)) / Math.PI)
}

// Both views use the same physical light sources, gels, flags, reflected
// emitters and indirect room colours. Each renderer owns its uniform data.
export function lightingUniforms() {
  return {
    inverseTurn: { value: new T.Matrix3() },
    inverseSet: { value: new T.Matrix3() },
    paperSpread: { value: 1 },
    paperExtension: { value: new T.Vector3() },
    roomPositive: { value: new T.Matrix3() },
    roomNegative: { value: new T.Matrix3() },
    lampCount: { value: 0 },
    lamps: { value: Array.from({ length: MAX_LIGHTS }, makeEmitter) },
    boards: { value: Array.from({ length: MAX_LIGHTS }, makeEmitter) },
    boardCount: { value: 0 },
    // One neutral smoke-grey marble for live, monitor and export.
    plinthRadius: { value: plinthRadius },
    podiumScale: { value: new T.Vector2(1, 1) },
    podiumTrim: { value: 1 },
    hasPodium: { value: true },
    customSubject: { value: false },
    useMaterials: { value: false },
    modelScale: { value: 1 },
    modelOrigin: { value: new T.Vector3() },
    modelCentre: { value: new T.Vector3() },
    basePaint: { value: new T.Color('#898b8e') },
    backdrop: { value: new T.Color() },
    ambientRoom: { value: new T.Color() },
    sky: { value: new T.Color() },
  }
}
export function setLighting(u: ReturnType<typeof lightingUniforms>, rig: Rig) {
  const enabled = rig.lights.filter((l) => l.on && !passive(l.type) && l.power > 0)
  const panels = rig.lights.filter((l) => l.on && passive(l.type))
  const lamps = u.lamps.value
  u.inverseTurn.value.setFromMatrix4(new T.Matrix4().makeRotationY(-T.MathUtils.degToRad(rig.turn)))
  u.inverseSet.value.setFromMatrix4(
    new T.Matrix4().makeRotationY(-T.MathUtils.degToRad(rig.sceneTurn ?? 0)),
  )
  u.customSubject.value = rig.subjectY !== undefined
  u.useMaterials.value = !!rig.modelOriginal
  const stage = rig.stage ?? defaultStage
  u.paperSpread.value = Math.max(1, stage.scale)
  u.podiumScale.value.set(stage.diameter / (2 * plinthRadius), stage.height / baseHeight)
  u.podiumTrim.value = podiumTrim(stage)
  u.hasPodium.value = stage.visible
  const { rotation, position, centre, scale } = subjectFrame(rig)
  if (rig.subjectY !== undefined)
    u.inverseTurn.value.setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(rotation.invert()))
  u.modelScale.value = scale
  u.modelOrigin.value.copy(position)
  u.modelCentre.value.copy(centre)
  u.backdrop.value.set(rig.sweep)
  u.ambientRoom.value.setRGB(...studioAmbient(rig.lights))
  u.sky.value.setRGB(0, 0, 0)
  enabled.forEach((l, i) => {
    const source = lamps[i]
    orient(source, l)
    if (l.aim !== 'Backdrop') {
      u.sky.value.add(source.radiance.clone().multiplyScalar(0.012 / (1 + l.distance * l.distance)))
    }
  })
  let count = enabled.length
  panels.forEach((l, i) => {
    orient(u.boards.value[i], l)
    if (l.type === 'Reflector' && l.power > 0 && enabled.length) {
      bounceCard(lamps[count++], l, lamps, enabled.length)
    }
  })
  sweepReturn(
    u.roomPositive.value,
    u.roomNegative.value,
    u.inverseSet.value,
    u.backdrop.value,
    lamps,
    count,
    !stage.visible && u.customSubject.value ? centre.y : undefined,
    u.paperSpread.value,
  )
  u.boardCount.value = panels.length
  u.lampCount.value = count
  return { enabled, panels }
}
