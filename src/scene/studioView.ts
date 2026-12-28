import * as T from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { clamp, studioHome, type Lamp } from '../lighting.ts'

const home = new T.Spherical().setFromVector3(
  new T.Vector3(...studioHome.position).sub(new T.Vector3(...studioHome.target)),
)
const overhead = new T.Spherical(34, Math.atan2(0.01, 34), 0)
const lerp = T.MathUtils.lerp

// Use one perspective camera throughout. Interpolate the frame height on
// the subject plane at the same rate as the dolly to avoid a zoom pulse.
export class StudioView {
  private camera: T.PerspectiveCamera
  private controls: OrbitControls
  private mix = 0
  private widthRatio = 1
  private tallRig = false
  private fitScale = 1
  private framedSpacing = 1
  private refitOnReturn?: () => T.Object3D[]
  private resume = home.clone()
  private flight?: { time: number; duration: number; start: T.Spherical; end: T.Spherical; from: number }
  top = false

  constructor(camera: T.PerspectiveCamera, controls: OrbitControls) {
    this.camera = camera
    this.controls = controls
    this.go(false, false)
  }

  // Reserve headroom for overhead rigs using the authored setup. Moving a
  // light or advancing a lesson must never move the observer camera.
  frameSetup(lights: Lamp[]) {
    const tall = lights.some((lamp) => lamp.height >= 2.7)
    if (tall === this.tallRig) return false
    this.tallRig = tall
    this.project()
    return true
  }

  // Keep a baseline for Top and Home. Individual light and camera edits
  // must not override a manual orbit or zoom.
  frameTripod(distance: number, outerLight = 0) {
    this.fitScale = Math.max(1, distance / 2.4, outerLight / 1.8)
  }

  private limitDolly() {
    this.controls.minDistance = lerp(4.6, 14, this.mix)
    // Leave room for a 5 m tripod at 400% even after spacing is reduced.
    this.controls.maxDistance = lerp(18, 59, this.mix) * 9
    this.camera.far = this.controls.maxDistance + 40
  }

  project(widthRatio = this.widthRatio) {
    this.widthRatio = widthRatio
    this.projectCamera(this.camera, this.mix)
  }

