import * as T from 'three'

export const cameraBlue = 0x78a7c5
export const cameraGripRadius = 0.55
export const ringStroke = 0.013

// Two arcs clear the rubber feet. The chevrons lie along the tangent of
// the camera rail so the direction of travel stays legible in Top view.
export function cameraMarker() {
  const coords: number[] = []
  const index: number[] = []
  function strip(x: number, z: number, u: number, v: number, start: boolean) {
    const i = coords.length / 3
    coords.push(x, 0, z, u, 0, v)
    if (!start) index.push(i - 2, i - 1, i, i, i - 1, i + 1)
  }
  const radius = 0.475
  const inner = radius - ringStroke / 2
  const outer = radius + ringStroke / 2
  // Match the perpendicular thickness of each slanted arm to the ring.
  const half = ((ringStroke / 2) * Math.hypot(0.06, 0.067)) / 0.067
  for (const side of [1, -1]) {
    for (let i = 0; i <= 48; i++) {
      const a = 0.235 + (Math.PI - 0.47) * (i / 48)
      const x = Math.cos(a) * side
      const z = Math.sin(a) * side
      strip(inner * x, inner * z, outer * x, outer * z, i === 0)
    }
    strip(side * (0.45 - half), -0.067, side * (0.45 + half), -0.067, true)
    strip(side * (0.51 - half), 0, side * (0.51 + half), 0, false)
    strip(side * (0.45 - half), 0.067, side * (0.45 + half), 0.067, false)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geometry.setIndex(index)
  const marker = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: cameraBlue,
      toneMapped: false,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
  )
  marker.name = 'Camera orbit handle'
  marker.visible = false
  marker.position.y = 0.012
  marker.renderOrder = 2
  // Use the entire disc as the drag target after actual geometry is tested.
  marker.raycast = () => {}
  return marker
}
