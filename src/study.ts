import { lessonOrder, lightRole, normalizeName, type LightRole } from './lightRoles.ts'
import { activeLights, passive, presets, type Lamp, type Preset, type Rig } from './lighting.ts'
import { aboveFloor, minimumHeight } from './scene/clearance.ts'

type Exercise = {
  title: string
  instruction: string
  control: 'power' | 'size' | 'height' | 'azimuth' | 'distance' | 'beam'
}
export type Study = {
  lights: Lamp[]
  index: number
  mode: 'build' | 'solo' | 'without'
}

function roleOf(lamp: Lamp) {
  return lightRole(lamp.name) ?? (lamp.aim === 'Backdrop' ? 'Backdrop' : undefined)
}

const authored = new Map(presets.map((preset) => [preset.id, preset.lights]))
function sameLamp(a: Lamp, b: Lamp) {
  return a.id === b.id && normalizeName(a.name) === normalizeName(b.name)
}

const lessons: Record<string, Exercise> = {
  three: {
    title: 'Shape the face',
    control: 'azimuth',
    instruction: 'Move the key to 0°. Watch the nose shadow shrink.',
  },
  rembrandt: {
    title: 'Find the triangle',
    control: 'azimuth',
    instruction: 'Turn the key until a triangle lights the far cheek.',
  },
  split: {
    title: 'Divide the face',
    control: 'azimuth',
    instruction: 'Move the key sideways until the far eye goes dark.',
  },
  butterfly: {
    title: 'Watch the nose shadow',
    control: 'height',
    instruction: 'Lift the key to cast a shadow under the nose.',
  },
  aqua: {
    title: 'Shape the near cheek',
    control: 'azimuth',
    instruction: 'Turn the key until the far cheek goes dark.',
  },
  ember: {
    title: 'Paint the background',
    control: 'beam',
    instruction: 'Widen the beam to reveal David’s outline.',
  },
  soft: {
    title: 'Soften the shadow',
    control: 'size',
    instruction: 'Widen the light to soften the nose shadow.',
  },
  low: {
    title: 'Let the shadow deepen',
    control: 'azimuth',
    instruction: 'Turn the key until the far eye is barely lit.',
  },
  violet: {
    title: 'Leave room for the rim',
    control: 'size',
    instruction: 'Widen the key. Watch light wrap around the nose.',
  },
  edge: {
    title: 'Trace one edge',
    control: 'azimuth',
    instruction: 'Swing the strip back until only the curls glow.',
  },
  loop: {
    title: 'Keep a gap in the shadow',
    control: 'azimuth',
    instruction: 'Turn the key to split the nose and cheek shadows.',
  },
  clamshell: {
    title: 'Start above the eyes',
    control: 'height',
    instruction: 'Lift the light until the brow shades both eyes.',
  },
  midnight: {
    title: 'Make the light feel high',
    control: 'height',
    instruction: 'Lift the key. Keep the curls lit as the eyes darken.',
  },
  hard: {
    title: 'Sharpen the nose shadow',
    control: 'size',
    instruction: 'Shrink the light to sharpen the nose shadow.',
  },
  high: {
    title: 'Start broad and bright',
    control: 'size',
    instruction: 'Widen the light to soften the cheek shadow.',
  },
  sunset: {
    title: 'Recreate a low sun',
    control: 'height',
    instruction: 'Lower the key until light skims the cheekbone.',
  },
  flat: {
    title: 'Start with one side',
    control: 'power',
    instruction: 'Set power to 64%. Look for a faint nose shadow.',
  },
  badger: {
    title: 'Sculpt the cheeks',
    control: 'azimuth',
    instruction: 'Turn towards 0°. Watch light spread on the cheek.',
  },
  short: {
    title: 'Light the narrow cheek',
    control: 'azimuth',
    instruction: 'Turn the key until the wider cheek goes dark.',
  },
  broad: {
    title: 'Light the near cheek',
    control: 'azimuth',
    instruction: 'Turn past 0°. Watch the near cheek darken.',
  },
  cover: {
    title: 'Define the contours',
    control: 'size',
    instruction: 'Try 30 cm. Compare the nose and jaw shadows.',
  },
  overhead: {
    title: 'Read the eye sockets',
    control: 'height',
    instruction: 'Lower the softbox until both eyes catch light.',
  },
  below: {
    title: 'Reverse the shadows',
    control: 'height',
    instruction: 'Lift the panel until the nose shadow points down.',
  },
  silhouette: {
    title: 'Draw the outline',
    control: 'beam',
    instruction: 'Narrow the beam until the outer curls disappear.',
  },
  window: {
    title: 'Control the window size',
    control: 'size',
    instruction: 'Widen the softbox to soften the nose shadow.',
  },
  cloud: {
    title: 'Wrap the light',
    control: 'size',
    instruction: 'Shrink the light until the eyes darken.',
  },
  noon: {
    title: 'Trace a hard shadow',
    control: 'size',
    instruction: 'Widen the light to soften the brow shadow.',
  },
  horizon: {
    title: 'Follow the setting sun',
    control: 'height',
    instruction: 'Lower the key. Follow the light down the cheek.',
  },
  dawn: {
    title: 'Light the cheekbone',
    control: 'height',
    instruction: 'Lift the side light until the far eye darkens.',
  },
  sunrim: {
    title: 'Find the sunlit edge',
    control: 'azimuth',
    instruction: 'Turn the light until only the curls catch it.',
  },
  noir: {
    title: 'Shape a pool of light',
    control: 'beam',
    instruction: 'Widen the beam until light reaches the lips.',
  },
  stage: {
    title: 'Isolate the expression',
    control: 'beam',
    instruction: 'Widen the beam until it lights the shoulders.',
  },
  tungsten: {
    title: 'Explore light falloff',
    control: 'distance',
    instruction: 'Move closer. Does the cheek outshine the wall?',
  },
  interview: {
    title: 'Shape a broad key',
    control: 'azimuth',
    instruction: 'Turn the box to shade one cheek. Keep both eyes lit.',
  },
  eclipse: {
    title: 'Start with the halo',
    control: 'beam',
    instruction: 'Widen the beam to frame the curls in a halo.',
  },
  fire: {
    title: 'Light from below',
    control: 'height',
    instruction: 'Lift the bulb until the nose shadow flips.',
  },
  mint: {
    title: 'Set the key level',
    control: 'power',
    instruction: 'Dim the key until you see detail in the curls.',
  },
  rose: {
    title: 'Soften the upper light',
    control: 'size',
    instruction: 'Widen the light to soften the chin shadow.',
  },
  neon: {
    title: 'Place the first strip',
    control: 'azimuth',
    instruction: 'Turn towards 0° until light reaches the nose.',
  },
  steel: {
    title: 'Shape the front strip',
    control: 'size',
    instruction: 'Widen the strip to soften the cheek shadow.',
  },
}
const roles: Partial<Record<LightRole, Exercise>> = {
  Key: lessons.three,
  'Left edge': lessons.badger,
  'Top edge': lessons.sunrim,
  Fill: {
    title: 'Control the contrast',
    control: 'power',
    instruction: 'Raise the fill. Watch the darker eye brighten.',
  },
  Rim: {
    title: 'Outline the hair',
    control: 'azimuth',
    instruction: 'Swing the rim back until only the curls glow.',
  },
  Edge: {
    title: 'Balance both edges',
    control: 'power',
    instruction: 'Adjust power until both edges glow equally.',
  },
  'Lower fill': {
    title: 'Lift the chin shadow',
    control: 'power',
    instruction: 'Brighten the panel to soften the chin shadow.',
  },
}
export const controls = {
  power: { label: 'Power', min: 0, max: 200, unit: '%' },
  azimuth: { label: 'Angle', min: -180, max: 180, unit: '°' },
  height: { label: 'Height', min: 0.58, max: 2.85, step: 0.01, unit: ' m' },
  size: { label: 'Size', min: 4, max: 145, unit: ' cm' },
  beam: { label: 'Beam', min: 10, max: 105, unit: '°' },
  distance: { label: 'Distance', min: 0.45, max: 1.84, step: 0.01, unit: ' m' },
}
export function exercise(base: Preset, lamp: Lamp): Exercise {
  if (lamp.type === 'Black flag')
    return {
      title: 'Cut a beam',
      control: 'azimuth',
      instruction: 'Turn the flag to cast a shadow across the face.',
    }
  if (lamp.type === 'Reflector')
    return {
      title: 'Return light to the face',
      control: 'distance',
      instruction: 'Move the card closer to brighten the eye socket.',
    }
  const original = authored.get(base.id)
  const first = original?.[0]
  if (first && sameLamp(first, lamp) && lamp.type === first.type && lamp.aim === first.aim)
    return lessons[base.id]

  // A renamed light must not inherit a special prompt from its old slot.
  const preset = original?.some((l) => sameLamp(l, lamp)) ? base.id : undefined
  const role = roleOf(lamp)
  if (role === 'Backdrop' && lamp.type === 'Fresnel') {
    return {
      title: 'Light the sweep',
      control: 'beam',
      instruction: 'Widen the beam until the curls stand out.',
    }
  }
  if (role === 'Backdrop')
    return {
      title: 'Light the sweep',
      control: 'power',
      instruction: 'Brighten the wall until the curls blend in.',
    }
  if (preset === 'flat' && role === 'Fill')
    return {
      title: 'Balance both sides',
      control: 'power',
      instruction: 'Halve the fill. Watch the nose shadow return.',
    }
  if (role === 'Right edge')
    return {
      title: 'Frame the face',
      control: 'azimuth',
      instruction: 'Turn the light until both edges look equally wide.',
    }
  if (preset === 'neon' && role === 'Edge' && lamp.type === 'Tube')
    return {
      title: 'Mix the two strips',
      control: 'azimuth',
      instruction: 'Turn the tube until the colours meet on the face.',
    }
  if (role === 'Top edge' && lamp.type === 'Fresnel')
    return {
      title: 'Pick out the curls',
      control: 'beam',
      instruction: 'Narrow the beam to light just a few curls.',
    }
  if (role === 'Ember')
    return {
      title: 'Add a second flame',
      control: 'power',
      instruction: 'Dim the light to shade one side of the chin.',
    }
  if (preset === 'aqua' && role === 'Rim')
    return {
      title: 'Separate the jaw',
      control: 'power',
      instruction: 'Raise power until the jawline glows.',
    }
  if (preset === 'violet' && role === 'Rim')
    return {
      title: 'Overlap the lights',
      control: 'azimuth',
      instruction: 'Turn the rim until colours mix on the cheek.',
    }
  return (
    (role && roles[role]) ?? {
      title: 'See what this light adds',
      control: 'power',
      instruction: 'Raise the power. Which shadows fade first?',
    }
  )
}

