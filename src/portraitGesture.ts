import { cameraLimits, clamp, wrap, type Rig } from './lighting.ts'

type Pointer = { pointerId: number; pointerType: string; clientX: number; clientY: number }
type Framing = Pick<Rig, 'turn' | 'zoom'>

// Store coordinates, never the event. Switching from one finger to two and
// back changes the meaning of the next delta without applying prior travel.
export function createPortraitGesture() {
  const points: Pointer[] = []
  let turn = 0,
    zoom = 100,
    zoomPerPixel = 0,
    tap = false
  function span() {
    const [a, b] = points
    // A minimum span avoids singular zoom ratios when fingers meet.
    return Math.max(16, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
  }
  return {
    get active() {
      return points.length > 0
    },
    get canDoubleClick() {
      return tap && !points.length
    },
    start({ pointerId, pointerType, clientX, clientY }: Pointer, frame: Framing) {
      if (points.length === 0) {
        turn = frame.turn
        zoom = frame.zoom
        tap = true
      } else {
        if (
          points.length > 1 ||
          points[0].pointerId === pointerId ||
          points[0].pointerType !== 'touch' ||
          pointerType !== 'touch'
        )
          return false
        tap = false
      }
      points.push({ pointerId, pointerType, clientX, clientY })
      // Keep the pinch anchored to its initial span. The two move events
      // can arrive in either order, including at the zoom limits.
      if (points.length === 2) zoomPerPixel = zoom / span()
      return true
    },
    move({ pointerId, clientX, clientY }: Pointer): Partial<Framing> | undefined {
      const p = points.find((point) => point.pointerId === pointerId)
      if (!p) return
      const dx = clientX - p.clientX
      p.clientX = clientX
      p.clientY = clientY
      if (points.length === 2) {
        const next = clamp(zoomPerPixel * span(), cameraLimits.zoom.min, cameraLimits.zoom.max)
        if (Math.abs(next - zoom) < 1e-7) return
        zoom = next
        return { zoom }
      }
      if (!dx) return
      tap = false
      turn = wrap(turn + dx * 0.43)
      return { turn }
    },
    // Capture loss can arrive after up or cancel. End the undo group once,
    // and only after the final tracked pointer leaves.
    end(pointerId?: number) {
      if (!points.length) return false
      if (pointerId === undefined) {
        points.length = 0
        tap = false
      } else {
        const index = points.findIndex((p) => p.pointerId === pointerId)
        if (index < 0) return false
        points.splice(index, 1)
      }
      return !points.length
    },
  }
}
