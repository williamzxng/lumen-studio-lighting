import { BufferAttribute, BufferGeometry } from 'three'
import { MeshBVH } from 'three-mesh-bvh'

// A private copy of the measured surface. The BVH sorts triangles in place,
// so its index must never be shared with the interactive portrait.
self.onmessage = ({ data }) => {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(data.position, 3))
  geometry.setIndex(new BufferAttribute(data.index, 1))
  const tree = new MeshBVH(geometry, { targetLeafSize: 6, maxDepth: 36 })
  const result = MeshBVH.serialize(tree, { cloneBuffers: false })
  self.postMessage(result, { transfer: [...result.roots, result.index!.buffer as ArrayBuffer] })
}
