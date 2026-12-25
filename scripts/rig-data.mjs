import {
  plinthRadius,
  neutralRig,
  portraitCamera,
  portraitAim,
  studioAmbient,
  presets,
  position,
  target,
  dimensions,
} from '../src/lighting.ts'
console.log(
  JSON.stringify(
    (process.argv[2] === 'neutral' ? presets.map(neutralRig) : presets).map((p) => ({
      ...p,
      plinthRadius,
      axis: portraitCamera[0],
      focus: portraitAim(p),
      ambient: studioAmbient(p.lights),
      lights: p.lights.map((l) => ({ ...l, at: position(l), to: target(l), size: dimensions(l) })),
    })),
  ),
)
