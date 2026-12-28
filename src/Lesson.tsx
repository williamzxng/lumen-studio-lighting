import { lightRole } from './lightRoles'
import { tr, lightName } from './i18n'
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
  const finish = changed ? tr('Keep edits') : tr('Finish')
  return (
    <button
      type="button"
      className="advance"
      title={next ? undefined : changed ? tr('Keep the new light settings') : tr('Finish the lesson')}
      onClick={() => {
        if (next) update({ ...study, index: index + 1, mode: 'build' })
        else close(changed)
      }}
    >
      <span>{next ? tr('Next') + ' · ' + lightName(next.name) : finish}</span>
      {next ? <ArrowRight size={15} /> : <Check size={15} />}
    </button>
  )
}

export function LessonNote({ study, base }: Pick<LessonProps, 'study' | 'base'>) {
  const lamp = study.lights[study.index]
  const { title, instruction } = exercise(base, lamp)
  return (
    <div className="lesson-note" id="lesson-note" role="status" aria-atomic="true">
      <h2 key={lamp.id}>{tr(title)}</h2>
      <p key={instruction}>{tr(instruction)}</p>
    </div>
  )
}

export function Lesson(props: LessonProps) {
  const { study, base, original, update, close } = props
  const { index, lights, mode } = study
  const lamp = lights[index]
  const { control } = exercise(base, lamp)
  const locked = lamp.locked && ['azimuth', 'distance', 'height'].includes(control)
  const redirect =
    lightRole(lamp.name) === 'Backdrop' && (lamp.aim !== 'Backdrop' || lamp.pick) && !passive(lamp.type)
  const moveTo = (index: number) => update({ ...study, index, mode: 'build' })
  const toggle = (next: Study['mode']) => update({ ...study, mode: mode === next ? 'build' : next })
  const previous = original.lights.find((l) => l.id === lamp.id)!
  return (
    <section
      className="light-editor teaching"
      aria-label={tr('Lighting lesson')}
      aria-describedby="lesson-note"
    >
      <div className="lesson-head">
        <span aria-live="polite">{tr('Step {0} of {1}', index + 1, lights.length)}</span>
        <strong>{lightName(lamp.name)}</strong>
        {lights.length > 1 && !passive(lamp.type) && (
          <button
            className="mode"
            aria-pressed={mode === 'solo'}
            title={tr('Show this light alone')}
            onClick={() => toggle('solo')}
          >
            {tr('Solo')}
          </button>
        )}
        <button
          className="mode"
          aria-pressed={mode === 'without'}
          title={tr('Show the full setup without this light')}
          onClick={() => toggle('without')}
        >
          <span>{tr('Without {0}', lightName(lamp.name))}</span>
        </button>
        <button
          className="icon"
          aria-label={tr('Close lesson')}
          title={tr('Close and restore your lights')}
          onClick={() => close(false)}
        >
          <X size={16} />
        </button>
      </div>
      <div className="experiment">
        {redirect ? (
          <button
            className="btn"
            disabled={lamp.locked}
            onClick={() => update(changeStudy(study, { aim: 'Backdrop', pick: undefined }))}
          >
            {lamp.locked ? tr('Position locked') : tr('Aim at backdrop')}
          </button>
        ) : (
          <Slider
            disabled={locked}
            key={lamp.id}
            {...controls[control]}
            label={locked ? 'Position locked' : controls[control].label}
            min={control === 'height' ? minimumHeight(lamp) : controls[control].min}
            value={lamp[control]}
            onChange={(v) => update(changeStudy(study, { [control]: v }))}
          />
        )}
        <button
          className="icon"
          title={tr('Reset this light')}
          aria-label={tr('Reset lesson light')}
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
          aria-label={tr('Previous step')}
          onClick={() => moveTo(index - 1)}
        >
          <ArrowLeft size={15} />
          {tr('Back')}
        </button>
        <LessonNext {...props} />
      </div>
    </section>
  )
}
