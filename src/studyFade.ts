import { clamp, passive, type Lamp } from './lighting.ts'

function ease(t: number) {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

// Keep the editor's switches and power values exact. Only the two renderers
// see these temporary levels. A card may precede its source in a saved rig.
export function studyFade(previous: Lamp[], target: Lamp[], entering = false) {
  const start = new Map(previous.map((lamp) => [lamp.id, lamp.on ? lamp.power : 0]))
  const power = target.map((lamp) => (lamp.on ? lamp.power : 0))
  const from = target.map((lamp) => start.get(lamp.id) ?? 0)
  const changes = target.some(
    (lamp, i) => !passive(lamp.type) && (from[i] !== power[i] || (entering && power[i])),
  )
  if (!changes) return

  // Dim the existing setup first so even a single-source lesson shows
  // what the first light brings to the portrait. Never flash a black frame.
  const dim = entering ? 165 : 0
  const duration = dim + (entering ? 395 : 325)
  return (elapsed: number) => {
    if (elapsed >= duration) return target
    const fade = ease((elapsed - dim) / (duration - dim))
    return target.map((lamp, i) => {
      if (passive(lamp.type)) return lamp
      const initial = entering ? Math.min(from[i], power[i] * 0.012) : from[i]
      const level =
        elapsed < dim
          ? from[i] + (initial - from[i]) * ease(elapsed / dim)
          : initial + (power[i] - initial) * fade
      if (level === power[i]) return lamp
      return level > 0 ? { ...lamp, power: level, on: true } : { ...lamp, on: false }
    })
  }
}
