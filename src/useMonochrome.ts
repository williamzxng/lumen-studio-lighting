import { useLayoutEffect, useRef, useState } from 'react'

// Both renderers and the preset previews follow the same clock. A second
// click during the fade reverses from the current mix.
export function useMonochrome(enabled: boolean) {
  const [amount, setAmount] = useState(Number(enabled))
  const current = useRef(amount)
  useLayoutEffect(() => {
    const from = current.current
    const to = Number(enabled)
    if (from === to) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = to
      setAmount(to)
      return
    }
    const start = performance.now()
    const duration = 220 * Math.sqrt(Math.abs(to - from))
    let frame: number
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, now - start) / duration)
      const eased = t * (1 + t * (1 - t))
      current.current = t === 1 ? to : from + (to - from) * eased
      setAmount(current.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [enabled])
  return amount
}
