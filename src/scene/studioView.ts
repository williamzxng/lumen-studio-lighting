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

  project(widthRatio = this.widthRatio) {
    this.widthRatio = widthRatio
    const w = this.controls.domElement!.clientWidth
    const h = this.controls.domElement!.clientHeight
    if (!w || !h) return
    const aspect = w / h,
      m = this.mix
    // Narrow panes already magnify the set in proportion to their width.
    // Once height limits the fit, use the extra width to push in gently.
    const extra = Math.max(0, Math.min(widthRatio, (aspect * 2.67) / 3.01) - 1)
    const fill = 1 - Math.exp(-2.5 * extra)
    const gain = (this.tallRig ? 0.05 : 0.18) * fill
    const perspective = Math.max(2.67, 3.01 / aspect) / (1 + gain)
    // In standard setups hold the tripod feet just above the floor hint.
    const lift = this.tallRig ? 0 : 0.8 * gain
    // The projection defines the home framing. OrbitControls keeps the
    // user's dolly distance, so resizing and resetting never compound zoom.
    const edge = lerp(perspective, 2.76 / Math.min(aspect, 1), m)
    this.camera.aspect = aspect
    this.camera.fov = T.MathUtils.radToDeg(2 * Math.atan(edge / lerp(11.15, 34, m)))
    if (m === 1) this.camera.clearViewOffset()
    else this.camera.setViewOffset(w, h, 0, (1 - m) * h * (0.146 / edge + lift / 2), w, h)
  }

  go(top: boolean, animate: boolean, restore = false) {
    const start = new T.Spherical().setFromVector3(
      this.camera.position.clone().sub(this.controls.target),
    )
    if (top && !this.top) this.resume.copy(this.flight?.end ?? start)
    const end = (top ? overhead : restore ? this.resume : home).clone()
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
    c.minDistance = lerp(4.6, 14, m)
    c.maxDistance = lerp(18, 59, m)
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
