import {
  baseHeight,
  defaultStage,
  stageOffset,
  resolveFocus,
  type StageSettings,
  type FocusPoint,
} from './scene/subject.ts'
export {
  baseHeight,
  defaultStage,
  stageOffset,
  plinthRadius,
  podiumTop,
  podiumRadius,
  scaledHeight,
  type StageSettings,
  type FocusPoint,
} from './scene/subject.ts'
export const types = [
  'Softbox',
  'Octabox',
  'Stripbox',
  'Fresnel',
  'LED panel',
  'Tube',
  'Bare bulb',
  'Reflector',
  'Black flag',
] as const
export type Fixture = (typeof types)[number]
export type Lamp = {
  id: string
  name: string
  type: Fixture
  color: string
  power: number
  size: number
  azimuth: number
  height: number
  distance: number
  aim: 'Face' | 'Backdrop' | 'Chest'
  on: boolean
  beam: number
  temperature?: number
  locked?: boolean
  roll?: number
  pick?: FocusPoint
  // World-space copy only. Editor angles stay relative to the set.
  aimTurn?: number
  aimPoint?: readonly [number, number, number]
  stage?: StageSettings
  subjectY?: number
}
export const cameraLimits = {
  distance: { min: 0.25, max: 5 },
  focalLength: { min: 5, max: 200 },
  zoom: { min: 25, max: 300 },
} as const
export const cameraDefaults = {
  height: 1.455,
  distance: 2.12,
  tilt: 0,
  roll: 0,
  focalLength: 62,
  aperture: 4,
  shutter: 125,
  iso: 100,
}
export type CameraSettings = typeof cameraDefaults
export const modelScaleLimits = { min: 0.25, max: 10 } as const
export const sceneScaleLimits = { min: 0.75, max: 4 } as const
// Session-only offsets in set metres, local angles in degrees and a uniform scale.
// Seat is the vertical correction per unit of scale after seating a tilted mesh.
export const fittedModel = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1, seat: 0 }
export type ModelPose = typeof fittedModel
export type Rig = {
  aimPoint?: readonly [number, number, number]
  stage?: StageSettings
  camera?: CameraSettings
  // Only assigned on display copies, never serialized.
  subjectY?: number
  modelPose?: ModelPose
  modelOriginal?: boolean
  lights: Lamp[]
  sweep: string
  exposure: number
  turn: number
  zoom: number
  sceneTurn?: number
  cameraAngle?: number
  // A fractional mix is used only while fading between display modes.
  monochrome?: boolean | number
}
export type Preset = Rig & {
  id: string
  name: string
  category: string
  tip: string
  thumb?: string
  neutralThumb?: string
}

export const MAX_LIGHTS = 6
export const portraitCamera = [0, cameraDefaults.height, cameraDefaults.distance] as const

// The original 21.9° vertical gate corresponds to a 62 mm lens on a 24 mm tall sensor.
export function lensFov(mm: number, gate = 21.9) {
  if (mm === cameraDefaults.focalLength) return gate
  return (
    (360 / Math.PI) * Math.atan((Math.tan((gate * Math.PI) / 360) * cameraDefaults.focalLength) / mm)
  )
}
export function exposureEV({ camera: c = cameraDefaults, exposure }: Rig) {
  return (
    exposure +
    Math.log2(
      (c.iso / cameraDefaults.iso) *
        (cameraDefaults.shutter / c.shutter) *
        (cameraDefaults.aperture / c.aperture) ** 2,
    )
  )
}
// The baked distance volume was generated relative to the neck's footprint.
export const seat = { x: 0.0798, z: -0.0126 }
export const defaultFrame = { turn: 21, zoom: 100 }

// The portrait and tripod monitor share a wider lens at the 100% setting.
export function portraitZoom(percent: number) {
  return 0.9 * (percent / 100)
}

// The scan's head sits off the centre of its neck. Turn around the foot
// of the cast and pan the lens to follow the head, raising it on close-ups.
// Use the same target in the portrait frame and in studio world space.
export function portraitAim({
  aimPoint,
  turn,
  zoom,
  subjectY,
  stage = defaultStage,
}: Pick<Rig, 'turn' | 'zoom' | 'subjectY' | 'stage' | 'aimPoint'>) {
  if (aimPoint) return aimPoint
  if (subjectY !== undefined) return [0, subjectY + stageOffset(stage), 0] as const
  const a = (turn * Math.PI) / 180
  const t = clamp((zoom - 100) / 90, 0, 1)
  return [
    -seat.x * Math.cos(a) - seat.z * Math.sin(a),
    1.381 + 0.069 * t * t * (3 - 2 * t) + stageOffset(stage),
    seat.x * Math.sin(a) - seat.z * Math.cos(a),
  ] as const
}

