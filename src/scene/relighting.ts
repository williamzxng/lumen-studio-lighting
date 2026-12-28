import { cameraDefaults, type Lamp, type Rig } from '../lighting.ts'

// Irradiance is linear in source colour and power. Only source geometry,
// occluders and the bounce environment invalidate a visibility tile.
export function lightKeys(rig: Rig, enabled: Lamp[], panels: Lamp[], local = false) {
  const geometry = (l: Lamp) => [
    l.type,
    l.aim,
    l.aimTurn,
    l.aimPoint,
    l.roll,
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
    rig.stage,
    rig.camera?.height ?? cameraDefaults.height,
    rig.camera?.distance ?? cameraDefaults.distance,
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
export function transportSize(width: number, height: number, fixtures = 1, floor = false) {
  const pixels = width * height
  const capacity = Math.min(0.5, 1365 / width, 2048 / height, Math.sqrt(384000 / pixels))
  const scale = Math.min(capacity, Math.sqrt(600000 / (Math.max(1, fixtures) * pixels)))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  if (!floor || w < 2) return [w, h] as const
  // A thin footprint on the floor can project to just one or two rows.
  // Trade columns for rows within the existing allocation and ray budget.
  const rows = Math.min(Math.max(1, Math.round(height * capacity)), Math.round((h * 4) / 3))
  return [Math.max(1, Math.floor((w * h) / rows)), rows] as const
}

// Two rays per texel on the top of the podium. Keep a fixed total budget
// for larger rigs. Soloing a light does not change its sampling pattern.
export function podiumShadowSize(fixtures: number) {
  return Math.min(256, Math.floor(320 / Math.sqrt(Math.max(1, fixtures))))
}
