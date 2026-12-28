import type { Lamp } from './lighting.ts'
import { normalizeName } from './lightRoles.ts'
import { minimumHeight } from './scene/clearance.ts'

// Renaming is independent from aim. Learn can offer to redirect the light.
export function nameLight(lamp: Lamp, label: string, lights: Lamp[]): Partial<Lamp> {
  let name = label
  const other = new Set(lights.filter((l) => l.id !== lamp.id).map((l) => normalizeName(l.name)))
  for (let n = 2; other.has(normalizeName(name)); n++) {
    const suffix = ' ' + n
    name =
      label
        .replace(/ #?\d+$/, '')
        .slice(0, 60 - suffix.length)
        .trimEnd() + suffix
  }
  return { name }
}

// Reset a single source using its own initial configuration, including
// properties that may be absent from a preset (Kelvin, roll and point).
export function resetLight(lamp: Lamp, initial: Lamp): Lamp {
  const restored = {
    ...initial,
    name: lamp.name,
    id: lamp.id,
    roll: initial.roll,
    pick: initial.pick,
    temperature: initial.temperature,
    locked: lamp.locked,
  }
  if (!lamp.locked) return restored
  const { azimuth, distance, height, aim, roll, pick } = lamp
  const fixed = { ...restored, azimuth, distance, height, aim, roll, pick }
  // A larger fixture might otherwise force the locked stand higher.
  return minimumHeight(fixed) <= height ? fixed : { ...fixed, type: lamp.type, size: lamp.size }
}