export function applyLighting(
  p: Preset,
  frame: Pick<Rig, 'turn' | 'zoom' | 'sceneTurn' | 'cameraAngle' | 'camera' | 'stage'>,
): Rig {
  return {
    lights: p.lights,
    sweep: p.sweep,
    exposure: p.exposure,
    turn: frame.turn,
    zoom: frame.zoom,
    sceneTurn: frame.sceneTurn ?? 0,
    cameraAngle: frame.cameraAngle ?? 0,
    ...(frame.camera && { camera: frame.camera }),
    ...(frame.stage && { stage: frame.stage }),
  }
}
export const face = [0, 1.46, 0.085] as const
export const sizes: Record<Fixture, number> = {
  Softbox: 68,
  Octabox: 90,
  Stripbox: 80,
  Fresnel: 13,
  'LED panel': 50,
  Tube: 80,
  'Bare bulb': 9,
  Reflector: 84,
  'Black flag': 46,
}
export function dimensions(l: Lamp) {
  const d = l.size / 100
  return [
    d * (l.type === 'Tube' ? 0.066 : l.type === 'Stripbox' ? 0.29 : l.type === 'Softbox' ? 0.82 : 1),
    d * (l.type === 'LED panel' ? 0.65 : 1),
  ]
}
export function position(l: Lamp) {
  const a = (l.azimuth * Math.PI) / 180
  return [Math.sin(a) * l.distance, l.height, Math.cos(a) * l.distance] as const
}
export function target(l: Pick<Lamp, 'aim' | 'aimTurn' | 'subjectY' | 'stage' | 'aimPoint'>) {
  const stage = l.aim === 'Backdrop' ? defaultStage : (l.stage ?? defaultStage)
  if (l.aimPoint && l.aim !== 'Backdrop') {
    if (l.aim === 'Face') return l.aimPoint
    // Keep a lower fill below the shared target, even while tracking a specific feature.
    const [x, y, z] = l.aimPoint
    const drop = l.subjectY === undefined ? face[1] - 1.19 : (l.subjectY - baseHeight) / 2
    return [x, y - drop, z] as const
  }
  if (l.subjectY !== undefined && l.aim !== 'Backdrop')
    return [
      0,
      (l.aim === 'Chest' ? (baseHeight + l.subjectY) / 2 : l.subjectY) + stageOffset(stage),
      0,
    ] as const
  const [x, y, z] =
    l.aim === 'Backdrop' ? [0.15, 1.46, -2.55] : l.aim === 'Chest' ? [0, 1.19, 0.075] : face
  const spread = l.aim === 'Backdrop' ? Math.max(1, l.stage?.scale ?? 1) : 1
  const angle = ((l.aimTurn ?? 0) * Math.PI) / 180
  return [
    (x * Math.cos(angle) + z * Math.sin(angle)) * spread,
    y + stageOffset(stage),
    (z * Math.cos(angle) - x * Math.sin(angle)) * spread,
  ] as const
}

// One turntable transform for the bust, emitters and modifiers. Never
// accumulate angle deltas into the preset as the slider moves back and forth.
export function worldLights(lights: Lamp[], sceneTurn = 0, subjectY?: number, stage?: StageSettings) {
  if (subjectY !== undefined || stage) {
    const spacing = stage?.scale ?? 1
    lights = lights.map((l) => ({ ...l, subjectY, stage, distance: l.distance * spacing }))
  }
  return sceneTurn
    ? lights.map((l) => ({ ...l, azimuth: wrap(l.azimuth + sceneTurn), aimTurn: sceneTurn }))
    : lights
}
export function worldRig(
  rig: Rig,
  lights = worldLights(rig.lights, rig.sceneTurn, rig.subjectY, rig.stage),
): Rig {
  const placed: Rig = { ...rig, lights, turn: wrap(rig.turn + (rig.sceneTurn ?? 0)) }
  if (rig.stage?.focus || lights.some((l) => l.pick)) {
    const aimPoint = rig.stage?.focus && resolveFocus(placed, rig.stage.focus)
    placed.aimPoint = aimPoint
    placed.lights = lights.map((l) => {
      if (l.pick) return { ...l, aim: 'Face', aimPoint: resolveFocus(placed, l.pick) }
      return aimPoint ? { ...l, aimPoint } : l
    })
  }
  // The editable distances stay in the saved setup. Only the horizontal
  // radius changes on the placed copy. One world unit always equals a metre.
  const spacing = rig.stage?.scale ?? 1
  if (spacing !== 1) {
    const camera = rig.camera ?? cameraDefaults
    placed.camera = { ...camera, distance: camera.distance * spacing }
  }
  return placed
}

