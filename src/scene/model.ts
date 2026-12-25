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
    rows = 42
  const columns = corners.length * (steps + 1)
  for (let i = 0; i < columns; i++) {
    const side = Math.floor(i / (steps + 1)),
      [x, z] = corners[side]
    const t = Math.PI * 0.5 * (side + (i % (steps + 1)) / steps)
    const dx = Math.sin(t),
      dz = -Math.cos(t)
    for (let j = 0; j < rows; j++) {
      const a = Math.PI * 0.5 * Math.min(1, j / 40)
      const r = 0.7 * Math.sin(a),
        y = j === rows - 1 ? 7 : 0.7 * (1 - Math.cos(a))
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