// The exercise is a scratch copy. Never write its temporary switches or
// isolated view back to the user's real setup, even when keeping the edits.
export function beginStudy(rig: Rig, base?: Preset): Study {
  const lights = [...rig.lights]
  const first = lights.findIndex((l) => !passive(l.type))
  if (first > 0) lights.unshift(...lights.splice(first, 1))
  const id = base?.id ?? ('id' in rig && typeof rig.id === 'string' ? rig.id : undefined)
  const original = id ? authored.get(id) : undefined
  const sources = lights.filter((l) => !passive(l.type))
  // Authored lessons can intentionally start at the backdrop (e.g. Ember).
  // For a custom setup, sort only emitters. A modifier keeps its place in
  // the lesson and equal roles retain their original relative order.
  if (original?.length !== sources.length || !original.every((l, i) => sameLamp(l, sources[i]))) {
    const rank = (l: Lamp) => {
      const role = roleOf(l)
      return role ? lessonOrder[role] : Number.MAX_SAFE_INTEGER
    }
    sources.sort((a, b) => rank(a) - rank(b))
    let next = 0
    for (let i = 0; i < lights.length; i++) {
      if (!passive(lights[i].type)) lights[i] = sources[next++]
    }
  }
  return { lights, index: 0, mode: 'build' }
}
export function changeStudy(s: Study, patch: Partial<Lamp>): Study {
  const active = s.lights[s.index]
  if (
    active.locked &&
    (['azimuth', 'height', 'distance', 'roll', 'pick', 'aim'].some((key) => key in patch) ||
      minimumHeight({ ...active, ...patch }) > active.height)
  )
    return s
  const lights = s.lights.map((l, i) => (i === s.index ? aboveFloor({ ...l, ...patch }) : l))
  return { ...s, lights, mode: s.mode === 'without' ? 'build' : s.mode }
}
export function studyLights(s: Study) {
  if (s.mode === 'build') return activeLights(s.lights, null, s.index)
  return s.lights.map((l, i) => ({
    ...l,
    on: s.mode === 'solo' ? i === s.index : i !== s.index,
  }))
}
export function keepStudy(rig: Rig, s: Study): Lamp[] {
  return rig.lights.map((l) => ({ ...s.lights.find((t) => t.id === l.id)!, on: l.on }))
}