// A fixed-size emitter falls off with squared distance. Compensate at
// its aim point, keeping the physical light size and the power dial intact.
// Near-coincident picked points must not cause unbounded exposure changes.
export function spacingGain(l: Lamp) {
  const spacing = l.stage?.scale ?? 1
  if (spacing === 1 || passive(l.type)) return 1
  const [x, y, z] = position(l)
  const [tx, ty, tz] = target(l)
  const wall = l.aim === 'Backdrop' ? Math.max(1, spacing) : 1
  const rise = (y - ty) ** 2
  const before = (x / spacing - tx / wall) ** 2 + rise + (z / spacing - tz / wall) ** 2
  const after = (x - tx) ** 2 + rise + (z - tz) ** 2
  return clamp(after / Math.max(0.002, before), 0.05, 32)
}
// The portrait shaders work in camera coordinates. Moving the tripod
// around the turntable is equivalent to the opposite turn of the set.
export function shotAngle(rig: Rig) {
  const angle = (rig.sceneTurn ?? 0) - (rig.cameraAngle ?? 0)
  return angle === 180 ? 180 : wrap(angle)
}
export function shotRig(rig: Rig, placed?: Lamp[]): Rig {
  return worldRig({ ...rig, sceneTurn: shotAngle(rig) }, placed)
}
export function cameraPosition(angle = 0, camera = cameraDefaults) {
  const a = (angle * Math.PI) / 180
  return [Math.sin(a) * camera.distance, camera.height, Math.cos(a) * camera.distance] as const
}
export function localEdit(patch: Partial<Lamp>, sceneTurn = 0) {
  return sceneTurn && patch.azimuth !== undefined
    ? { ...patch, azimuth: wrap(patch.azimuth - sceneTurn) }
    : patch
}

function light(
  name: string,
  type: Fixture,
  azimuth: number,
  height: number,
  distance: number,
  power: number,
  color: string,
  size = sizes[type],
  aim: Lamp['aim'] = 'Face',
  beam = 48,
): Lamp {
  return {
    id: name.toLowerCase().replaceAll(' ', '-'),
    name,
    type,
    azimuth,
    height,
    distance,
    power,
    color,
    size,
    aim,
    on: true,
    beam,
  }
}

const ivory = '#ffefdc',
  sky = '#c6ddff'
