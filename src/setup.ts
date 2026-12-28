import {
  cameraDefaults,
  cameraLimits,
  sceneScaleLimits,
  type StageSettings,
  worldRig,
  MAX_LIGHTS,
  passive,
  types,
  type Lamp,
  type Rig,
  type Preset,
} from './lighting.ts'
import { PerspectiveCamera } from 'three'
import { frameCamera } from './scene/frameCamera.ts'
import { lightName, tr } from './i18n.ts'

export const setupLimit = 16384
export const linkPrefix = '#lumen=1.'
export const exposureOptions = {
  aperture: [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22],
  shutter: [15, 30, 60, 125, 250, 500, 1000, 2000, 4000],
  iso: [50, 100, 200, 400, 800, 1600, 3200, 6400],
}
function valid(test: unknown): asserts test {
  if (!test) throw new Error('Invalid Lumen setup')
}
function range(n: number, min: number, max: number) {
  valid(Number.isFinite(n) && n >= min && n <= max)
  return n
}
function colour(value: string) {
  valid(typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
  return value
}
function focusSettings({ point, lift }: NonNullable<StageSettings['focus']>) {
  valid(Array.isArray(point) && point.length === 3)
  return {
    point: [range(point[0], -1, 1), range(point[1], -1, 1), range(point[2], -1, 1)] as [
      number,
      number,
      number,
    ],
    lift: range(lift, -1.5, 1.5),
  }
}

function fixture(l: Lamp): Lamp {
  valid(l.locked === undefined || typeof l.locked === 'boolean')
  valid(
    types.includes(l.type) && ['Face', 'Chest', 'Backdrop'].includes(l.aim) && typeof l.on === 'boolean',
  )
  valid(typeof l.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(l.id))
  valid(
    typeof l.name === 'string' &&
      l.name.trim() &&
      l.name.length <= 60 &&
      !/[\u0000-\u001f]/.test(l.name),
  )
  return {
    id: l.id,
    name: l.name,
    type: l.type,
    color: colour(l.color),
    aim: l.aim,
    on: l.on,
    power: range(l.power, 0, 200),
    size: range(l.size, 4, 145),
    beam: range(l.beam, 10, 105),
    ...(l.locked !== undefined && { locked: l.locked }),
    ...(l.roll !== undefined && { roll: range(l.roll, -180, 180) }),
    ...(l.pick !== undefined && { pick: focusSettings(l.pick) }),
    azimuth: range(l.azimuth, -180, 180),
    height: range(l.height, 0.58, 2.85),
    distance: range(l.distance, 0.45, 1.84),
    ...(l.temperature !== undefined && { temperature: range(l.temperature, 2000, 10000) }),
  }
}

// Construct allow-listed data in both directions. Display poses, model data,
// thumbnails, temporary previews and the user's preset library never travel.
export function setup(rig: Rig) {
  valid(Array.isArray(rig.lights) && rig.lights.length <= MAX_LIGHTS)
  const lights = rig.lights.map(fixture)
  valid(new Set(lights.map((l) => l.id)).size === lights.length)
  valid(!lights.length || lights.some((l) => !passive(l.type)))
  return {
    version: 1,
    lights,
    sweep: colour(rig.sweep),
    turn: range(rig.turn, -180, 180),
    sceneTurn: range(rig.sceneTurn ?? 0, -180, 180),
    ...(rig.stage !== undefined && { stage: stageSettings(rig.stage) }),
    ...cameraSettings(rig),
  }
}

function stageSettings(s: StageSettings) {
  valid(typeof s.visible === 'boolean')
  let focus: StageSettings['focus']
  if (s.focus !== undefined) {
    focus = focusSettings(s.focus)
  }
  return {
    ...(focus && { focus }),
    scale: range(s.scale, sceneScaleLimits.min, sceneScaleLimits.max),
    height: range(s.height, 0.1, 1.8),
    diameter: range(s.diameter, 0.2, 1.5),
    visible: s.visible,
  }
}

function cameraSettings(rig: Rig) {
  const c = rig.camera === undefined ? cameraDefaults : rig.camera
  for (const k of ['aperture', 'shutter', 'iso'] as const) valid(exposureOptions[k].includes(c[k]))
  return {
    cameraAngle: range(rig.cameraAngle ?? 0, -180, 180),
    zoom: range(rig.zoom, cameraLimits.zoom.min, cameraLimits.zoom.max),
    exposure: range(rig.exposure, -3, 3),
    camera: {
      height: range(c.height, 0.25, 2.3),
      distance: range(c.distance, cameraLimits.distance.min, cameraLimits.distance.max),
      tilt: range(c.tilt, -60, 60),
      roll: range(c.roll, -90, 90),
      focalLength: range(c.focalLength, cameraLimits.focalLength.min, cameraLimits.focalLength.max),
      aperture: c.aperture,
      shutter: c.shutter,
      iso: c.iso,
    },
  }
}

export type CameraFrame = ReturnType<typeof cameraSettings>

// The editor values round-trip on their own. Also supply a resolved Y-up pose
// and the actual cropped projection for tools that need a physical camera.
export function cameraFile(rig: Rig, viewport?: PerspectiveCamera) {
  const scale = rig.stage?.scale ?? 1
  const lens = new PerspectiveCamera()
  const placed = worldRig(rig)
  frameCamera(lens, placed, rig.cameraAngle ?? 0, 1)
  return {
    version: 1,
    kind: 'lumen.camera',
    ...cameraSettings(rig),
    sceneScale: scale,
    world: {
      units: 'm',
      up: '+Y',
      forward: '-Z',
      position: lens.position.toArray(),
      quaternionXYZW: lens.quaternion.toArray(),
      ...(placed.aimPoint && { focusPoint: placed.aimPoint }),
      verticalFovDegrees: (viewport ?? lens).getEffectiveFOV(),
      aspect: (viewport ?? lens).aspect,
    },
  }
}

// Earlier v1 files, links and saved cards allowed a typed distance up to 10 m.
// Migrate on read only. Keep validation strict for new saves and malformed files.
export function restoreCameraRange<T extends Pick<Rig, 'camera'>>(rig: T): T {
  const distance = rig.camera?.distance
  if (typeof distance === 'number' && distance > cameraLimits.distance.max && distance <= 10)
    return { ...rig, camera: { ...rig.camera, distance: cameraLimits.distance.max } }
  return rig
}

export function parseCamera(text: string): CameraFrame {
  valid(text.length <= setupLimit)
  const raw = JSON.parse(text)
  valid(raw.version === 1 && raw.kind === 'lumen.camera' && raw.camera && raw.cameraAngle !== undefined)
  return cameraSettings(restoreCameraRange(raw))
}

export function parseSetup(text: string): Preset {
  valid(text.length <= setupLimit)
  const raw = JSON.parse(text)
  valid(raw.version === 1 && raw.kind === undefined)
  return {
    ...setup(restoreCameraRange(raw)),
    id: 'shared',
    name: 'Imported setup',
    category: 'Imported',
    tip: 'Your saved setup. Click a light to isolate it, or drag to move it.',
  }
}

// Compact positional arrays have their own version in the fragment. Unlike
// query parameters the fragment is never sent in a request for the page.
export function fragment(rig: Rig) {
  const { camera, lights, ...rest } = setup(rig)
  const fields = lights.map(
    ({
      name,
      type,
      color,
      aim,
      on,
      power,
      size,
      beam,
      azimuth,
      height,
      distance,
      temperature,
      locked,
      roll,
      pick,
    }) => [
      name,
      type,
      color,
      aim,
      on,
      power,
      size,
      beam,
      azimuth,
      height,
      distance,
      temperature,
      ...(locked !== undefined || roll !== undefined || pick
        ? [locked ?? null, roll ?? null, pick ?? null]
        : []),
    ],
  )
  const bytes = new TextEncoder().encode(JSON.stringify({ ...rest, camera, lights: fields }))
  return (
    linkPrefix +
    btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  )
}
export function fromFragment(hash: string) {
  valid(hash.startsWith(linkPrefix) && hash.length <= setupLimit)
  const encoded = hash.slice(linkPrefix.length).replaceAll('-', '+').replaceAll('_', '/')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
  )
  const data = JSON.parse(text)
  valid(Array.isArray(data.lights) && data.lights.length <= MAX_LIGHTS)
  data.lights = data.lights.map((row: unknown[], i: number) => {
    valid(Array.isArray(row) && (row.length === 12 || row.length === 15))
    const [
      name,
      type,
      color,
      aim,
      on,
      power,
      size,
      beam,
      azimuth,
      height,
      distance,
      temperature,
      locked,
      roll,
      pick,
    ] = row
    return {
      id: 'shared-' + i,
      name,
      type,
      color,
      aim,
      on,
      power,
      size,
      beam,
      azimuth,
      height,
      distance,
      temperature: temperature ?? undefined,
      locked: locked ?? undefined,
      roll: roll ?? undefined,
      pick: pick ?? undefined,
    }
  })
  return parseSetup(JSON.stringify(data))
}
export function description(rig: Rig) {
  const spacing = rig.stage?.scale ?? 1
  const { lights, sweep, turn, sceneTurn, cameraAngle, zoom, camera: c, exposure } = setup(rig)
  return [
    'Lumen · ' + tr('Studio lighting'),
    ...(rig.stage
      ? [
          tr('Scene spacing') +
            ' ' +
            Math.round(rig.stage.scale * 100) +
            '% · ' +
            tr('Podium') +
            ' ' +
            (rig.stage.visible ? rig.stage.height + ' m × Ø ' + rig.stage.diameter + ' m' : tr('Off')),
        ]
      : []),
    ...(rig.stage?.focus
      ? [
          tr('Focus point') +
            ' · XYZ ' +
            rig.stage.focus.point.map((n) => n.toFixed(3)).join(', ') +
            ' m · ' +
            tr('Height offset') +
            ' ' +
            rig.stage.focus.lift +
            ' m',
        ]
      : []),
    tr('Backdrop') +
      ' ' +
      sweep +
      ' · ' +
      tr('Subject angle') +
      ' ' +
      turn +
      '° · ' +
      tr('Set angle') +
      ' ' +
      sceneTurn +
      '°',
    tr('Camera') +
      ' ' +
      cameraAngle +
      '° · ' +
      tr('Height') +
      ' ' +
      c.height +
      ' m · ' +
      tr('Distance') +
      ' ' +
      Number((c.distance * spacing).toFixed(4)) +
      ' m · ' +
      tr('Tilt') +
      ' ' +
      c.tilt +
      '° · ' +
      tr('Roll') +
      ' ' +
      c.roll +
      '° · ' +
      c.focalLength +
      ' mm · ' +
      tr('Zoom') +
      ' ' +
      Math.round(zoom) +
      '%',
    'f/' + c.aperture + ' · 1/' + c.shutter + ' s · ISO ' + c.iso + ' · ' + exposure + ' EV',
    ...lights.map((l) =>
      [
        lightName(l.name),
        tr(l.type),
        tr(l.on ? 'On' : 'Off'),
        l.type === 'Black flag' ? '' : l.power + '% ' + l.color,
        l.size + ' cm',
        tr('Angle') + ' ' + Number(l.azimuth.toFixed(2)) + '°',
        tr('Height') + ' ' + l.height.toFixed(2) + ' m',
        tr('Distance') + ' ' + (l.distance * spacing).toFixed(2) + ' m',
        tr('Aim at') +
          ' ' +
          (l.pick
            ? tr('Picked point') + ' · XYZ ' + l.pick.point.map((v) => v.toFixed(3)).join(', ') + ' m'
            : l.aim === 'Face' && rig.stage?.focus
              ? tr('Focus point')
              : tr(l.aim)),
        l.roll ? tr('Roll') + ' ' + l.roll + '°' : '',
        l.locked ? tr('Position locked') : '',
        l.type === 'Fresnel' ? tr('Beam') + ' ' + l.beam + '°' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  ].join('\n')
}
