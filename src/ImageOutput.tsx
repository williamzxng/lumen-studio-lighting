import { useLayoutEffect, useRef, useState } from 'react'
import { tr } from './i18n'
import { drawFrame, outputFrame, type Output } from './output'

const ratios = ['1:1', '4:5', '2:3', '9:16', '4:3', '3:2', '16:9']

export function ImageOutput({
  source,
  options,
  change,
}: {
  source: HTMLCanvasElement
  options: Output
  change: (value: Output) => void
}) {
  const preview = useRef<HTMLCanvasElement>(null)
  const [open, setOpen] = useState(false)
  const [resolution, setResolution] = useState('0')
  const [custom, setCustom] = useState<string | null>(null)
  const [size, setSize] = useState([source.width, source.height])
  useLayoutEffect(() => {
    const observer = new MutationObserver(() => setSize([source.width, source.height]))
    observer.observe(source, { attributes: true, attributeFilter: ['width', 'height'] })
    return () => observer.disconnect()
  }, [source])
  useLayoutEffect(() => {
    if (open && preview.current) drawFrame(source, preview.current, options, true)
  }, [source, options, open, size])
  const frame = outputFrame(size[0], size[1], options)
  const ratio = options.aspect || size[0] / size[1]
  const widthFor = (long: number) => Math.round(long * Math.min(1, ratio))
  useLayoutEffect(() => {
    if (
      resolution !== '0' &&
      resolution !== 'custom' &&
      (widthFor(+resolution) !== options.width || options.width > frame.maxWidth)
    )
      setResolution('custom')
  }, [resolution, options, ratio, frame.maxWidth])
  const dimensions = frame.width + ' × ' + frame.height + ' px'
  function choose(aspect: number, setting: string) {
    setCustom(null)
    const r = aspect || size[0] / size[1]
    const width = setting === 'custom' ? frame.width : Math.round(Number(setting) * Math.min(1, r))
    const limit = outputFrame(size[0], size[1], { aspect, width }).maxWidth
    setResolution(width > limit ? 'custom' : setting)
    change({ aspect, width: Math.min(width, limit) })
  }
  return (
    <details className="image-output" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {tr('Output size')}
        <bdi aria-live="polite" dir="ltr">
          {dimensions}
        </bdi>
      </summary>
      <div className="frame-preview">
        <canvas ref={preview} aria-label={dimensions} />
      </div>
      <label>
        {tr('Aspect ratio')}
        <select value={options.aspect} onChange={(e) => choose(Number(e.target.value), resolution)}>
          <option value="0">{tr('Original size')}</option>
          {ratios.map((label) => {
            const [x, y] = label.split(':').map(Number)
            return (
              <option key={label} value={x / y}>
                {label}
              </option>
            )
          })}
        </select>
      </label>
      <label>
        {tr('Resolution')}
        <select value={resolution} onChange={(e) => choose(options.aspect, e.target.value)}>
          <option value="0">{tr('Original size')}</option>
          {[1080, 1920, 2048, 2560, 3840]
            .filter((long) => widthFor(long) <= frame.maxWidth)
            .map((long) => (
              <option key={long} value={long}>
                {widthFor(long)} × {Math.round(widthFor(long) / ratio)}
              </option>
            ))}
          <option value="custom">{tr('Custom')}</option>
        </select>
      </label>
      {resolution === 'custom' && (
        <label>
          {tr('Width')} (px)
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max={frame.maxWidth}
            value={custom ?? frame.width}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const width = e.target.valueAsNumber
              setCustom(e.target.value)
              if (Number.isFinite(width))
                change({ ...options, width: Math.max(1, Math.min(width, frame.maxWidth)) })
            }}
            onBlur={() => setCustom(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </label>
      )}
    </details>
  )
}