function key(angle = -56, h = 2.1, power = 95, size = 64, color = ivory, type: Fixture = 'Softbox') {
  return light('Key', type, angle, h, 1.14, power, color, size)
}
function fill(power = 13, color = sky, angle = 48) {
  return light('Fill', 'Octabox', angle, 1.65, 1.29, power, color, 90)
}
function rim(power = 70, color = '#c3deff', angle = 136) {
  return light('Rim', 'Stripbox', angle, 2.02, 1.08, power, color, 82)
}
function backdrop(color: string, power = 60) {
  return light('Backdrop', 'Fresnel', -151, 1.15, 1.17, power, color, 12, 'Backdrop', 58)
}
function look(
  id: string,
  name: string,
  category: string,
  lights: Lamp[],
  tip: string,
  sweep = '#73757b',
): Preset {
  return { id, name, category, lights, tip, sweep, ...defaultFrame, exposure: 0 }
}
export const presets: Preset[] = [
  look(
    'three',
    'Three-point',
    'Essentials',
    [key(-56, 2.11, 100, 68), fill(11), rim(84)],
    'The key shapes the face, the fill opens the shadows and the rim separates the curls from the background.',
    '#b7bdc8',
  ),
  look(
    'rembrandt',
    'Rembrandt',
    'Portrait',
    [key(-60, 2.06, 112, 47, '#ffe2bd'), fill(4, '#ffdbbd')],
    'Look for a small triangle of light on the far cheek where the nose shadow meets the cheek shadow.',
    '#66534c',
  ),
  look(
    'split',
    'Split light',
    'Portrait',
    [key(-98, 1.68, 116, 42, '#f6f8ff'), fill(2, '#cad6ea')],
    'A light at the side divides the face into two halves. Move it forward to bring the far eye back into view.',
    '#4b4f5b',
  ),
  look(
    'butterfly',
    'Butterfly',
    'Portrait',
    [
      key(-22, 2.37, 112, 58, '#fff3e4', 'Octabox'),
      light('Fill', 'LED panel', -34, 1.45, 0.82, 2, '#ffffff', 48),
      backdrop('#fff1e3', 42),
    ],
    'A raised frontal key creates a small butterfly-shaped shadow directly under the nose.',
    '#aaa7a4',
  ),
  look(
    'aqua',
    'Red & aqua',
    'Colour',
    [
      key(-61, 1.88, 98, 69, '#ff614a'),
      fill(14, '#b282ff'),
      rim(152, '#27eaff', 115),
      backdrop('#4b98cb', 96),
    ],
    'Warm light models the near cheek. The cool strip behind David traces a second colour along the jaw.',
    '#7e818c',
  ),
  look(
    'ember',
    'Ember',
    'Colour',
    [backdrop('#ff6b18', 190), rim(83, '#ff9b54', -130), key(-40, 2, 12, 44, '#ff9265')],
    'Start with the orange pool on the backdrop. A narrow edge light brings the silhouette into focus.',
    '#b1a39b',
  ),
  look(
    'soft',
    'Soft daylight',
    'Essentials',
    [key(-38, 1.94, 110, 120, '#f4f8ff', 'Octabox'), fill(40, '#f9f2e7'), backdrop('#dbe8ff', 34)],
    'The wide modifier wraps around the nose. Reduce its size to see the shadow edge become sharper.',
    '#b4b7bb',
  ),
  look(
    'low',
    'Low key',
    'Essentials',
    [key(-79, 2.16, 106, 53, '#ffe9d3')],
    'With no fill, the far cheek fades into shadow. Add a softbox on the opposite side to reveal its shape.',
    '#383536',
  ),
  look(
    'violet',
    'Ultraviolet',
    'Colour',
    [
      key(-67, 1.92, 114, 52, '#9162ff'),
      rim(165, '#ff469f', 119),
      fill(22, '#7280ff'),
      backdrop('#a054ff', 98),
    ],
    'Violet and pink overlap on the stone. Solo the lights to see how the colours mix.',
    '#87828f',
  ),
  look(
    'edge',
    'Edge light',
    'Essentials',
    [
      rim(114, '#e6f6ff', 135),
      light('Edge', 'Stripbox', -130, 1.72, 1.06, 95, '#eff5ff'),
      fill(2, '#ced7e6'),
    ],
    'Two narrow sources behind the head describe its outline while the front stays dark.',
    '#353537',
  ),
  look(
    'loop',
    'Loop light',
    'Portrait',
    [key(-41, 2, 90, 43), fill(11, '#fff3ee'), rim(38, '#ffecdc')],
    'Watch the short loop cast by the nose. Move the key sideways until it connects with the cheek shadow.',
    '#846d5d',
  ),
  look(
    'clamshell',
    'Clamshell',
    'Portrait',
    [
      key(-22, 2.38, 87, 74, '#ffefdc', 'Octabox'),
      light('Lower fill', 'LED panel', -22, 0.87, 0.94, 13, '#f1e5d7', 68),
      rim(44),
    ],
    'Light from below lifts the shadow under the chin. Switch it off and inspect the eye sockets.',
    '#99918d',
  ),
  look(
    'midnight',
    'Moonlight',
    'Colour',
    [key(-84, 2.33, 140, 35, '#638eff'), rim(130, '#98dbff', 121), backdrop('#305bcc', 54)],
    'A high, narrow blue key leaves the eyes in shadow. The brighter edge separates the hair from the night.',
    '#6b788c',
  ),
  look(
    'hard',
    'Hard light',
    'Essentials',
    [key(-40, 2.05, 86, 10, '#ffe7c2', 'Fresnel')],
    'A small source casts a defined nose shadow. Switch to an octabox to compare softness.',
    '#908379',
  ),
  look(
    'high',
    'High key',
    'Portrait',
    [key(-31, 1.92, 75, 95, '#fffbf8', 'Octabox'), fill(48, '#ffffff'), backdrop('#ffffff', 176)],
    'A bright sweep and generous fill keep the tonal range light while preserving a soft shadow below the chin.',
    '#eeeeee',
  ),
  look(
    'sunset',
    'Golden hour',
    'Colour',
    [
      key(-78, 1.73, 119, 28, '#ffb34d'),
      fill(17, '#86aaff'),
      rim(100, '#ff772e', 136),
      backdrop('#ff8850', 36),
    ],
    'A low, warm light grazes the stone like a setting sun. The cooler fill suggests open sky.',
    '#89716a',
  ),
  look(
    'flat',
    'Flat light',
    'Portrait',
    [
      key(-25, 1.78, 32, 105, '#fff9f0', 'Octabox'),
      light('Fill', 'Octabox', 25, 1.78, 1.14, 32, '#fff9f0', 105),
    ],
    'The two boxes sit at equal power on either side of the lens. Reduce one to bring back the shape of the nose.',
    '#b3b6b6',
  ),
  look(
    'badger',
    'Badger',
    'Portrait',
    [
      light('Left edge', 'Softbox', -112, 1.93, 1.12, 95, '#ffeede', 69),
      light('Right edge', 'Softbox', 112, 1.93, 1.12, 95, '#ecf5ff', 69),
      fill(6, '#fff1da', 0),
    ],
    'Both sources sit behind the cheeks. Move one towards the camera to see the band of shadow down the middle narrow.',
    '#777574',
  ),
  look(
    'short',
    'Short light',
    'Portrait',
    [key(-71, 1.79, 88, 82, '#eedcca'), fill(5, '#aec2ee', 76), backdrop('#fca678', 38)],
    'Light the narrow side of the turned face. Follow the shadow across the broad cheek closest to camera.',
    '#6d5147',
  ),
  look(
    'broad',
    'Broad light',
    'Portrait',
    [key(53, 1.98, 92, 76, '#ffeed6'), fill(7, '#c4d7ff', -61), rim(38, '#ffcf9a', -148)],
    'Compare this with Short light. The side facing the camera now carries most of the exposure.',
    '#aca399',
  ),
  look(
    'cover',
    'Cover light',
    'Portrait',
    [
      key(-16, 2.29, 86, 45, '#fff6f2', 'Octabox'),
      light('Lower fill', 'LED panel', -1, 0.85, 0.95, 22, '#fff2e4', 65),
      rim(75, '#fff0eb', 149),
      light('Edge', 'Stripbox', -139, 2, 1.24, 48, '#e6f0ff'),
      backdrop('#ffdaca', 55),
    ],
    'Reduce the upper source size for crisp contouring, then raise the lower fill to soften shadows under the eyes.',
    '#bca39c',
  ),
  look(
    'overhead',
    'Overhead',
    'Essentials',
    [light('Key', 'Softbox', -6, 2.84, 0.46, 108, '#fff4e6', 78), fill(4, '#bfd5ff', 10)],
    'Watch the brow shade the eyes under a high softbox. Lower the key to bring the gaze forward.',
    '#454851',
  ),
  look(
    'below',
    'Underlight',
    'Essentials',
    [light('Key', 'LED panel', -11, 0.64, 0.74, 62, '#daeaff', 48), rim(28, '#a3c5ea', 123)],
    'A low panel throws shadows upwards. Raise it past the chin to see the familiar downward shadows return.',
    '#3e4555',
  ),
  look(
    'silhouette',
    'Silhouette',
    'Essentials',
    [light('Backdrop', 'Fresnel', -178, 1.16, 1.01, 200, '#fff4dd', 12, 'Backdrop', 77)],
    'The only light points at the sweep. Narrow its beam to change how much of the outline is readable.',
    '#d3d1cf',
  ),
  look(
    'window',
    'North window',
    'Daylight',
    [light('Key', 'Softbox', -76, 1.84, 1.05, 99, '#d7e8ff', 142), fill(13, '#fff2d0', 61)],
    'Make the broad side light smaller and compare the penumbra along the nose with the original window.',
    '#9aabbc',
  ),
  look(
    'cloud',
    'Overcast',
    'Daylight',
    [
      light('Key', 'Octabox', 14, 2.75, 1.17, 126, '#ebf4ff', 145),
      light('Fill', 'Softbox', -63, 1.62, 1.34, 47, '#e6edf9', 139),
      rim(48, '#dcefff', 123),
    ],
    'Large cool sources illuminate several planes at once. Lower the fill until the shadow side starts to separate.',
    '#ced1da',
  ),
  look(
    'noon',
    'High noon',
    'Daylight',
    [
      light('Key', 'Fresnel', 42, 2.8, 0.91, 161, '#fff5db', 6, 'Face', 64),
      fill(28, '#b7dcff', -40),
      backdrop('#d3ebff', 133),
    ],
    'A small high source casts a sharp shadow under the brow. Widen the source and watch that edge blur.',
    '#9dbece',
  ),
  look(
    'horizon',
    'Last light',
    'Daylight',
    [
      light('Key', 'Fresnel', -100, 1.55, 1.35, 182, '#ff9c4e', 15, 'Face', 56),
      light('Fill', 'Softbox', 9, 2.15, 1.25, 26, '#aab9ff', 125),
      rim(83, '#ff5340', 141),
      backdrop('#ff9153', 126),
    ],
    'A low warm beam skims the profile while blue skylight fills the shadows. Change the key height to shift the time of day.',
    '#b99a99',
  ),
  look(
    'dawn',
    'First light',
    'Daylight',
    [
      light('Key', 'Softbox', 68, 1.55, 1.19, 72, '#ffbc9d', 84),
      fill(31, '#b0c2ff', -45),
      light('Backdrop', 'Fresnel', -170, 1.95, 1.24, 116, '#ffc6db', 19, 'Backdrop', 91),
    ],
    'Trace the low peach light across the large cheek. Reduce the cool fill to deepen the shadow on the other side.',
    '#9392be',
  ),
  look(
    'sunrim',
    'Backlit sun',
    'Daylight',
    [
      light('Key', 'Fresnel', -144, 2.3, 1.23, 192, '#ffdd97', 19),
      fill(30, '#b8dcff', 15),
      backdrop('#fff4c3', 175),
    ],
    'Move the bright rear source round the head until only the outer curls catch it. Let the sky fill reveal the face.',
    '#d9c9a5',
  ),
  look(
    'noir',
    'Film noir',
    'Cinema',
    [
      light('Key', 'Fresnel', -68, 2.14, 1.45, 134, '#fff5e7', 5, 'Face', 32),
      rim(27, '#b4d2ff', 155),
      light('Backdrop', 'Fresnel', 154, 1.9, 1.3, 65, '#bed2df', 9, 'Backdrop', 31),
    ],
    'Narrow the spotlight to isolate the eyes and let the lower face fall away. Compare the lit cheek with the patch on the wall.',
    '#747780',
  ),
  look(
    'stage',
    'In the spotlight',
    'Cinema',
    [
      light('Key', 'Fresnel', -22, 2.57, 1.43, 158, '#ffedc7', 9, 'Face', 24),
      light('Top edge', 'Fresnel', 157, 2.35, 0.93, 86, '#e0eaff', 13, 'Face', 42),
    ],
    'A tight pool of light draws attention to the expression. Open the beam until it reaches the shoulders.',
    '#201f29',
  ),
  look(
    'tungsten',
    'Practical lamp',
    'Cinema',
    [
      light('Key', 'Bare bulb', -65, 1.3, 0.78, 45, '#ffb269', 14),
      light('Fill', 'Softbox', 65, 2.04, 1.58, 16, '#8dbaff', 112),
      rim(66, '#6494ff', 135),
    ],
    'Pull the low warm bulb away. Watch how its light drops away faster on the near cheek than the distant wall.',
    '#614337',
  ),
  look(
    'interview',
    'Interview',
    'Cinema',
    [
      key(38, 2.16, 106, 95, '#fff2df'),
      fill(21, '#d7e7ff', -62),
      rim(73, '#ffe6cd', -136),
      backdrop('#51adbb', 78),
    ],
    'Use the broad key for shape, then adjust the background spot to separate the shoulders from the set.',
    '#6c8b8d',
  ),
  look(
    'eclipse',
    'Eclipse',
    'Cinema',
    [
      light('Backdrop', 'Fresnel', -177, 1.35, 1.49, 180, '#76a1ff', 16, 'Backdrop', 47),
      rim(82, '#fae1b3', 144),
      key(-42, 1.93, 14, 54, '#bed0ff'),
    ],
    'Begin with the halo on the wall. Bring the strip around the crown until the top edge separates from the blue.',
    '#8795a7',
  ),
  look(
    'fire',
    'Firelight',
    'Cinema',
    [
      light('Key', 'Bare bulb', 36, 0.87, 0.77, 88, '#ff762c', 28),
      light('Ember', 'Tube', -48, 1.08, 0.88, 19, '#ff3121', 45),
      rim(54, '#8f91d2', -145),
    ],
    'Two low warm sources give the shadows an upward direction. Raise the bulb to see when the illusion breaks.',
    '#38212a',
  ),
  look(
    'mint',
    'Jade & honey',
    'Colour',
    [
      key(62, 1.98, 133, 63, '#5cffbc'),
      fill(9, '#ffdbc5', -32),
      rim(161, '#ff9133', -120),
      backdrop('#ffa451', 81),
    ],
    'A green key and amber edge meet on the forehead. Use Monochrome to judge the balance without the gels.',
    '#82755b',
  ),
  look(
    'rose',
    'Rose quartz',
    'Colour',
    [
      key(-33, 2.25, 125, 103, '#ff9ebf', 'Octabox'),
      light('Lower fill', 'LED panel', 9, 0.91, 1.01, 41, '#b79aff', 63),
      rim(128, '#fff0c5', 125),
      backdrop('#ff9aa9', 135),
    ],
    'Soft pink light from above meets lavender from below. Raise the lower panel to change the blend under the chin.',
    '#c7aabc',
  ),
  look(
    'neon',
    'Neon strips',
    'Colour',
    [
      light('Key', 'Tube', -84, 1.51, 0.8, 85, '#08d4ff', 111),
      light('Edge', 'Tube', 88, 1.51, 0.85, 138, '#ff1952', 115),
      light('Fill', 'LED panel', 2, 2.2, 1.35, 14, '#9d79ff', 68),
    ],
    'Two vertical tubes draw opposing lines of colour down the face. Move one forward and see where they mix.',
    '#392c51',
  ),
  look(
    'steel',
    'Steel blue',
    'Colour',
    [
      light('Key', 'Stripbox', -24, 2.2, 1.1, 81, '#c8e4ff', 112),
      rim(142, '#287bff', 129),
      light('Edge', 'Stripbox', -126, 1.68, 1.18, 109, '#3faaff', 92),
      backdrop('#4e7dff', 70),
    ],
    'Compare a narrow front strip with two saturated backlights. Widen the front source to soften the central shadow.',
    '#58637c',
  ),
]
// An empty starting point belongs at the end of the picker, outside the
// library of photographed lighting setups and their guided exercises.
export const sceneChoices = [
  ...presets,
  look('blank', 'Blank scene', 'Essentials', [], 'Add a light to start building your own setup.'),
]
// A setup opened from a link may not have a card in the current strip.
export function adjacentPreset(selected: string, step: 1 | -1, choices = sceneChoices) {
  const current = choices.findIndex((look) => look.id === selected)
  const length = choices.length
  if (current < 0) return step === 1 ? 0 : length - 1
  return clamp(current + step, 0, length - 1)
}
export function passive(type: Fixture) {
  return type === 'Reflector' || type === 'Black flag'
}
export const newLamp = (type: Fixture, num: number): Lamp => ({
  ...light('Light ' + num, type, 58, 1.92, 1.23, 48, '#fff1df'),
  id: crypto.randomUUID(),
})
export function modifier(type: Fixture, n: number, source: Lamp) {
  const flag = type === 'Black flag'
  return {
    ...newLamp(type, n),
    name: (flag ? 'Flag ' : 'Card ') + n,
    azimuth: flag ? wrap(source.azimuth + 19) : source.azimuth < 0 ? 68 : -68,
    height: flag ? Math.round((face[1] + source.height) * 50) / 100 : 1.45,
    distance: flag ? Math.max(0.45, Math.round(source.distance * 56) / 100) : 0.56,
    color: flag ? '#111111' : '#ffffff',
    power: 90,
  }
}

