import { type CSSProperties, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { ArrowDownToLine, Move, Rotate3D, RotateCcw, Scaling } from 'lucide-react'
import { MathUtils, Object3D, Quaternion, Scene, Vector2, Vector3 } from 'three'
import {
  TransformControls,
  type TransformControlsMode,
} from 'three/addons/controls/TransformControls.js'
import { ModelScaleSlider, SceneScaleSlider, Slider } from './controls'
import { tr } from './i18n'
import { clamp, fittedModel, type ModelPose, type Rig } from './lighting'
import { podiumRadius, stageOffset } from './lighting'
import { localRotation, pivotHeight, seatModel, subjectFrame } from './scene/frameCamera'
import { localAxis, moveModel, resetTool, scaleDrag, setPosition } from './scene/modelTransform'
import { styleHandles } from './scene/modelHandles'
import './model-patch.css'
import type { Portrait } from './scene/Portrait'
import type { ImportedModel } from './scene/clay'

export type ModelTool = TransformControlsMode
type EditProps = {
  tool: ModelTool
  pose: ModelPose
  change: (pose: ModelPose) => void
}

const axes = ['x', 'y', 'z'] as const
const colours = ['#ff686c', '#85df80', '#65aaff']
const degrees = MathUtils.radToDeg

// All tools share the same centre and local axes. The proxy is independent
// of the mesh so pointer edits never rebuild its shadow tree.
export function ModelGizmo({
  portrait,
  shot,
  tool,
  pose,
  change,
}: EditProps & { portrait: Portrait; shot: Rig }) {
  const host = useRef<HTMLDivElement>(null)
  const gizmo = useRef<TransformControls | null>(null)
  const begin = useEffectEvent(() => pose)
  const update = useEffectEvent((point: Object3D, initial: ModelPose) => {
    if (tool === 'translate') {
      const centre = point.getWorldPosition(new Vector3())
      centre.y -= stageOffset(shot.stage)
      const target = setPosition(centre, shot.sceneTurn ?? 0, pivotHeight(shot.subjectY!, initial))
      change(moveModel(initial, target, true, podiumRadius(shot.stage)))
    } else if (tool === 'rotate') {
      const { x, y, z } = point.rotation
      change({ ...initial, rx: degrees(x), ry: degrees(y), rz: degrees(z) })
    }
  })
  useLayoutEffect(() => {
    const el = host.current!
    const overlay = new Scene()
    const root = new Object3D()
    const point = new Object3D()
    root.add(point)
    const controls = new TransformControls(portrait.camera, el)
    controls.setSpace('local')
    controls.setColors(colours[0], colours[1], colours[2], '#ffb465')
    controls.showE = false
    controls.showXYZE = false
    styleHandles(controls, overlay)
    controls.attach(point)
    overlay.add(root, controls.getHelper())
    gizmo.current = controls
    const observer = new ResizeObserver(() => {
      const h = el.clientHeight
      if (!h) return
      controls.setSize(clamp(Math.min(1060, el.clientWidth * 2.6) / h, 0.75, 2.2))
      portrait.setOverlay(overlay)
    })
    observer.observe(el)
    const refresh = () => {
      el.style.cursor = controls.dragging ? 'grabbing' : controls.axis ? 'grab' : 'default'
      portrait.setOverlay(overlay)
    }
    controls.addEventListener('axis-changed', refresh)
    // While tracking a picked point the portrait camera moves with the mesh.
    // Raycast the whole gesture through the initial lens, otherwise every
    // pointer event compounds the effect of the previous camera adjustment.
    const dragCamera = portrait.camera.clone()
    controls.addEventListener('dragging-changed', () => {
      controls.camera = controls.dragging ? dragCamera.copy(portrait.camera) : portrait.camera
      refresh()
    })
    let initial: ModelPose
    let resize: ReturnType<typeof scaleDrag> | undefined
    let pointer: number | undefined
    const primaryOnly = (event: PointerEvent) => {
      if (!event.isPrimary || (pointer !== undefined && event.pointerId !== pointer))
        event.stopImmediatePropagation()
    }
    const down = (event: PointerEvent) => {
      if (!controls.dragging || !controls.axis || pointer !== undefined) return
      pointer = event.pointerId
      initial = begin()
      if (controls.mode !== 'scale') return
      const { left, top, width, height } = el.getBoundingClientRect()
      const drag = scaleDrag(
        portrait.camera,
        point.getWorldPosition(new Vector3()),
        point.getWorldQuaternion(new Quaternion()),
        controls.axis,
        new Vector2(event.clientX - left, event.clientY - top),
        width,
        height,
        controls.size,
        initial.scale,
      )
      resize = (position) => drag(position.sub(new Vector2(left, top)))
    }
    const move = (event: PointerEvent) => {
      if (!controls.dragging) return
      // Three's built-in scale divides by the original grab distance and
      // scales individual axes. Uniform scaling uses the initial pointer instead.
      if (event.pointerId !== pointer || resize) event.stopImmediatePropagation()
      if (event.pointerId === pointer && resize) {
        change({ ...initial, scale: resize(new Vector2(event.clientX, event.clientY)) })
      }
    }
    controls.addEventListener('objectChange', () => update(point, initial))
    const release = (event: Event) => {
      if (event instanceof PointerEvent && event.pointerId !== pointer) return
      pointer = undefined
      resize = undefined
      controls.pointerUp(null)
    }
    controls.addEventListener('mouseUp', () => {
      pointer = undefined
      resize = undefined
    })
    el.addEventListener('pointerdown', primaryOnly, true)
    el.addEventListener('pointerup', primaryOnly, true)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move, true)
    el.addEventListener('pointercancel', release)
    el.addEventListener('lostpointercapture', release)
    window.addEventListener('blur', release)
    return () => {
      el.removeEventListener('pointerdown', primaryOnly, true)
      el.removeEventListener('pointerup', primaryOnly, true)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move, true)
      el.removeEventListener('pointercancel', release)
      el.removeEventListener('lostpointercapture', release)
      window.removeEventListener('blur', release)
      observer.disconnect()
      portrait.setOverlay()
      controls.dispose()
      gizmo.current = null
    }
  }, [portrait, change])
  useLayoutEffect(() => {
    const controls = gizmo.current!
    const point = controls.object!
    const root = point.parent!
    root.rotation.y = MathUtils.degToRad(shot.turn)
    point.position.copy(subjectFrame(shot).centre).applyQuaternion(root.quaternion.clone().invert())
    point.rotation.copy(localRotation(pose))
    point.scale.setScalar(pose.scale)
  }, [pose, shot])
  // Pose edits are already redrawn by the portrait. Only switching tools,
  // hovering and resizing need a separate redraw of the handles.
  useLayoutEffect(() => {
    const controls = gizmo.current!
    controls.pointerUp(null)
    controls.setMode(tool)
    portrait.setOverlay(controls.getHelper().parent as Scene)
  }, [tool, portrait])
  return <div ref={host} className="model-gizmo" aria-hidden="true" />
}

