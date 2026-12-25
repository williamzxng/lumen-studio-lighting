import { ArrowLeft, ArrowRight, Check, RotateCcw, X } from 'lucide-react'
import { Slider } from './controls'
import { passive, type Preset, type Rig } from './lighting'
import { changeStudy, controls, exercise, type Study } from './study'
import { minimumHeight } from './scene/clearance'

type LessonProps = {
  study: Study
  base: Preset
  original: Rig
  update: (s: Study) => void
  close: (apply: boolean) => void
}

function LessonNext({ study, original, update, close }: LessonProps) {
  const { lights, index } = study
  const next = lights[index + 1]
  const changed = lights.some((l) => !original.lights.includes(l))
  const finish = changed ? 'Keep edits' : 'Finish'
  return (
    <button
      type="button"
      className="advance"
      title={next ? undefined : changed ? 'Keep the new light settings' : 'Finish the lesson'}
      onClick={() => {
        if (next) update({ ...study, index: index + 1, mode: 'build' })
        else close(changed)
      }}
    >
      {next ? 'Next · ' + next.name : finish}
      {next ? <ArrowRight size={15} /> : <Check size={15} />}
    </button>
  )
}

export function LessonNote({ study, base }: Pick<LessonProps, 'study' | 'base'>) {
  const lamp = study.lights[study.index]
  const { title, instruction } = exercise(base, lamp)
  return (
    <div className="lesson-note" id="lesson-note" role="status" aria-atomic="true">
      <h2 key={lamp.id}>{title}</h2>
      <p key={instruction}>{instruction}</p>
    </div>
  )
}

export function Lesson(props: LessonProps) {
  const { study, base, original, update, close } = props
  const { index, lights, mode } = study
  const lamp = lights[index]
  const { control } = exercise(base, lamp)
  const moveTo = (index: number) => update({ ...study, index, mode: 'build' })
  const toggle = (next: Study['mode']) => update({ ...study, mode: mode === next ? 'build' : next })
  const previous = original.lights.find((l) => l.id === lamp.id)!
  return (
    <section
      className="light-editor teaching"
      aria-label="Lighting lesson"
      aria-describedby="lesson-note"
    >
      <div className="lesson-head">
        <span aria-live="polite">
          Step {index + 1} of {lights.length}
        </span>
        <strong>{lamp.name}</strong>
        {lights.length > 1 && !passive(lamp.type) && (
          <button
            className="mode"
            aria-pressed={mode === 'solo'}
            title="Show this light alone"
            onClick={() => toggle('solo')}
          >
            Solo
          </button>
        )}
        <button
          className="mode"
          aria-pressed={mode === 'without'}
          title="Show the full setup without this light"
          onClick={() => toggle('without')}
        >
          Without {lamp.name}
        </button>
        <button
          className="icon"
          aria-label="Close lesson"
          title="Close and restore your lights"
          onClick={() => close(false)}
        >
          <X size={16} />
        </button>
      </div>
      <div className="experiment">
        <Slider
          key={lamp.id}
          {...controls[control]}
          min={control === 'height' ? minimumHeight(lamp) : controls[control].min}
          value={lamp[control]}
          onChange={(v) => update(changeStudy(study, { [control]: v }))}
        />
        <button
          className="icon"
          title="Reset this light"
          aria-label="Reset lesson light"
          disabled={lamp === previous}
          onClick={() =>
            update({
              ...study,
              mode: 'build',
              lights: lights.map((l) => (l.id === lamp.id ? previous : l)),
            })
          }
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="lesson-foot">
        <button
          disabled={!index}
          className="back"
          aria-label="Previous step"
          onClick={() => moveTo(index - 1)}
        >
          <ArrowLeft size={15} />
          Back
        </button>
        <LessonNext {...props} />
      </div>
    </section>
  )
}