// The studio's default perspective. Project in metres at the target plane so
// a new light can be spaced without consulting the DOM or the render loop.
export const studioHome = {
  // Outside view, 13.8° above the face and 16.75° to the left.
  position: [-2.919, 3.948, 9.699],
  target: [0, face[1], 0],
} as const
function studioPoint(x: number, y: number, z: number) {
  const [cx, cy, cz] = studioHome.position,
    [tx, ty, tz] = studioHome.target
  const dx = cx - tx,
    dy = cy - ty,
    dz = cz - tz
  const flat = Math.hypot(dx, dz),
    range = Math.hypot(flat, dy)
  const across = ((x - tx) * dz - (z - tz) * dx) / flat
  const towards = ((z - tz) * dz + (x - tx) * dx) / flat
  const up = ((y - ty) * flat - towards * dy) / range
  const depth = ((y - ty) * dy + towards * flat) / range
  const scale = range / (range - depth)
  return { x: across * scale, y: up * scale }
}

// Distance from the diffuser to the tilt axle, measured along the light's axis.
export function mountDepth(l: Lamp) {
  const [w, h] = dimensions(l)
  if (l.type.endsWith('box')) return clamp(0.48 * h, 0.12, 0.55) + 0.112
  if (l.type === 'Fresnel') return 0.13 * clamp(w / 0.13, 0.78, 1.6)
  // The grip arm seats behind the housing and leaves room for the
  // lower edge to swing over the stand when aimed down at a face.
  if (l.type === 'Tube') return w * 0.75 + Math.max(0.085, 0.07 + h * 0.21)
  if (l.type === 'Bare bulb') return w * 0.5 + 0.055
  return passive(l.type) ? Math.max(0.142, 0.095 + h * 0.2) : Math.max(0.23, 0.202 + h * 0.165)
}

