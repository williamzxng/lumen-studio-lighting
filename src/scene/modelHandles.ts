import {
  Box3,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import {
  TransformControlsGizmo,
  type TransformControls,
} from 'three/addons/controls/TransformControls.js'

const halfTurn = Math.PI
const quarterTurn = halfTurn / 2

// Three keeps the handle origin at the pivot and bakes its offset into the
// geometry. Keep that convention so camera alignment and hit testing agree.
function alongAxis(g: BufferGeometry, axis: string) {
  if (axis === 'X') g.rotateZ(-quarterTurn)
  if (axis === 'Z') g.rotateX(quarterTurn)
  return g
}

function arc(axis: string, back = false) {
  const g = new TorusGeometry(0.5, back ? 0.004 : 0.0065, 8, 96, halfTurn)
  g.rotateY(quarterTurn).rotateX(quarterTurn)
  if (back) g.rotateX(halfTurn)
  if (axis === 'Y') g.rotateZ(-quarterTurn)
  if (axis === 'Z') g.rotateY(quarterTurn)
  return g
}

function replace(mesh: Mesh, geometry: BufferGeometry) {
  mesh.geometry.dispose()
  mesh.geometry = geometry
}

// Draw the grip in screen space at its local endpoint. A cone would
// collapse into a dot when an axis points almost straight at the camera.
function grip(mesh: Mesh, finish: MeshBasicMaterial, centre: Vector3, size: number, arrow = false) {
  const shape = arrow
    ? new BufferGeometry().setFromPoints([
        new Vector3(-0.032, -0.04, 0),
        new Vector3(0.032, -0.04, 0),
        new Vector3(0, 0.052, 0),
      ])
    : new PlaneGeometry(size, size)
  const face = new Mesh(shape, finish.clone())
  face.position.copy(centre)
  face.material.color = finish.color
  finish.visible = false
  mesh.add(face)
  const direction = new Vector3()
  const rotation = new Quaternion()
  const normal = new Vector3(0, 0, 1)
  face.onBeforeRender = (_, __, camera) => {
    face.quaternion.copy(mesh.quaternion).invert().multiply(camera.quaternion)
    if (arrow) {
      direction
        .copy(face.position)
        .applyQuaternion(mesh.quaternion)
        .transformDirection(camera.matrixWorldInverse)
      face.quaternion.multiply(rotation.setFromAxisAngle(normal, Math.atan2(-direction.x, direction.y)))
    }
    face.updateMatrixWorld()
  }
}

export function styleHandles(controls: TransformControls, overlay: Scene) {
  const handles = controls.getHelper().children.find((node) => node instanceof TransformControlsGizmo)
  if (!handles) return
  // Discard stale depth from previous draws without clearing the portrait.
  overlay.onBeforeRender = (renderer) => renderer.clearDepth()

  const bounds = new Box3()
  const centre = new Vector3()
  for (const mode of ['translate', 'scale', 'rotate'] as const) {
    for (const mesh of handles.gizmo[mode].children) {
      if (!(mesh instanceof Mesh) || mesh.name.includes('E')) continue
      const axis = mesh.name
      const plane = axis.length === 2
      const hub = axis === 'XYZ'
      const ring = mode === 'rotate'
      bounds.setFromBufferAttribute(mesh.geometry.attributes.position).getCenter(centre)
      const negative = centre.x + centre.y + centre.z < 0
      // Flat, unlit colours stay consistent with the inspector regardless of
      // scene exposure. Three changes this colour for the active handle.
      const finish = new MeshBasicMaterial({
        color: hub ? 0xf3f4f6 : mesh.material.color,
        transparent: plane,
        opacity: plane ? 0.34 : 1,
        depthWrite: !plane,
        toneMapped: false,
      })
      mesh.material = finish
      if (ring) {
        replace(mesh, arc(axis))
        const rear = new Mesh(
          arc(axis, true),
          new MeshBasicMaterial({
            opacity: 0.43,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          }),
        )
        rear.material.color = finish.color
        mesh.add(rear)
      } else if (hub) {
        finish.depthTest = false
        finish.transparent = true
        if (mode === 'scale') grip(mesh, finish, centre, 0.068)
        else replace(mesh, new SphereGeometry(0.029, 24, 12))
      } else if (plane) {
        const pad = new PlaneGeometry(0.13, 0.13)
        finish.side = DoubleSide
        if (axis === 'YZ') pad.rotateY(quarterTurn)
        if (axis === 'XZ') pad.rotateX(quarterTurn)
        replace(mesh, pad.translate(centre.x, centre.y, centre.z))
      } else if (centre.length() < 0.4) {
        // Join both ends to the pivot, including the negative handle.
        replace(mesh, alongAxis(new CylinderGeometry(0.0055, 0.0055, 1.08, 8), axis))
      } else if (mode === 'scale') {
        grip(mesh, finish, centre, negative ? 0.048 : 0.058)
      } else {
        grip(mesh, finish, centre, 0, true)
      }
    }

    // Oversized factory pickers can steal hits from the adjacent axis. Keep
    // generous grab margins but follow each shaft at a consistent width.
    for (const mesh of handles.picker[mode].children) {
      if (!(mesh instanceof Mesh)) continue
      const axis = mesh.name
      if (axis.length === 1 && !axis.includes('E')) {
        if (mode === 'rotate') {
          const ring = new TorusGeometry(0.5, 0.061, 8, 64)
          if (axis === 'X') ring.rotateY(quarterTurn)
          if (axis === 'Y') ring.rotateX(quarterTurn)
          replace(mesh, ring)
        } else {
          bounds.setFromBufferAttribute(mesh.geometry.attributes.position).getCenter(centre)
          const sign = centre.x + centre.y + centre.z < 0 ? -1 : 1
          const shaft = new CylinderGeometry(0.055, 0.055, 0.565, 8)
          replace(mesh, alongAxis(shaft.translate(0, sign * 0.35, 0), axis))
        }
      } else if (axis === 'XYZ') {
        replace(mesh, new SphereGeometry(0.063, 16, 12))
        // A foreshortened shaft can intersect the pointer before it reaches
        // the hub. Prefer screen-plane move / uniform scale over that shaft.
        mesh.raycast = function (ray, hits) {
          const first = hits.length
          Mesh.prototype.raycast.call(this, ray, hits)
          for (let i = first; i < hits.length; ++i) hits[i].distance = 0
        }
      } else if (axis.length === 2) {
        bounds.setFromBufferAttribute(mesh.geometry.attributes.position).getCenter(centre)
        mesh.geometry
          .translate(-centre.x, -centre.y, -centre.z)
          .scale(0.79, 0.79, 0.79)
          .translate(centre.x, centre.y, centre.z)
      }
    }
  }
}
