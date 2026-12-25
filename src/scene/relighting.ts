import type { Lamp, Rig } from '../lighting.ts'

// Irradiance is linear in source colour and power. Only source geometry,
// occluders and the bounce environment invalidate a visibility tile.
export function lightKeys(rig: Rig, enabled: Lamp[], panels: Lamp[], local = false) {
  const geometry = (l: Lamp) => [
    l.type,
    l.aim,
    l.aimTurn,
    l.azimuth,
    l.height,
    l.distance,
    l.size,
    l.beam,
  ]
  // A sculpture-space tile survives lens and background changes. The
  // screen-space fallback includes both during its ray pass.
  const staticPart = [
    rig.turn,
    ...(local ? [] : [rig.zoom, rig.sweep, rig.sceneTurn]),
    panels.map(geometry),
  ]
  return [
    ...enabled,
    ...panels.filter((l) => l.type === 'Reflector' && l.power > 0 && enabled.length),
  ].map((l) => JSON.stringify([...staticPart, geometry(l)]))
}
// Bound the cost of turning the entire rig. Count installed fixtures, so
// solo, power and enable switches never change the other lamps' sampling.
export function transportSize(width: number, height: number, fixtures = 1) {
  const budget = Math.min(384000, 600000 / Math.max(1, fixtures))
  const scale = Math.min(0.5, 1365 / width, 2048 / height, Math.sqrt(budget / (width * height)))
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))] as const
}