export function standPosition(l: Lamp) {
  const [x, y, z] = position(l)
  const [tx, ty, tz] = target(l)
  const scale = mountDepth(l) / Math.max(1e-8, Math.hypot(x - tx, y - ty, z - tz))
  return [x + (x - tx) * scale, 0, z + (z - tz) * scale] as const
}

function footprint(l: Lamp) {
  const [x, y, z] = position(l),
    [w, h] = dimensions(l)
  // The stand is behind the diffuser, especially on a deep softbox.
  const [tx, ty, tz] = target(l)
  const scale = mountDepth(l) / Math.hypot(x - tx, y - ty, z - tz)
  const [sx, , sz] = standPosition(l)
  return {
    x,
    z,
    sx,
    sz,
    head: studioPoint((x + sx) / 2, y + ((y - ty) * scale) / 2, (z + sz) / 2),
    foot: studioPoint(sx, 0, sz),
    radius: clamp(Math.max(w, h) * 0.45, 0.21, 0.6),
  }
}

// Choose an initial position once, when inserting a fixture. Never rearrange
// hand-placed lights or presets, or snap an actively dragged light.
export function placeLamp(
  request: Lamp,
  lights: Lamp[],
  sceneTurn = 0,
  cameraAngle = 0,
  settings = cameraDefaults,
): Lamp {
  const occupied = worldLights(lights, sceneTurn).map(footprint)
  const [world] = worldLights([request], sceneTurn)
  const subject = studioPoint(...face)
  const [width, height] = dimensions(request)
  const tripod = cameraPosition(cameraAngle, settings)
  const camera = studioPoint(...tripod)
  const flag = request.type === 'Black flag',
    card = request.type === 'Reflector'
  const limit = flag ? 12 : card ? 36 : request.aim === 'Backdrop' ? 45 : 180
  const gap = (distance: number, clearance: number) => Math.max(0, 1 - distance / clearance) ** 2
  let best = request,
    bestScore = Infinity
  for (const offset of [0, 0.16, -0.16, 0.32, -0.32, 0.48]) {
    const distance = offset ? Math.round((request.distance + offset) * 100) / 100 : request.distance
    if (distance < 0.45 || distance > 1.84 || ((card || flag) && Math.abs(offset) > 0.16)) continue
    for (let angle = -limit; angle <= limit; angle += 3) {
      const l = { ...request, azimuth: wrap(request.azimuth + angle), distance }
      const { x, z, sx, sz, head, foot, radius } = footprint(
        sceneTurn ? { ...world, distance, azimuth: wrap(world.azimuth + angle) } : l,
      )
      // Prefer the requested angle and throw. Cards and flags must stay
      // close to the particular source they were placed to modify.
      let score = (angle / limit) ** 2 + offset * offset * 3
      score += 40 * gap(Math.hypot(sx - tripod[0], sz - tripod[2]), 0.74)
      if (!card && !flag) {
        // The diffuser sits in front of its mount. Keep its nearest edge
        // outside David's face including a small margin around the curls.
        const front = studioPoint(x, l.height, z)
        const edgeX = Math.max(0, Math.abs(front.x - subject.x) - width * 0.58)
        const edgeY = Math.max(0, Math.abs(front.y - subject.y) - height * 0.58)
        score += 45 * gap(Math.hypot(edgeX, edgeY), 0.39)
        score += 40 * gap(Math.hypot(head.x - subject.x, head.y - subject.y), radius + 0.4)
        score += 25 * gap(Math.hypot(head.x - camera.x, head.y - camera.y), radius + 0.32)
        if (head.y > subject.y - 0.18 && foot.y < subject.y + 0.16)
          score += 25 * gap(Math.abs(foot.x - subject.x), 0.27)
        score += 12 * Math.max(0, Math.abs(head.x) + radius - 2.12, head.y + radius - 1.95) ** 2
      }
      for (const other of occupied) {
        score += 40 * gap(Math.hypot(sx - other.sx, sz - other.sz), 0.69)
        score += 25 * gap(Math.hypot(x - other.x, z - other.z), radius + other.radius + 0.08)
        if (card || flag) continue
        score +=
          20 *
          gap(
            Math.hypot(head.x - other.head.x, head.y - other.head.y),
            Math.max(0.72, radius + other.radius + 0.18),
          )
        // A low viewing angle foreshortens the floor. Leave room to grab
        // each stand even when two of them line up in depth.
        score += 18 * gap(Math.hypot(foot.x - other.foot.x, foot.y - other.foot.y), 0.56)
        score += 6 * gap(Math.abs(foot.x - other.foot.x), 0.28)
      }
      if (score < bestScore) {
        best = l
        bestScore = score
      }
    }
  }
  return best
}

