import { subjectFrame } from './scene/frameCamera.ts'
import { dimensions, passive, position, shotRig, spacingGain, target, type Rig } from './lighting.ts'

type Point = readonly [number, number, number]

function identifier(value: string) {
  return (
    value
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'Setup'
  )
}
function number(value: number) {
  if (!Number.isFinite(value)) throw new Error('Invalid USD value')
  return String(+value.toFixed(10))
}
const vector = (values: readonly number[]) => '(' + values.map(number).join(', ') + ')'
const zUp = ([x, y, z]: Point, [ox, oy, oz]: Point): Point => [x - ox, oz - z, y - oy]
const unit = ([x, y, z]: Point): Point => {
  const length = Math.hypot(x, y, z)
  return length === 0 ? [0, 0, 1] : [x / length, y / length, z / length]
}
function transform(at: Point, to: Point, pivot: Point, roll = 0) {
  // USD stores basis vectors as rows. Point local -Z at the target and keep strips vertical.
  const z = unit(zUp(at, to))
  const x: Point = Math.abs(z[2]) > 0.99999999 ? unit([z[2], 0, -z[0]]) : unit([-z[1], z[0], 0])
  const y = unit([z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]])
  const a = (roll * Math.PI) / 180
  const side = x.map((v, i) => v * Math.cos(a) + y[i] * Math.sin(a))
  const up = y.map((v, i) => v * Math.cos(a) - x[i] * Math.sin(a))
  return [side, up, z, zUp(at, pivot)].map((axis, i) => vector([...axis, Number(i === 3)])).join(', ')
}
function linear(hex: string) {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
}

// Input is the editor rig, before any lesson, solo, display or studio viewer transforms.
export function blenderLights(name: string, rig: Rig) {
  const shot = shotRig(rig)
  // Moving the clay changes the position of the parent relative to the lights.
  // Keep their directions intact so placing the Empty on the model matches the shot.
  const pivot: Point =
    shot.aimPoint ??
    (shot.modelPose
      ? subjectFrame(shot).centre.toArray()
      : target({ aim: 'Face', aimTurn: shot.sceneTurn, subjectY: rig.subjectY, stage: rig.stage }))
  const root = 'Lumen_' + identifier(name)
  const lines = [
    '#usda 1.0',
    '(',
    '    defaultPrim = "' + root + '"',
    '    metersPerUnit = 1',
    '    upAxis = "Z"',
    ')',
    '',
    'def Xform "' + root + '"',
    '{',
  ]
  const attribute = (value: string) => lines.push('        ' + value)
  let count = 0
  for (const [i, l] of shot.lights.entries()) {
    if (!l.on || passive(l.type)) continue
    count++
    const [width, height] = dimensions(l)
    const spot = l.type === 'Fresnel',
      disk = l.type === 'Octabox',
      sphere = spot || l.type === 'Bare bulb'
    const kind = sphere ? 'SphereLight' : disk ? 'DiskLight' : 'RectLight'
    const id = 'L' + String(i + 1).padStart(2, '0') + '_' + identifier(l.name) + '_' + identifier(l.type)
    // Empirical Blender 5.3 normalized light calibration, not a physical power rating.
    const watts =
      spacingGain(l) * l.power * (spot ? (l.aim === 'Backdrop' ? 1.95 : 0.82) : 0.014 * Math.PI ** 2)
    lines.push('    def ' + kind + ' "' + id + '" (')
    attribute('prepend apiSchemas = [' + (spot ? '"ShapingAPI", ' : '') + '"ColorSpaceAPI"]')
    lines.push('    )', '    {')
    attribute('uniform token colorSpace:name = "lin_rec709_scene"')
    attribute('color3f inputs:color = ' + vector(linear(l.color)))
    attribute('float inputs:intensity = ' + number(watts / Math.PI))
    attribute('bool inputs:normalize = true')
    if (disk || sphere) attribute('float inputs:radius = ' + number(width / 2))
    else {
      attribute('float inputs:width = ' + number(width))
      attribute('float inputs:height = ' + number(height))
    }
    if (spot) {
      attribute('float inputs:shaping:cone:angle = ' + number(l.beam / 2))
      attribute('float inputs:shaping:cone:softness = 0.92')
    }
    // Keep identifiers portable while preserving Unicode for downstream editors.
    attribute('custom string userProperties:lumenName = ' + JSON.stringify(l.name))
    attribute('custom float userProperties:lumenPowerPercent = ' + number(l.power))
    attribute('matrix4d xformOp:transform = (' + transform(position(l), target(l), pivot, l.roll) + ')')
    attribute('uniform token[] xformOpOrder = ["xformOp:transform"]')
    lines.push('    }', '')
  }
  return count ? lines.join('\n') + '}\n' : null
}
