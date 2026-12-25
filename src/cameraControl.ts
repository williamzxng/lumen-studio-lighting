import { clamp, wrap } from './lighting.ts'

// Keep the right stop reachable. Moving on from either edge continues
// through the opposite side, even over multiple laps in one gesture.
export function dialAngle(degrees: number) {
  const rounded = Math.round(degrees)
  const angle = wrap(rounded)
  return angle === -180 && rounded > 0 ? 180 : angle
}

export function cameraScrub(value: number, x: number, width: number, thumb: number) {
  const travel = Math.max(1, width - thumb)
  const thumbX = thumb / 2 + ((value + 180) / 360) * travel
  // Drag from the exact grab point. A click elsewhere seeks first.
  const start =
    Math.abs(thumbX - x) <= thumb / 2 + 2
      ? value
      : clamp(((x - thumb / 2) / travel) * 360 - 180, -180, 180)
  let distance = 0
  return (dx: number) => {
    distance += dx
    return dialAngle(start + (distance / travel) * 360)
  }
}

export function cameraKey(value: number, key: string, shift = false) {
  const step = shift ? 10 : 1
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return dialAngle(value + step)
    case 'ArrowLeft':
    case 'ArrowDown':
      return dialAngle(value - step)
    case 'PageUp':
      return dialAngle(value + 15)
    case 'PageDown':
      return dialAngle(value - 15)
    case 'Home':
      return -180
    case 'End':
      return 180
  }
}