export function activeLights(lights: Lamp[], solo: string | null, step: number | null) {
  return lights.map((l, i) => ({
    ...l,
    on: step !== null ? i <= step : solo ? l.id === solo || (passive(l.type) && l.on) : l.on,
  }))
}
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
export function kelvin(k: number) {
  const t = k / 100
  const r = t <= 66 ? 255 : 329.699 * Math.pow(t - 60, -0.1332)
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.122 * Math.pow(t - 60, -0.0755)
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.518 * Math.log(t - 10) - 305.045
  return '#' + [r, g, b].map((n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0')).join('')
}

// Neutral studio surfaces return a small, gel-tinted fraction of the lamp
// energy. This is the far-field environment outside the modelled cyclorama.
// Both the Cycles benchmark and the WebGL shader consume this linear RGB.
export function studioAmbient(lights: Lamp[]) {
  const room = [0, 0, 0]
  for (const l of lights) {
    if (!l.on || passive(l.type)) continue
    const amount =
      ((0.00039 * l.power) / (1 + (l.distance / (l.stage?.scale ?? 1)) ** 2)) *
      (l.type === 'Fresnel' ? 0.42 : 1)
    for (let i = 0; i < 3; i++) {
      const value = parseInt(l.color.slice(1 + 2 * i, 3 + 2 * i), 16) / 255
      room[i] += amount * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    }
  }
  return room.map((n) => Math.min(0.11, n)) as [number, number, number]
}

// Convert a display swatch to equal-luminance grey. The actual illumination
// still uses the original gel and colour temperature in both viewing modes.
export function neutralColour(hex: string, amount = 1) {
  if (!amount) return hex
  const values = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const y = values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722
  return (
    '#' +
    values
      .map((v) => {
        const value = v * (1 - amount) + amount * y
        const channel = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
        return Math.round(channel * 255)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
export function neutralLights(lights: Lamp[], amount = 1) {
  return lights.map((l) => ({ ...l, color: neutralColour(l.color, amount), temperature: undefined }))
}
export function neutralRig<T extends Rig>(rig: T): T {
  return { ...rig, monochrome: true }
}
export const categories = ['All presets', ...new Set(presets.map((p) => p.category))]
