import { useRef, useState } from 'react'
import { applyLighting, presets, shotAngle, wrap, type Lamp, type Preset, type Rig } from './lighting.ts'
import { aboveFloor } from './scene/clearance.ts'

// The studio keeps its own tripod bearing so a slider scrub can follow
// the camera, while dragging the actual tripod leaves the set in place.
export type Session = { base: Preset; rig: Rig; selected: string; tripodAngle: number }

export function studioAngle({ rig, tripodAngle }: Session) {
  return wrap(shotAngle(rig) + tripodAngle)
}

export function moveTripod(session: Session, tripodAngle: number): Session {
  const cameraAngle = wrap((session.rig.cameraAngle ?? 0) + tripodAngle - session.tripodAngle)
  return { ...session, tripodAngle, rig: { ...session.rig, cameraAngle } }
}

// Apply clearance to the complete pose in the same undo step as the edit.
// Exposure, camera and backdrop edits keep their cached light array.
export function editRig(previous: Rig, changes: Partial<Rig>): Rig {
  const rig = { ...previous, ...changes }
  if (changes.lights) rig.lights = changes.lights.map(aboveFloor)
  return rig
}

function open(p: Preset, previous?: Session): Session {
  // Older local presets may contain large modifiers below the floor.
  const lights = p.lights.map(aboveFloor)
  const base = lights.some((l, i) => l !== p.lights[i]) ? { ...p, lights } : p
  return {
    base,
    rig: applyLighting(base, previous?.rig ?? p),
    selected: base.lights[0]?.id ?? '',
    tripodAngle: previous?.tripodAngle ?? 0,
  }
}

// Pointer groups have an explicit finish event. Keyboard repeats, wheel
// input and sliders keep the existing inactivity window.
type EditGroup = string | symbol
export function sameEdit(group: EditGroup, previous: EditGroup, elapsed: number) {
  return group !== '' && group === previous && (typeof group === 'symbol' || elapsed <= 650)
}

export function useEditor() {
  const [edit, set] = useState(() => open(presets[0]))
  const live = useRef(edit)
  const past = useRef<Session[]>([]),
    future = useRef<Session[]>([])
  const last = useRef<{ id: EditGroup; time: number }>({ id: '', time: 0 })
  const show = (next: Session) => {
    live.current = next
    set(next)
  }
  function commit(next: Session, group: EditGroup = '') {
    const t = Date.now()
    if (!sameEdit(group, last.current.id, t - last.current.time)) {
      past.current = [...past.current.slice(-48), live.current]
    }
    last.current = { id: group, time: t }
    future.current = []
    show(next)
  }
  function history(undo: boolean) {
    const [from, to] = undo ? [past, future] : [future, past]
    const prev = from.current.pop()
    if (!prev) return
    last.current.id = ''
    to.current.push(live.current)
    show(prev)
  }
  const setRig = (values: Partial<Rig>, group: EditGroup = '', selected = live.current.selected) => {
    const old = live.current
    commit({ ...old, selected, rig: editRig(old.rig, values) }, group)
  }
  const setLight = (id: string, changes: Partial<Lamp>, group: EditGroup = '') => {
    const lights = live.current.rig.lights.map((l) => (l.id === id ? { ...l, ...changes } : l))
    const key = group && typeof group === 'string' ? id + group : group
    setRig({ lights }, key, id)
  }
  const select = (id: string) => show({ ...live.current, selected: id })
  const apply = (p: Preset) => commit(open(p, live.current))
  return {
    edit,
    moveTripod: (angle: number, group: EditGroup) => commit(moveTripod(live.current, angle), group),
    resetFrame: (frame: Partial<Pick<Rig, 'cameraAngle' | 'sceneTurn' | 'turn' | 'zoom'>>) =>
      commit({ ...live.current, tripodAngle: 0, rig: editRig(live.current.rig, frame) }),
    setRig,
    setLight,
    select,
    apply,
    reset: () => commit(open(live.current.base)),
    history,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
    finish: (group: symbol) => {
      if (last.current.id === group) last.current.id = ''
    },
  }
}
