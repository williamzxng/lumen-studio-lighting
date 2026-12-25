import { useLayoutEffect, useRef, useState } from 'react'
import type { Lamp, Preset } from './lighting'
import type { Study } from './study'
import { studyFade } from './studyFade'

export function useStudyFade(target: Lamp[], study: Study | null, base: Preset) {
  const step = study && study.index + '/' + study.mode
  const previous = useRef({ base, step, lights: target })
  const [frame, setFrame] = useState<Lamp[] | null>(null)
  useLayoutEffect(() => {
    const before = previous.current
    const next = { base, step, lights: target }
    previous.current = next
    // Slider edits and changes of preset go straight to their new values.
    // Rapid step changes resume from the power that was actually on screen.
    const ramp =
      before.base === base &&
      before.step !== step &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      studyFade(before.lights, target, !before.step)
    if (!ramp) {
      setFrame(null)
      return
    }
    const start = performance.now()
    let id: number
    const tick = (now: number) => {
      next.lights = ramp(now - start)
      const done = next.lights === target
      setFrame(done ? null : next.lights)
      if (!done) id = requestAnimationFrame(tick)
    }
    tick(start)
    return () => cancelAnimationFrame(id)
  }, [base, step, target])
  return frame ?? target
}
