import * as T from 'three'
import { cafe } from './model.ts'
import { decode } from './voxel.ts'
import { figure, prototype, Fall } from './rig.ts'
import { crowd } from './crowd.ts'
import { effects, preset } from './effects.ts'
import workerUrl from './foreman.vox?inline'
import walkerUrl from './passer.vox?inline'
import type { Clock, Simulation } from './sim.ts'

type Point = [number, number]
const clamp = T.MathUtils.clamp
function path(sim: Simulation, id: string, t: number) {
  const a = sim.route(id),
    { x, z, size } = sim.level.zone
  const sign = Math.sign(a.end - a.start),
    edge = x - (sign * size) / 2
  const exit = x + (sign * size) / 2
  const steps: [number, number, number][] = [[0, a.start, a.lane]]
  if (sim.bell && id === sim.level.bell.actor) {
    const turn = sim.level.bell.before
    steps.push(
      [turn - 1, edge - 0.03, a.lane],
      [turn + 25, edge - 0.15, -0.14],
      [turn + 38, edge - 0.15, -0.14],
    )
  }
  steps.push([a.enter, edge, a.lane], [a.leave, exit, a.lane], [a.leave + 130, a.end, a.lane])
  const i = steps.findIndex(([tick]) => tick > t)
  if (i < 0) return [[a.end, a.lane]] as Point[]
  const [start, sx, sz] = steps[i - 1],
    [end, ex, ez] = steps[i]
  const ratio = (t - start) / (end - start)
  const pos: Point = [sx + (ex - sx) * ratio, sz + (ez - sz) * ratio]
  const rest = steps.slice(i).map(([, x, z]) => [x, z] as Point)
  if (t < a.leave) rest.pop()
  return [pos, ...rest]
}