  private projectCamera(camera: T.PerspectiveCamera, m: number) {
    const w = this.controls.domElement!.clientWidth
    const h = this.controls.domElement!.clientHeight
    if (!w || !h) return
    const aspect = w / h
    // Narrow panes already magnify the set in proportion to their width.
    // Once height limits the fit, use the extra width to push in gently.
    const extra = Math.max(0, Math.min(this.widthRatio, (aspect * 2.67) / 3.01) - 1)
    const fill = 1 - Math.exp(-2.5 * extra)
    const gain = (this.tallRig ? 0.05 : 0.18) * fill
    const perspective = Math.max(2.67, 3.01 / aspect) / (1 + gain)
    // In standard setups hold the tripod feet just above the floor hint.
    const lift = this.tallRig ? 0 : 0.8 * gain
    // The projection defines the home framing. OrbitControls keeps the
    // user's dolly distance, so resizing and resetting never compound zoom.
    const edge = lerp(perspective, 2.76 / Math.min(aspect, 1), m)
    camera.aspect = aspect
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(edge / lerp(11.15, 34, m)))
    if (m === 1) camera.clearViewOffset()
    else camera.setViewOffset(w, h, 0, (1 - m) * h * (0.146 / edge + lift / 2), w, h)
  }

  // Follow the slider immediately without restarting a flight on each input.
  // Leave the observer alone after the last change, including during a drag.
  fitSpacing(spacing: number, objects: () => T.Object3D[]) {
    if (this.moving || spacing === this.framedSpacing) return
    this.framedSpacing = spacing
    if (this.top) this.refitOnReturn = objects
    const radius = this.fitRadius(objects(), this.camera, this.controls.target)
    this.go(this.top, false, false, radius)
  }

  // Project each piece separately so a tripod in front of the model
  // doesn't waste space to either side.
  private fitRadius(objects: T.Object3D[], camera: T.PerspectiveCamera, target: T.Vector3) {
    camera.updateMatrixWorld()
    const p = camera.projectionMatrix.elements
    const current = camera.position.distanceTo(target)
    const box = new T.Box3()
    const point = new T.Vector3()
    let radius = 0
    for (const object of objects) {
      box.setFromObject(object)
      if (box.isEmpty()) continue
      for (let i = 0; i < 8; i++) {
        const { x, y, z } = point
          .set(
            i & 1 ? box.max.x : box.min.x,
            i & 2 ? box.max.y : box.min.y,
            i & 4 ? box.max.z : box.min.z,
          )
          .applyMatrix4(camera.matrixWorldInverse)
        // Leave space for the angle switch, markers and bottom hint.
        const width = (Math.abs(x) * p[0]) / (0.82 + Math.sign(x) * p[8])
        const height = (Math.abs(y) * p[5]) / (0.78 + Math.sign(y) * p[9])
        radius = Math.max(radius, current + z + Math.max(width, height))
      }
    }
    return radius
  }

  go(top: boolean, animate: boolean, restore = false, fitRadius?: number) {
    const start = new T.Spherical().setFromVector3(
      this.camera.position.clone().sub(this.controls.target),
    )
    if (top && !this.top) {
      this.resume.copy(this.flight?.end ?? start)
      this.refitOnReturn = undefined
    }
    const end = (top ? overhead : restore ? this.resume : home).clone()
    if (!restore || top) end.radius *= this.fitScale
    else if (this.top && this.refitOnReturn) {
      // Compute the final 3D framing before leaving Top so the return
      // glides to the right distance without a second zoom at the end.
      const target = new T.Vector3(...studioHome.target)
      const camera = new T.PerspectiveCamera()
      camera.position.setFromSpherical(end).add(target)
      camera.lookAt(target)
      this.projectCamera(camera, 0)
      end.radius = this.fitRadius(this.refitOnReturn(), camera, target)
      this.refitOnReturn = undefined
    }
    if (fitRadius !== undefined) {
      end.radius = fitRadius
      end.theta = start.theta
      end.phi = start.phi
    }
    const delta = end.theta - start.theta
    end.theta = start.theta + Math.atan2(Math.sin(delta), Math.cos(delta))
    // Explicit resets go straight home, even from overhead. Switching
    // views or dragging out of Top gets a little longer for the full arc.
    const duration = top !== this.top && (top || restore) ? 300 : 150
    const atTarget =
      this.mix === Number(top) &&
      Math.abs(start.radius - end.radius) < 1e-6 &&
      Math.abs(start.phi - end.phi) < 1e-6 &&
      Math.abs(start.theta - end.theta) < 1e-6
    this.top = top
    this.controls.enableRotate = false
    this.controls.enableZoom = false
    this.flight = { start, end, from: this.mix, time: performance.now(), duration }
    if (!animate || atTarget) this.advance(Infinity)
  }

  rotate(dx: number, dy: number) {
    const unit = (2 * Math.PI * this.controls.rotateSpeed) / this.controls.domElement!.clientHeight
    if (this.flight) {
      const { end } = this.flight
      end.theta -= unit * dx
      end.phi = clamp(end.phi - unit * dy, 0.04, this.controls.maxPolarAngle)
    } else {
      if (dx) this.controls.rotateLeft(unit * dx)
      if (dy) this.controls.rotateUp(unit * dy)
    }
  }

  advance(now: number) {
    if (!this.flight) return false
    const { start, end, time, duration, from } = this.flight
    // Cubic easing starts moving sooner while still stopping gently.
    const t = T.MathUtils.smoothstep(now - time, 0, duration)
    const m = (this.mix = lerp(from, Number(this.top), t))
    const c = this.controls
    this.limitDolly()
    c.target.fromArray(studioHome.target).multiplyScalar(1 - m)
    this.camera.position
      .setFromSphericalCoords(
        lerp(start.radius, end.radius, t),
        lerp(start.phi, end.phi, t),
        lerp(start.theta, end.theta, t),
      )
      .add(c.target)
    this.project()
    c.update()
    if (t === 1) {
      this.flight = undefined
      c.enableRotate = !this.top
      c.enableZoom = true
    }
    return true
  }
  get moving() {
    return !!this.flight
  }
}