export function ModelEditor({
  model,
  rig,
  scaleScene,
  showPodium,
  tool,
  pose,
  change,
  select,
}: EditProps & {
  model: ImportedModel
  rig: Rig
  scaleScene: (scale: number) => void
  showPodium: (visible: boolean) => void
  select: (tool: ModelTool) => void
}) {
  const rotating = tool === 'rotate'
  const podiumVisible = rig.stage?.visible !== false
  const tools = [
    ['translate', tr('Move'), Move, 'W'],
    ['rotate', tr('Rotate'), Rotate3D, 'E'],
    ['scale', tr('Scale'), Scaling, 'R'],
  ] as const
  return (
    <section className="model-editor" aria-label={tr('Edit model')}>
      <div className="model-tools" role="group" aria-label={tr('Edit model')}>
        {tools.map(([mode, label, Icon, key]) => (
          <button
            key={mode}
            aria-label={label}
            title={label + ' (' + key + ')'}
            aria-pressed={tool === mode}
            aria-keyshortcuts={key}
            onClick={() => select(mode)}
          >
            <Icon size={16} />
            <span>{label}</span>
            <kbd>{key}</kbd>
          </button>
        ))}
      </div>
      <div
        className="model-fields"
        data-tool={tool}
        key={tool}
        style={{ '--x': colours[0], '--y': colours[1], '--z': colours[2] } as CSSProperties}
      >
        {tool === 'scale' ? (
          <>
            <ModelScaleSlider scale={pose.scale} change={(scale) => change({ ...pose, scale })} />
            <SceneScaleSlider rig={rig} change={scaleScene} />
          </>
        ) : (
          axes.map((axis, i) => {
            const name = rotating ? (('r' + axis) as 'rx' | 'ry' | 'rz') : axis
            const local = localAxis(rig.turn, pose, axis, podiumRadius(rig.stage))
            return (
              <Slider
                key={axis}
                label={axis.toUpperCase()}
                min={rotating ? -180 : local.min}
                max={rotating ? 180 : local.max}
                step={0.1}
                track={'linear-gradient(90deg, ' + colours[i] + ' var(--pct), #46484f var(--pct))'}
                value={rotating ? pose[name] : local.value}
                unit={rotating ? '°' : 'cm'}
                onChange={(v) => change(rotating ? { ...pose, [name]: v } : local.move(v))}
              />
            )
          })
        )}
      </div>
      <div className="model-actions">
        <button className="btn" onClick={() => change(fittedModel)}>
          <RotateCcw size={14} />
          {tr('Reset all')}
        </button>
        <button className="btn" onClick={() => change(resetTool(pose, tool))}>
          <RotateCcw size={14} />
          {rotating ? tr('Reset rotation') : tool === 'scale' ? tr('Reset scale') : tr('Reset move')}
        </button>
        <button
          className="btn visibility"
          role="switch"
          aria-checked={podiumVisible}
          onClick={() => showPodium(!podiumVisible)}
        >
          <i aria-hidden="true" />
          {tr('Show podium')}
        </button>
        <button className="btn" onClick={() => change(seatModel(model.geometry, model.subjectY, pose))}>
          <ArrowDownToLine size={15} />
          {podiumVisible ? tr('Place on pedestal') : tr('Place on floor')}
        </button>
      </div>
    </section>
  )
}
