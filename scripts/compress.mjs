import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { join } from 'node:path'

await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
// The full museum scan also carries packed directional data.
// Recompressing it here would discard its transport coefficients.
const meshes = process.argv.length > 3 ? process.argv.slice(3) : ['david', 'stand-in']
if (meshes.includes('david-hd')) throw Error('Use scripts/pack-museum.mjs for david-hd')
for (const name of meshes) {
  const model = await io.read(join(process.argv[2], name + '.glb'))
  const mesh = model.getRoot().listMeshes()[0].listPrimitives()[0]
  const ao = mesh.getAttribute('COLOR_0')
  const v = []
  for (let i = 0; i < ao.getCount(); i++) v.push(ao.getElement(i, [])[0])
  v.sort((a, b) => a - b)
  console.log(
    name,
    v.length,
    [0, 0.1, 0.25, 0.5, 0.75, 0.9, 0.999].map((i) => v[Math.floor(i * v.length)]),
  )
  await model.transform(
    meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12 }),
  )
  await io.write('public/models/' + name + '.glb', model)
}
