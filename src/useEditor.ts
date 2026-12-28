import { useRef, useState } from 'react'
import {
  fittedModel,
  type ModelPose,
  applyLighting,
  presets,
  shotAngle,
  wrap,
  type Lamp,
  type Preset,
  type Rig,
} from './lighting.ts'
import { aboveFloor } from './scene/clearance.ts'
import { withoutModelTargets } from './scene/modelTransform.ts'

// The studio keeps its own tripod bearing so a slider scrub can follow
// the camera, while dragging the actual tripod leaves the set in place.
export type Session = {
  base: Preset
  rig: Rig
  selected: string
  tripodAngle: number
  modelPose?: ModelPose
  modelOriginal?: boolean
}

export function changeSubject(session: Session, modelOriginal: boolean, keepTargets = false): Session {
  return {
    ...session,
    modelPose: undefined,
    modelOriginal,
    rig: keepTargets ? session.rig : withoutModelTargets(session.rig),
    base: keepTargets ? session.base : withoutModelTargets(session.base),
  }
}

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
    modelPose: previous?.modelPose,
    modelOriginal: previous?.modelOriginal,
  }
}

// A thumbnail always changes only the lighting. Loading the stored camera
// and placement is an explicit action in the Saved gallery.
type RestoreSetup = { placement?: { pose: ModelPose; original: boolean } }

export function selectPreset(current: Session, p: Preset, restore?: RestoreSetup): Session {
  if (!restore || p.category !== 'Saved') return open(p, current)
  return {
    ...open(p),
    modelPose: restore.placement?.pose ?? current.modelPose,
    modelOriginal: restore.placement?.original ?? current.modelOriginal,
  }
}

// Reset the preset and camera without undoing the user's work fitting a private model.
export function resetSession(current: Session, custom: boolean) {
  const next = open(current.base)
  if (custom) {
    next.rig.turn = current.rig.turn
    next.modelPose = current.modelPose
    next.modelOriginal = current.modelOriginal
  }
  return next
}

// Pointer groups have an explicit finish event. Keyboard repeats, wheel
// input and sliders keep the existing inactivity window.
type EditGroup = string | symbol
export function sameEdit(group: EditGroup, previous: EditGroup, elapsed: number) {
  return group !== '' && group === previous && (typeof group === 'symbol' || elapsed <= 650)
}

export function useEditor(initial?: Preset) {
  const [edit, set] = useState(() => open(initial ?? presets[0]))
  const live = useRef(edit)
  const beforePlacement = useRef<Session | null>(null)
  const past = useRef<Session[]>([]),
    future = useRef<Session[]>([])
  const last = useRef<{ id: EditGroup; time: number }>({ id: '', time: 0 })
  const show = (next: Session) => {
    live.current = next
    set(next)
  }
  function commit(next: Session, group: EditGroup = '') {
    // Camera, stage and focus controls reuse the normal editor while placing a
    // model. Preview frames never enter history or invalidate the redo stack.
    if (beforePlacement.current) return show(next)
    const t = Date.now()
    if (!sameEdit(group, last.current.id, t - last.current.time)) {
      past.current = [...past.current.slice(-48), live.current]
    }
    last.current = { id: group, time: t }
    future.current = []
    show(next)
  }
  function history(undo: boolean) {
    if (beforePlacement.current) return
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
  const apply = (p: Preset, restore?: RestoreSetup) => commit(selectPreset(live.current, p, restore))
  // A library operation changes the reset point, never the live preview,
  // selection, undo depth or redo stack. Retire deleted IDs in history too.
  function libraryChange(previous: string, next?: Preset) {
    const update = (session: Session): Session => {
      if (session.base.id !== previous) return session
      const base = next ?? {
        ...session.base,
        category: 'Imported',
        name: 'Imported setup',
        id: 'shared',
        thumb: undefined,
      }
      return { ...session, base }
    }
    past.current = past.current.map(update)
    future.current = future.current.map(update)
    show(update(live.current))
  }
  // Model swaps release the previous mesh. Keep lighting history but drop
  // transform steps belonging to a subject that is no longer in the scene.
  function forgetModelPose(modelOriginal = false, keepTargets = false) {
    const clear = (stack: Session[]) =>
      stack
        .filter((item, i) => item.rig !== (stack[i + 1] ?? live.current).rig)
        .map((item) => changeSubject(item, modelOriginal))
    past.current = clear(past.current)
    future.current = clear(future.current)
    last.current.id = ''
    show(changeSubject(live.current, modelOriginal, keepTargets))
  }
  function beginPlacement(replacement?: { original: boolean; keepTargets: boolean }) {
    // Replacing a preview keeps the first rollback point. Clear incompatible
    // targets once here, so a pick made on the new mesh survives Set.
    beforePlacement.current ??= live.current
    if (replacement) show(changeSubject(live.current, replacement.original, replacement.keepTargets))
  }
  function finishPlacement(
    pose?: ModelPose,
    original = false,
    replacement?: { original: boolean; keepTargets: boolean },
  ) {
    const previous = beforePlacement.current
    if (!previous) return
    const preview = live.current
    beforePlacement.current = null
    if (!pose) return show(previous)
    live.current = previous
    // Released geometry cannot be put back on the undo stack. On a swap,
    // Undo restores the new model's initial fit along with the old framing.
    if (replacement) forgetModelPose(replacement.original, replacement.keepTargets)
    const start = live.current
    const initial = start.modelPose ?? fittedModel
    const changed =
      original !== !!start.modelOriginal ||
      (Object.keys(fittedModel) as (keyof ModelPose)[]).some((key) => pose[key] !== initial[key]) ||
      preview.tripodAngle !== start.tripodAngle ||
      (preview.rig !== start.rig && JSON.stringify(preview.rig) !== JSON.stringify(start.rig))
    if (!changed) return show(start)
    commit({
      ...start,
      rig: preview.rig,
      tripodAngle: preview.tripodAngle,
      modelPose: pose,
      modelOriginal: original,
    })
  }
  return {
    edit,
    committed: beforePlacement.current ?? edit,
    beginPlacement,
    finishPlacement,
    libraryChange,
    markSaved: (base: Preset) => {
      last.current.id = ''
      show({ ...live.current, base })
    },
    forgetModelPose,
    placeModel: (modelPose: ModelPose, modelOriginal: boolean, stage = live.current.rig.stage) => {
      const current = live.current
      const rig = current.rig.stage === stage ? current.rig : { ...current.rig, stage }
      commit({ ...current, rig, modelPose, modelOriginal })
    },
    scaleModel: (scale: number) =>
      commit(
        { ...live.current, modelPose: { ...(live.current.modelPose ?? fittedModel), scale } },
        'modelScale',
      ),
    moveTripod: (angle: number, group: EditGroup) => commit(moveTripod(live.current, angle), group),
    resetFrame: (
      frame: Partial<
        Pick<Rig, 'cameraAngle' | 'sceneTurn' | 'turn' | 'zoom' | 'camera' | 'exposure' | 'stage'>
      >,
      fitModel = false,
    ) =>
      commit({
        ...live.current,
        tripodAngle: 0,
        rig: editRig(live.current.rig, frame),
        modelPose: fitModel ? undefined : live.current.modelPose,
      }),
    setRig,
    setLight,
    select,
    apply,
    importSetup: (p: Preset) =>
      commit({
        ...open(p),
        modelPose: live.current.modelPose,
        modelOriginal: live.current.modelOriginal,
      }),
    reset: (custom = false) => commit(resetSession(live.current, custom)),
    history,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
    finish: (group: symbol) => {
      if (last.current.id === group) last.current.id = ''
    },
  }
}
