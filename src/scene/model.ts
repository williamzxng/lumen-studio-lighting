import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { baseHeight, seat } from '../lighting.ts'

// Dequantise once. The ray tracer and the two cameras all use metres and Y up.
export async function loadHead(name: 'david' | 'david-hd' | 'stand-in') {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const { scene } = await loader.loadAsync(import.meta.env.BASE_URL + 'models/' + name + '.glb')
  scene.updateMatrixWorld(true)
  const m = scene.getObjectByProperty('isMesh', true) as T.Mesh
  const g = new T.BufferGeometry()
  for (const k of ['position', 'normal', 'color']) {
    const a = m.geometry.getAttribute(k),
      data = new Float32Array(a.count * 3)
    for (let i = 0; i < a.count; i++) {
      data[i * 3] = a.getX(i)
      data[i * 3 + 1] = a.getY(i)
      data[i * 3 + 2] = a.getZ(i)
    }
    g.setAttribute(k, new T.BufferAttribute(data, 3))
  }
  for (const name of ['_bounce', '_tensor', '_axial']) {
    const channel = m.geometry.getAttribute(name)
    if (channel) g.setAttribute(name, channel.clone())
  }
  g.setIndex(m.geometry.index!.clone())
  g.applyMatrix4(m.matrixWorld).scale(0.49, 0.49, 0.49).translate(-seat.x, baseHeight, -seat.z)
  m.geometry.dispose()
  return g
}

export { pedestalGeometry } from './pedestal.ts'

export function cyclorama() {
  const coords: number[] = [],
    idx: number[] = []
  const row = (y: number, z: number) => {
    const i = coords.length / 3
    coords.push(-9, y, z, 9, y, z)
    if (i) idx.push(i - 2, i - 1, i + 1, i - 2, i + 1, i)
  }
  row(0, 9)
  for (let i = 0; i <= 40; i++) {
    const a = (i * Math.PI) / 80
    row(0.7 * (1 - Math.cos(a)), -1.85 - 0.7 * Math.sin(a))
  }
  row(7, -2.55)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geometry.setIndex(idx)
  geometry.computeVertexNormals()
  return geometry
}
// Extend the flat back and its 70 cm cove around the set for the portrait
// camera. Even a reverse angle sees paper, with no open edge or corner seam.
// The diagram only shows the primary wall so the rig stays accessible.
export function surround() {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  const corners = [
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ]
  const steps = 24,
    top = 41,
    rows = top + 9
  const columns = corners.length * (steps + 1)
  for (let i = 0; i < columns; i++) {
    const side = Math.floor(i / (steps + 1)),
      [x, z] = corners[side]
    const t = Math.PI * 0.5 * (side + (i % (steps + 1)) / steps)
    const dx = Math.sin(t),
      dz = -Math.cos(t)
    for (let j = 0; j < rows; j++) {
      // Roll the paper over the top as well. Ultra-wide shots can see
      // straight up, especially when tilting the camera from the floor.
      const upper = j >= top
      const a = Math.PI * 0.5 * (upper ? 1 + (j - top) / (rows - top - 1) : j / 40)
      const r = 0.7 * Math.sin(a),
        y = (upper ? 6.3 : 0.7) - 0.7 * Math.cos(a)
      positions.push(1.85 * x + r * dx, y, 1.85 * z + r * dz)
      normals.push(-dx * Math.sin(a), Math.cos(a), -dz * Math.sin(a))
      if (!j) continue
      const k = i * rows + j,
        next = ((i + 1) % columns) * rows + j
      indices.push(k - 1, next - 1, next, k - 1, next, k)
    }
  }
  const stride = rows * (steps + 1)
  indices.push(0, 2 * stride, stride, 0, 3 * stride, 2 * stride)
  const lid = rows - 1
  indices.push(lid, lid + stride, lid + 2 * stride, lid, lid + 2 * stride, lid + 3 * stride)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setIndex(indices)
  return g
}

export function release(o: T.Object3D) {
  o.traverse((child) => {
    if (child instanceof T.Mesh || child instanceof T.Line) {
      child.geometry.dispose()
      for (const m of [child.material].flat()) m.dispose()
    }
  })
}

// Move the walls apart without stretching the 70 cm fillets. A long
// dolly can then extend just the near side, leaving the far wall fixed.
// Both cameras own a mesh and always start from its original positions.
const paperShapes = new WeakMap<
  T.BufferGeometry,
  { base: Float32Array; offset: T.Vector3; margin: number }
>()
export function extendPaper(mesh: T.Mesh, camera: T.PerspectiveCamera, offset: T.Vector3, spread = 1) {
  const g = mesh.geometry
  const point = camera.position
  const distance = Math.hypot(point.x, point.z)
  const margin = 2.55 * Math.max(0, spread - 1)
  // At low camera heights, leave 10 cm of clearance to the curved floor
  // as well as the upright wall. Otherwise a 25 cm-high lens can sit
  // outside the cove when pulled all the way back.
  const low = Math.max(0, 0.7 - point.y)
  const reach = low ? 1.85 + Math.sqrt(Math.max(0, 0.6 ** 2 - low * low)) : 2.45
  const extra = Math.max(0, distance - (reach + margin))
  if (extra) {
    offset.copy(point).setY(0).applyAxisAngle(T.Object3D.DEFAULT_UP, -mesh.rotation.y)
    offset.multiplyScalar(extra / distance).setY(extra * 2)
  } else offset.set(0, 0, 0)
  if (!extra && !margin && !paperShapes.has(g)) return
  const positions = g.getAttribute('position')
  let shape = paperShapes.get(g)
  if (!shape) {
    shape = { base: new Float32Array(positions.array), offset: new T.Vector3(), margin: 0 }
    paperShapes.set(g, shape)
  }
  if (margin === shape.margin && offset.equals(shape.offset)) return
  shape.offset.copy(offset)
  shape.margin = margin
  const { base } = shape
  for (let i = 0; i < positions.count; i++) {
    const x = base[3 * i],
      y = base[3 * i + 1],
      z = base[3 * i + 2]
    positions.setXYZ(
      i,
      x + Math.sign(x) * margin + (x * offset.x > 0 ? offset.x : 0),
      y > 6 ? y + offset.y : y,
      z + Math.sign(z) * margin + (z * offset.z > 0 ? offset.z : 0),
    )
  }
  positions.needsUpdate = true
  if (g.boundingBox) g.computeBoundingBox()
  g.computeBoundingSphere()
}