export function world(sim: Simulation, select: (id: string) => void) {
  const canvas = document.querySelector('canvas')!
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  let staticCalls = 0
  const camera = new T.OrthographicCamera(-8, 8, 6, -6, 0.1, 100)
  const sun = new T.DirectionalLight(0xfff4e2, 2.15)
  sun.position.set(-6, 12, 6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 35 })
  sun.shadow.normalBias = 0.016
  sun.shadow.bias = -0.00018
  sun.shadow.radius = 3
  scene.add(new T.HemisphereLight(0xe4eeff, 0xabb6d5, 1.79), sun)
  const grid = new T.GridHelper(120, 120, 0x384455, 0x384455)
  grid.position.y = -0.68
  grid.material.transparent = true
  grid.material.opacity = 0.38
  scene.add(grid)
  const shadow = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ opacity: 0.34 }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = -0.67
  shadow.receiveShadow = true
  scene.add(shadow)
  const { hatch, bell } = cafe(scene, sim.level)
  for (const item of scene.children) {
    if (item instanceof T.Mesh || item instanceof T.LineSegments) {
      item.onBeforeRender = () => {
        staticCalls++
      }
      item.onBeforeShadow = () => {
        staticCalls++
      }
    }
  }
  const { x, z } = sim.level.zone
  const worker = prototype(decode(workerUrl)),
    walker = prototype(decode(walkerUrl))
  const fx = effects(scene, x, z)
  const stress = crowd(scene, worker, walker)
  const quality = preset()
  let fall: Fall | undefined
  function release() {
    fall?.free()
    fall = undefined
    fx.clear()
    dirty = true
  }
  const people = sim.level.actors.map((a) => {
    const person = figure(a.target ? worker : walker)
    scene.add(person.group)
    return { ...person, id: a.id, line: document.getElementById('path' + a.id)! }
  })
  const keys = new Set<string>()
  let yaw = 0.49,
    pitch = 0.574,
    zoom = 1,
    cx = 0,
    cz = 0,
    scale = 60,
    dirty = true
  function reset() {
    yaw = 0.49
    pitch = 0.574
    zoom = 1
    cx = cz = 0
    dirty = true
  }
  function pan(u: number, v: number) {
    cx = clamp(cx + u * Math.cos(yaw) - v * Math.sin(yaw), -6, 6)
    cz = clamp(cz - u * Math.sin(yaw) - v * Math.cos(yaw), -4, 4)
    dirty = true
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(innerWidth, innerHeight, false)
    dirty = true
  }
  window.addEventListener('resize', resize)
  resize()
  let locked = false
  let drag: { x: number; y: number; ox: number; oy: number; button: number; moved: boolean } | undefined
  const ray = new T.Raycaster()
  function pick(ev: PointerEvent) {
    ray.setFromCamera(
      new T.Vector2((ev.clientX / innerWidth) * 2 - 1, 1 - (ev.clientY / innerHeight) * 2),
      camera,
    )
    for (const hit of ray.intersectObjects([bell, hatch, ...people.map((a) => a.group)])) {
      if (hit.object === bell) return 'BELL'
      if (hit.object === hatch) return 'DEVICE'
      const p = people.find((p) => hit.object.parent === p.group)
      if (p) return p.id
    }
    return ''
  }
  canvas.onpointerdown = (e) => {
    if (e.button > 1 || locked) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, button: e.button, moved: false }
  }
  canvas.onpointermove = (e) => {
    if (!drag) {
      canvas.style.cursor = pick(e) ? 'pointer' : 'grab'
      return
    }
    if (!drag.moved && Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) < 5) return
    drag.moved = true
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (drag.button === 1) pan(-dx / scale, dy / scale / Math.sin(pitch))
    else {
      yaw -= dx * 0.008
      pitch = clamp(pitch + dy * 0.006, Math.PI / 9, (Math.PI * 4) / 9)
    }
    dirty = true
    drag.x = e.clientX
    drag.y = e.clientY
    canvas.style.cursor = 'grabbing'
  }
  canvas.onpointercancel = () => {
    drag = undefined
  }
  canvas.onpointerup = (e) => {
    if (drag && !drag.moved && !drag.button && Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) < 5)
      select(pick(e))
    drag = undefined
    canvas.style.cursor = 'grab'
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    if (locked) return
    zoom = clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.55, 3)
    dirty = true
  }
  function project(px: number, py: number, pz: number) {
    const p = new T.Vector3(px, py, pz).project(camera)
    return [((p.x + 1) * innerWidth) / 2, ((1 - p.y) * innerHeight) / 2]
  }
  const placed: number[][] = []
  function label(id: string, px: number, py: number, pz: number) {
    const el = document.getElementById(id)!
    let [u, v] = project(px, py, pz)
    const narrow = innerWidth < 660
    const height = narrow ? 30 : 40
    if (id === 'DEVICE') v += height
    while (placed.some(([x, y]) => Math.abs(u - x) < (narrow ? 74 : 100) && Math.abs(v - y) < height)) {
      v -= height
    }
    placed.push([u, v])
    if (id === 'DEVICE') v -= height
    el.style.left = u + 'px'
    el.style.top = v + 'px'
  }
  let previous = '',
    lastTime = 0
  function stats() {
    let active = 0
    fall?.world.forEachActiveRigidBody(() => active++)
    return {
      actors: stress.root.visible ? 13 : people.filter((p) => p.group.visible).length,
      active,
      bodies: fall?.world.bodies.len() ?? 0,
      colliders: fall?.world.colliders.len() ?? 0,
      joints: fall?.world.impulseJoints.len() ?? 0,
      ...fx.stats(),
      pathMs: stress.root.visible ? stress.stats().pathMs : 0,
      branches: stress.root.visible ? stress.stats().branchActors : 0,
      calls: renderer.info.render.calls,
      staticCalls,
      triangles: renderer.info.render.triangles,
      width: canvas.width,
      height: canvas.height,
      ...renderer.info.memory,
    }
  }
  function render(
    s: Simulation,
    clock: Clock,
    vision: boolean,
    now: number,
    mode: 'play' | 'crowd' | 'branch' = 'play',
  ) {
    const testing = mode !== 'play'
    stress.root.visible = testing
    // Removing the light from the shadow list also invalidates the shadow shader.
    // Merely pausing shadow-map updates leaves the previous frame projected.
    sun.castShadow = renderer.shadowMap.enabled = quality.shadows
    shadow.visible = quality.shadows
    locked = !!clock.shot
    if (locked) drag = undefined
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    const key = (code: string) => Number(keys.has('Key' + code))
    if (keys.size && !clock.shot) pan((key('D') - key('A')) * dt * 5, (key('W') - key('S')) * dt * 5)
    const t = Math.max(0, s.last)
    const state = [
      testing ? t : Math.min(500, t),
      s.effect,
      s.bell,
      vision,
      clock.shot,
      mode,
      ...Object.values(quality),
    ].join()
    if (!testing && !dirty && previous === state) return
    previous = state
    dirty = false
    const shot = clock.shot,
      progress = shot ? 1 - shot / 2.8 : 0
    const w = innerWidth,
      h = innerHeight
    const k = shot
      ? T.MathUtils.smoothstep(progress, 0, 0.22) * (1 - T.MathUtils.smoothstep(progress, 0.82, 1))
      : 0
    const impact = shot ? Math.max(0, (progress - 0.235) * 1.04) : 0
    const shake = quality.shake && !quality.simple && impact ? Math.exp(-impact * 15) * 0.045 : 0
    scale = Math.min((w - 28) / 14.9, (h - 130) / 10.9) * zoom
    scale += (Math.min(w / 5, h / 3.85) - scale) * k
    const angle =
        yaw +
        Math.atan2(Math.sin(0.97 - progress * 0.58 - yaw), Math.cos(0.97 - progress * 0.58 - yaw)) * k,
      elevation = pitch + (0.42 + progress * 0.68 - pitch) * k
    const focus = new T.Vector3(
      cx + (x - cx) * k + shake * Math.sin(impact * 76),
      0.94 - 0.73 * k * T.MathUtils.smoothstep(progress, 0.27, 0.69) + shake * Math.cos(impact * 95),
      cz + (z - cz) * k,
    )
    const dir = new T.Vector3().setFromSphericalCoords(32, Math.PI / 2 - elevation, angle)
    camera.position.copy(focus).add(dir)
    camera.lookAt(focus)
    const margin = w < 650 ? 15 : 6
    Object.assign(camera, {
      left: -w / 2 / scale,
      right: w / 2 / scale,
      top: (h / 2 - margin) / scale,
      bottom: -(h / 2 + margin) / scale,
    })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const drop = s.effect === undefined ? 0 : shot ? T.MathUtils.smoothstep(progress, 0.216, 0.32) : 1
    hatch.position.y = -drop * 0.65
    bell.position.y = s.bell && t < 25 ? -0.1 * Math.sin((t / 25) * Math.PI) : 0
    if (testing) {
      people.forEach((p) => (p.group.visible = false))
      stress.upload()
    } else {
      placed.length = 0
      label('DEVICE', x, 0.13, z + 1.38)
      label('BELL', -0.66, 1.63, -0.88)
      const handing = !!shot && impact > 0 && !fall
      if (handing) fall = new Fall(x, z, s.level.zone.size)
      for (const person of people) {
        const { group, id, line } = person
        const dead = s.dead.has(id)
        const step = dead ? s.effect! : t
        const coords = path(s, id, step)
        const [[px, pz], next] = coords
        const dir = Math.sign(s.route(id).end - s.route(id).start)
        group.visible = !dead || !!shot
        if (!dead || !fall || handing) {
          const moving = !!next && (next[0] !== px || next[1] !== pz)
          person.pose(
            px,
            s.inside(id) || dead ? 0.11 : 0,
            pz,
            moving ? Math.atan2(next[0] - px, next[1] - pz) : (dir * Math.PI) / 2,
            step * 0.18,
            moving,
          )
          if (dead && handing) {
            const speed = (px - path(s, id, step - 1)[0][0]) * 60
            fall!.take(person, speed)
          }
        }
        if (!dead) label(id, px, 1.87, pz)
        document.getElementById(id)!.hidden = dead
        line.setAttribute(
          'd',
          vision && next && !dead
            ? 'M' + coords.map(([u, v]) => project(u, 0.145, v).join(',')).join(' L')
            : '',
        )
      }
      if (shot) fall?.advance(impact)
      else if (fall) {
        fall.free()
        fall = undefined
      }
      fx.play(s.dead.size ? (shot ? (impact > 0 ? impact * 1.78 : -1) : 2) : -1, quality)
    }
    staticCalls = 0
    renderer.render(scene, camera)
  }
  const poseSnapshot = () => people.map((p) => p.nodes.map((n) => n.matrixWorld.toArray()))
  return { reset, render, keys, stats, quality, release, stress, poseSnapshot }
}
