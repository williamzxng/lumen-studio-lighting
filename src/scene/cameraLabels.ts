import * as T from 'three'
import { Parts, finishes, type Point } from './equipmentParts.ts'

// All of the screen printing is drawn once and mipmapped together. Labels
// stay part of the camera mesh, including during picking and shadow passes.
export function cameraLabels(parts: Parts) {
  const size = 512
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas')
  if (canvas) canvas.width = canvas.height = size
  const ctx = canvas?.getContext('2d')
  const paint = { ...finishes.black, colour: new T.Color(0xffffff), roughness: 0.54, metal: 0.06 }
  const panel = { ...paint, emission: 0.57, roughness: 0.29 }
  const right = Math.PI / 2
  if (ctx) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
  }

  function face(
    centre: Point,
    yaw: number,
    w: number,
    h: number,
    rect: [number, number, number, number],
    finish: typeof paint,
    background: string,
    draw: (c: CanvasRenderingContext2D) => void,
  ) {
    const [x, y, dx, dy] = rect
    const plane = new T.PlaneGeometry(w, h).rotateY(yaw)
    const uv = plane.getAttribute('uv')
    parts.add(plane, finish, centre)
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x + uv.getX(i) * dx) / size, 1 - (y + (1 - uv.getY(i)) * dy) / size)
    }
    plane.setAttribute('uv', uv)
    if (ctx) {
      ctx.save()
      ctx.translate(x, y)
      // Leave a dark bleed around each decal for the lower mip levels.
      ctx.fillStyle = background
      ctx.fillRect(-16, -16, dx + 32, dy + 32)
      ctx.textBaseline = 'middle'
      draw(ctx)
      ctx.restore()
    }
  }

  face([-0.1136, 0.019, -0.016], -right, 0.06, 0.04, [16, 16, 240, 160], panel, '#112126', (c) => {
    c.fillStyle = '#93b5c5'
    c.font = 'bold 26px monospace'
    c.fillText('CAM A', 12, 28)
    c.strokeStyle = '#aac8cd'
    c.lineWidth = 4
    c.strokeRect(165, 16, 54, 21)
    c.fillRect(222, 22, 4, 10)
    for (let i = 0; i < 3; i++) c.fillRect(170 + 12 * i, 21, 9, 11)
    c.fillStyle = '#d7ecf2'
    c.font = 'bold 50px monospace'
    c.fillText('LIVE', 11, 83)
    c.fillStyle = '#e2af6e'
    c.beginPath()
    c.arc(202, 81, 9, 0, Math.PI * 2)
    c.fill()
    for (let i = 0; i < 19; i++) {
      c.fillStyle = i < 13 ? '#89bdc4' : '#314750'
      c.fillRect(14 + 11.5 * i, 133 - (i % 3) * 2, 8, 8 + (i % 3) * 2)
    }
  })
  face([0.012, -0.017, 0.2357], 0, 0.079, 0.032, [16, 208, 256, 104], paint, '#121419', (c) => {
    c.fillStyle = '#bfc4c4'
    c.font = 'bold 40px sans-serif'
    c.fillText('LUMEN', 8, 28)
    c.fillStyle = '#778188'
    c.fillRect(8, 54, 240, 4)
    c.font = 'bold 19px monospace'
    c.fillText('LI–ION   /   V-MOUNT', 9, 81)
  })
  face([0.1117, 0.001, -0.016], right, 0.056, 0.016, [16, 346, 202, 58], paint, '#181a1f', (c) => {
    c.fillStyle = '#a9b0b6'
    c.font = 'bold 33px monospace'
    c.fillText('MEDIA', 48, 32)
    c.beginPath()
    c.moveTo(13, 37)
    c.lineTo(26, 18)
    c.lineTo(39, 37)
    c.fill()
  })
  face([-0.1067, -0.055, -0.033], -right, 0.024, 0.009, [303, 205, 150, 56], paint, '#202329', (c) => {
    c.fillStyle = '#c2c3c8'
    c.font = 'bold 43px monospace'
    c.fillText('REC', 35, 32)
  })
  face([-0.076, 0.022, 0.1332], 0, 0.026, 0.011, [303, 295, 150, 64], paint, '#17181c', (c) => {
    c.fillStyle = '#bac2c6'
    c.font = 'bold 43px monospace'
    c.fillText('SDI', 35, 34)
  })
  if (!canvas || !ctx) return null
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
