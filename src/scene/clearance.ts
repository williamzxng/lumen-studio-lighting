import { clamp, dimensions, mountDepth, position, target, type Lamp } from '../lighting.ts'

// The minimum is a property of the rig, independent of the requested
// height. Keep the editor, drag controls and both views on the same stop.
export function minimumHeight(l: Lamp) {
  const d = l.size / 100
  const soft = l.type === 'Softbox' || l.type === 'Stripbox' || l.type === 'Octabox'
  const spot = l.type === 'Fresnel'
  const bulb = l.type === 'Bare bulb'
  // Outer radius including softbox piping, card binding or tube endcaps.
  // The short LED panel and the capped Fresnel already fit under 58 cm.
  const radiusCm =
    spot || l.type === 'LED panel' ? 0 : (l.size * (bulb ? 50 : l.type === 'Tube' ? 55 : 53)) / 100
  // A rolled rectangular modifier can lower a corner below its former base.
  // Keep the existing safety margin for piping and the unrotated mount.
  let extent = radiusCm
  if (l.roll && ['Softbox', 'Stripbox', 'LED panel', 'Reflector', 'Black flag'].includes(l.type)) {
    const [w, h] = dimensions(l)
    const angle = (l.roll * Math.PI) / 180
    const margin = l.type === 'LED panel' ? 56 : 53
    extent = Math.max(extent, margin * (w * Math.abs(Math.sin(angle)) + h * Math.abs(Math.cos(angle))))
  }
  // The octabox diameter is measured across flats. Between flats the
  // lowest vertex follows the circumradius of the rolled octagon.
  if (l.type === 'Octabox' && l.roll) {
    const offset = (((Math.abs(l.roll) % 45) - 22.5) * Math.PI) / 180
    extent = Math.max(extent, (l.size * 0.53 * Math.cos(offset)) / Math.cos(Math.PI / 8))
  }
  let low = Math.max(58, Math.ceil(extent + 1))
  if (!soft && !spot && !bulb) return low / 100

  // Matching the axle offsets in equipment.ts, reserve the collapsed
  // stand and the yoke below the axle. A low source tilts its rear down.
  const scale = spot ? clamp(d / 0.13, 0.78, 1.6) : 1
  const mount = mountDepth(l)
  const base = 0.17 + (bulb ? 0.092 : 0.22 * scale)
  if (low / 100 >= base + mount) return low / 100
  const [x, , z] = position(l)
  const [tx, ty, tz] = target(l)
  const distance = Math.hypot(tx - x, tz - z)
  // Solve in centimetres. Raising the lamp while it aims upward always
  // raises its rear axle too, so this takes at most seven steps.
  let high = Math.ceil((base + mount) * 100)
  while (low < high) {
    const mid = (low + high) >> 1
    const rise = ty - mid / 100
    if (mid / 100 >= base + (mount * rise) / Math.hypot(distance, rise)) high = mid
    else low = mid + 1
  }
  return low / 100
}

export function aboveFloor(l: Lamp): Lamp {
  const min = minimumHeight(l)
  return l.height < min ? { ...l, height: min } : l
}
