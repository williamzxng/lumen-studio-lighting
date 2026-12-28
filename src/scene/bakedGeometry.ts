import { BufferAttribute, BufferGeometry } from 'three'
import type { SurfaceBake } from './prepareLighting.ts'

// The display mesh adds lighting samples without moving the source surface.
// Split UVs, hard normals and material boundaries remain separate. The editor,
// studio, selection rays and path tracer keep the original geometry.
export function bakedGeometry(source: BufferGeometry, bake: SurfaceBake) {
  const { edges, index, ends } = bake.surface
  const count = source.getAttribute('position').count
  const size = count + edges.length / 2
  const result = new BufferGeometry()
  function expand(name: string, input: Float32Array | Uint8Array, width: number) {
    const packed = input instanceof Uint8Array
    const out = packed ? new Uint8Array(size * width) : new Float32Array(size * width)
    out.set(input)
    for (let j = 0, offset = input.length; j < edges.length; j += 2) {
      const a = edges[j] * width,
        b = edges[j + 1] * width
      for (let k = 0; k < width; k++) {
        const midpoint = (out[a + k] + out[b + k]) * 0.5
        out[offset++] = packed ? Math.round(midpoint) : midpoint
      }
    }
    result.setAttribute(name, new BufferAttribute(out, width, packed))
  }
  for (const name of ['position', 'normal', 'color', 'uv', 'glbUV1', 'glbTint']) {
    const attr = source.getAttribute(name)
    if (attr) expand(name, attr.array as Float32Array, attr.itemSize)
  }
  result.normalizeNormals()
  expand('_bounce', bake.bounce, 4)
  expand('_tensor', bake.tensor, 4)
  expand('_axial', bake.axial, 1)
  result.setIndex(new BufferAttribute(index, 1))
  const boundary = (offset: number) => (offset ? ends[offset / 3 - 1] : 0)
  for (const group of source.groups) {
    const start = boundary(group.start)
    result.addGroup(start, boundary(group.start + group.count) - start, group.materialIndex)
  }
  return result
}
