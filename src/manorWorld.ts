import * as T from 'three'
import { buildManorScene } from './manorModel.ts'
import { createManorEffects } from './manorEffects.ts'
import { animateDeath } from './blockDeath.ts'
import { createPrimitiveVisuals, type DynamicPickable } from './primitiveVisuals.ts'
import { decode } from './voxel.ts'
import { figure, prototype, attachAccessories } from './rig.ts'
import { preset } from './effects.ts'
import { fmtSec, HZ, type BlockClock } from './simCore.ts'
import type { ManorSimulation, ManorLevel } from './manorSim.ts'
import type {
  GameModel,
  GamePlan,
  DeviceId,
  Vec3,
  FloorColliderBox,
  ViewLayerMode,
} from './simInterface.ts'
import workerUrl from './foreman.vox?inline'
import walkerUrl from './passer.vox?inline'
import officeUrl from './office.vox?inline'
import deliveryUrl from './delivery.vox?inline'
import policeUrl from './police.vox?inline'
import womanUrl from './woman.vox?inline'

import mayorUrl from './mayor.vox?inline'
import tycoonUrl from './tycoon.vox?inline'
import cleanerUrl from './cleaner.vox?inline'
import waiterUrl from './waiter.vox?inline'

const { clamp, lerp, smoothstep: smooth } = T.MathUtils
const palette = {
  就绪: 0xffbe3b,
  草稿: 0x4be3ff,
  已预约: 0x4be3ff,
  准备中: 0xff5c38,
  生效中: 0xff5c38,
  冷却中: 0x6c8eb5,
  已消耗: 0x6c7684,
}
function deviceState(
  s: ManorSimulation,
  id: DeviceId,
  draft: readonly GamePlan[] | null,
): keyof typeof palette {
  const d = s.devices.get(id)!
  if (d.preparingUntil !== undefined) return '准备中'

  const end = d.activeUntil
  if (end >= 0 && s.last <= end) return '生效中'
  if (d.used) return '已消耗'
  if (s.next < d.cooldownUntil) return '冷却中'
  if (draft) {
    const plan = draft.find((p) => p.device === id)
    if (plan) return plan.keep !== undefined ? '已预约' : '草稿'
  } else if (s.queue.some((o) => o.device === id)) return '已预约'
  return '就绪'
}

function collisionBoxes(level: ManorLevel) {
  const boxes: FloorColliderBox[] = [{ x: 0, y: -0.2, z: 0, hx: 34, hy: 0.2, hz: 34 }]
  for (const b of level.blockers) {
    if (
      !/^(SLAB_|CTRL_|WEST_|REST_)/.test(b.id) &&
      !['EAST', 'NORTH', 'ENTRY_W', 'ENTRY_E'].includes(b.id)
    )
      continue
    const bottom = b.minY ?? 0
    const top = b.maxY ?? 8
    boxes.push({
      x: (b.minX + b.maxX) / 2,
      y: (bottom + top) / 2,
      z: (b.minZ + b.maxZ) / 2,
      hx: (b.maxX - b.minX) / 2,
      hy: (top - bottom) / 2,
      hz: (b.maxZ - b.minZ) / 2,
    })
  }
  return boxes
}
function indoors([x, y, z]: Vec3) {
  if (y >= 4.2 && Math.abs(x) <= 8 && z >= 1.5) return false
  if (x >= -22 && x <= -15.5 && z >= -12.6 && z <= -7.4) return true
  return Math.abs(x) <= 16 && z >= -26 && z < 2
}
export function createManorWorld(sim: ManorSimulation, onSelect: (id: string) => void) {
  const canvas = document.querySelector('canvas')!
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-32, 32, 32, -32, 0.1, 240)
  const moon = new T.DirectionalLight(0xb4ceff, 2.14)
  moon.shadow.mapSize.set(2048, 2048)
  Object.assign(moon.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 106 })
  moon.shadow.bias = -0.00017
  moon.shadow.normalBias = 0.025
  moon.shadow.radius = 2.3
  const lamps = [
    new T.PointLight(0xffaf54, 116, 18),
    new T.PointLight(0x46dfff, 34, 9),
    new T.PointLight(0xff883b, 32, 9),
    new T.PointLight(0xffbc65, 38, 11),
  ]
  lamps[1].position.set(0, 2.6, 11)
  lamps[2].position.set(-14.5, 2.5, 13.5)
  lamps[3].position.set(9, 3, -8)
  scene.add(moon, moon.target, new T.HemisphereLight(0xd5e2ff, 0xc28f76, 1.13), ...lamps)
  const props = buildManorScene(scene, sim.level)
  const { pickables } = props.halos
  const primitives = createPrimitiveVisuals(scene)
  let dynamicPickables: DynamicPickable[] = primitives.rebuild(sim)
  function syncPrimitives(s: ManorSimulation) {
    dynamicPickables = primitives.rebuild(s)
  }
  let staticCalls = 0
  const countPass = () => {
    staticCalls++
  }
  for (const m of props.staticMeshes) m.onBeforeRender = m.onBeforeShadow = countPass
  const prototypes: Record<GameModel, ReturnType<typeof prototype>> = {
    foreman: prototype(decode(workerUrl)),
    passer: prototype(decode(walkerUrl)),
    office: prototype(decode(officeUrl)),
    delivery: prototype(decode(deliveryUrl)),
    police: prototype(decode(policeUrl)),
    woman: prototype(decode(womanUrl)),
    mayor: prototype(decode(mayorUrl)),
    tycoon: prototype(decode(tycoonUrl)),
    cleaner: prototype(decode(cleanerUrl)),
    waiter: prototype(decode(waiterUrl)),
  }
  const people = sim.actorList.map((a) => {
    const fig = figure(prototypes[a.modelType])
    attachAccessories(fig, a.def.role || a.modelType)
    // The simulation uses the job name "security", the rig calls the cap and shades "guard".
    if (a.def.role === 'security' && !fig.accessories.length) attachAccessories(fig, 'guard')
    scene.add(fig.group)
    return { ...fig, id: a.def.id, modelType: a.modelType }
  })
  const colliders = collisionBoxes(sim.level),
    quality = preset(),
    fx = createManorEffects(scene)
  const deaths = new Map<string, ReturnType<typeof animateDeath>>()
  const keys = new Set<string>()
  let viewMode: ViewLayerMode = 'auto',
    effectiveView: Exclude<ViewLayerMode, 'auto'> = 'exterior'
  let yaw = 0.32,
    pitch = 0.61,
    cx = 0,
    cz = 0,
    zoom = 0.6,
    scale = 15
  let lastTime = 0,
    shotTime = 0,
    locked = false,
    followId: string | null = null,
    smokeTick = -1,
    fireworkTick = -1
  function resetCamera() {
    yaw = 0.32
    pitch = 0.61
    cx = cz = 0
    zoom = 0.6
    viewMode = 'auto'
    followId = null
  }
  function setZoom(z: number) {
    if (!locked && Number.isFinite(z)) zoom = clamp(z, 0.35, 3.2)
  }
  function setViewMode(mode: ViewLayerMode) {
    if (!locked) viewMode = mode
  }
  function setFollow(id: string | null) {
    followId = id
    if (id && viewMode === 'auto') setZoom(Math.max(zoom, 1.2))
  }
  const getFollow = () => followId
  function release() {
    deaths.forEach((d) => d.free())
    deaths.clear()
    fx.clear()
    shotTime = lastTime = 0
    smokeTick = fireworkTick = -1
    hoveredTag = ''
    inside = locked = false
    drag = undefined
    keys.clear()
  }
  function pan(u: number, v: number) {
    followId = null
    cx = clamp(cx + u * Math.cos(yaw) - v * Math.sin(yaw), -32, 32)
    cz = clamp(cz - u * Math.sin(yaw) - v * Math.cos(yaw), -32, 32)
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    renderer.setSize(innerWidth, innerHeight, false)
  }
  window.addEventListener('resize', resize)
  resize()

  let drag: { x: number; y: number; ox: number; oy: number; button: number; moved: boolean } | undefined
  const ray = new T.Raycaster()

  const pointer = new T.Vector2()
  let inside = false

  const centers = new T.Vector3()
  const pointerRay = (x: number, y: number) => {
    ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
  }

  function pickDevice() {
    let best = Infinity,
      id = ''
    for (const p of pickables) {
      if (!p.halo.visible || !ray.intersectObject(p.hit, false).length) continue
      const distance = ray.ray.distanceSqToPoint(p.halo.getWorldPosition(centers))
      if (distance < best) {
        best = distance
        id = p.id
      }
    }
    for (const p of dynamicPickables) {
      if (!p.halo.visible || !ray.intersectObject(p.hit, false).length) continue
      const distance = ray.ray.distanceSqToPoint(p.halo.getWorldPosition(centers))
      if (distance < best) {
        best = distance
        id = p.id
      }
    }
    return id
  }
  function pickActor(livingOnly: boolean) {
    let nearest = Infinity,
      id = ''
    for (const p of people) {
      if (!p.group.visible || (livingOnly && deaths.has(p.id))) continue
      p.group.updateMatrixWorld()
      const hit = ray.intersectObject(p.group, true)[0]
      if (hit && hit.distance < nearest) {
        nearest = hit.distance
        id = p.id
      }
    }
    return id
  }
  function pick(ev: PointerEvent) {
    pointerRay(ev.clientX, ev.clientY)
    return pickDevice() || pickActor(false)
  }
  let hoveredTag = ''
  function setHoveredTag(id: string) {
    hoveredTag = id
  }
  let px = 0,
    py = 0
  canvas.onpointerleave = () => {
    inside = false
  }
  window.addEventListener('blur', () => {
    inside = false
    hoveredTag = ''
    drag = undefined
  })

  function positionHint(el: HTMLElement, x: number, y: number) {
    const w = el.offsetWidth,
      h = el.offsetHeight
    el.style.left = clamp(x + w + 26 > innerWidth ? x - w - 18 : x + 18, 8, innerWidth - w - 8) + 'px'
    el.style.top = clamp(y - h - 16, 8, innerHeight - h - 8) + 'px'
  }

  function updateHalos(
    s: ManorSimulation,
    vision: boolean,
    now: number,
    draft: readonly GamePlan[] | null,
    tip: HTMLElement,
    clueBubble?: HTMLElement,
  ) {
    for (const p of pickables) {
      p.halo.visible =
        !locked &&
        (p.id === 'TERRACE_RAIL'
          ? effectiveView !== '1f'
          : p.floor === 0 || effectiveView === '2f' || (p.floor === 1 && effectiveView === '1f'))
      p.halo.updateMatrixWorld()
    }
    for (const p of dynamicPickables) {
      const f = s.devices.get(p.id)?.def.floor ?? 0
      p.halo.visible =
        !locked && (f === 0 || effectiveView === '2f' || (f === 1 && effectiveView === '1f'))
      p.halo.updateMatrixWorld()
    }
    const canHover = !drag && !locked && !s.rank
    let hovered = '',
      hoveredActor = ''
    if (canHover && inside) {
      pointerRay(px, py)
      hovered = pickDevice()
      if (!hovered && vision) hoveredActor = pickActor(true)
    } else if (canHover && vision && hoveredTag) {
      const p = people.find((p) => p.id === hoveredTag)
      if (p?.group.visible && !deaths.has(p.id)) hoveredActor = p.id
    }
    if (!drag) canvas.style.cursor = hovered || hoveredActor ? 'pointer' : 'grab'
    if (clueBubble) {
      const clue = hoveredActor && s.getOpportunityClue('actor', hoveredActor)
      clueBubble.hidden = !clue
      if (clue) {
        const a = s.actors.get(hoveredActor)!
        if (clueBubble.dataset.target !== hoveredActor || clueBubble.children[1].textContent !== clue) {
          clueBubble.dataset.target = hoveredActor
          clueBubble.children[0].textContent = a.def.name
          clueBubble.children[1].textContent = clue
        }
        const [x, y, z] = a.pos
        if (inside) positionHint(clueBubble, px, py)
        else positionHint(clueBubble, ...project(x, y + 2.06, z))
      } else if (clueBubble.dataset.target) delete clueBubble.dataset.target
    }
    tip.hidden = !hovered
    const deviceClue = vision && hovered ? s.getOpportunityClue('device', hovered) : ''
    const line = tip.children[3]
    const clueText = deviceClue ? '💡 线索：' + deviceClue : ''
    if (line && line.textContent !== clueText) {
      line.textContent = clueText
      if (deviceClue) tip.dataset.clue = '1'
      else delete tip.dataset.clue
    }
    const showTip = (id: string, state: keyof typeof palette) => {
      const d = s.devices.get(id)?.def
      if (!d) return
      if (tip.dataset.device !== id || tip.dataset.state !== state) {
        tip.dataset.device = id
        tip.dataset.state = state
        tip.children[0].textContent = d.name
        tip.children[1].textContent = `${state} · 准备 ${fmtSec(d.prepare)} 秒`
        tip.children[2].textContent = d.description
        tip.style.borderColor = '#' + palette[state].toString(16)
      }
      positionHint(tip, px, py)
    }
    for (const p of pickables) {
      const id = p.id,
        state = deviceState(s, id, draft),
        hot = id === hovered
      p.state = state
      p.pulse = 0.5 + 0.5 * Math.sin(now * 0.00285)
      p.tint.setHex(palette[state])
      if (hot) p.tint.lerp(white, 0.4)
      p.opacity = hot ? 1 : state === '已消耗' ? 0.18 : (vision ? 0.85 : 0.68) + 0.14 * p.pulse
      if (hot) showTip(id, state)
    }
    for (const p of dynamicPickables) {
      if (!s.devices.has(p.id)) continue
      const state = deviceState(s, p.id, draft),
        hot = p.id === hovered
      p.state = state
      p.ring.material.color.setHex(palette[state])
      if (hot) p.ring.material.color.lerp(white, 0.4)
      p.ring.material.opacity = hot ? 1 : state === '已消耗' ? 0.2 : 0.84
      if (hot) showTip(p.id, state)
    }
  }
  const white = new T.Color(0xffffff)

  let clickInterceptor: ((ev: PointerEvent, worldPos: Vec3 | null, pickedId: string) => boolean) | null =
    null
  let hoverInterceptor: ((ev: PointerEvent, worldPos: Vec3 | null) => void) | null = null
  const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  const hitGround = new T.Vector3()
  function raycastGround(clientX: number, clientY: number, planeY = 0): Vec3 | null {
    pointerRay(clientX, clientY)
    groundPlane.constant = -planeY
    if (!ray.ray.intersectPlane(groundPlane, hitGround)) return null
    return [hitGround.x, planeY, hitGround.z]
  }
  function setClickInterceptor(
    fn: ((ev: PointerEvent, worldPos: Vec3 | null, pickedId: string) => boolean) | null,
  ) {
    clickInterceptor = fn
  }
  function setHoverInterceptor(fn: ((ev: PointerEvent, worldPos: Vec3 | null) => void) | null) {
    hoverInterceptor = fn
  }

  canvas.onpointerdown = (e) => {
    if (e.button > 1 || locked) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, button: e.button, moved: false }
  }
  canvas.onpointermove = (e) => {
    if (!drag) {
      inside = e.pointerType !== 'touch'
      hoveredTag = ''
      px = e.clientX
      py = e.clientY
      if (hoverInterceptor) hoverInterceptor(e, raycastGround(e.clientX, e.clientY))
      return
    }
    if (!drag.moved && Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) < 5) return
    drag.moved = true
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (drag.button === 1) pan(-dx / scale, dy / scale / Math.sin(pitch))
    else {
      yaw -= dx * 0.008
      pitch = clamp(pitch + dy * 0.006, Math.PI / 9, (Math.PI * 4) / 9)
    }
    drag.x = e.clientX
    drag.y = e.clientY
    canvas.style.cursor = 'grabbing'
  }
  canvas.onpointercancel = () => {
    drag = undefined
    inside = false
  }
  canvas.onpointerup = (e) => {
    if (
      drag &&
      !drag.moved &&
      !drag.button &&
      Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) < 5
    ) {
      inside = false
      const picked = pick(e)
      const handled = clickInterceptor?.(e, raycastGround(e.clientX, e.clientY), picked)
      if (!handled) onSelect(picked)
    }
    drag = undefined
    canvas.style.cursor = 'grab'
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    if (locked) return
    setZoom(zoom * Math.exp(-e.deltaY * 0.001))
  }

  function project(px: number, py: number, pz: number): [number, number] {
    const p = new T.Vector3(px, py, pz).project(camera)
    return [((p.x + 1) * innerWidth) / 2, ((1 - p.y) * innerHeight) / 2]
  }

  const focus = new T.Vector3(),
    direction = new T.Vector3(),
    tracked = new T.Vector3(),
    ember = new T.Vector3()
  // Close-ups interpolate from the player camera without writing to it. A skip
  // and a normal ending therefore restore the same pan, orbit, zoom and layer.
  function direct(s: ManorSimulation, clock: BlockClock, dt: number, elapsed: number) {
    const shot = clock.activeShot,
      kind = shot?.deathType
    const target = followId ? s.actors.get(followId) : null
    if (!locked) {
      if (target && !target.death) {
        cx = lerp(cx, target.pos[0], Math.min(1, dt * 9))
        cz = lerp(cz, target.pos[2], Math.min(1, dt * 9))
      } else followId = null
      if (keys.size) {
        const axis = (key: string) => Number(keys.has('Key' + key)) * dt * 14
        pan(axis('D') - axis('A'), axis('W') - axis('S'))
      }
    }
    const auto = zoom >= 0.72 ? '2f' : 'exterior'
    effectiveView = viewMode === 'auto' ? auto : viewMode
    if (shot)
      effectiveView = indoors(shot.pos)
        ? kind === 'fall_smash' || shot.pos[1] >= 3
          ? '2f'
          : '1f'
        : 'exterior'
    const w = innerWidth,
      h = innerHeight
    const k = shot ? smooth(elapsed, 0, 0.38) * (1 - smooth(elapsed, 2.38, 2.8)) : 0
    const interior = effectiveView !== 'exterior'
    const baseScale = Math.min((w - 24) / 49, Math.max(5, (h - 245) / 29.5)) * zoom
    const centerHall = !followId && interior ? smooth(zoom, 0.64, 1.24) : 0
    focus.set(cx, target && !target.death ? target.pos[1] + 1 : 1.65, cz - 12 * centerHall)
    scale = baseScale
    let angle = yaw,
      elevation = pitch,
      nearClip = 102.5
    if (shot) {
      const fall = kind === 'fall_smash',
        electric = kind === 'electrocute',
        chandelier = kind === 'crush' && indoors(shot.pos)
      const victim = people.find((p) => p.id === shot.victims[0])!
      tracked.fromArray(shot.pos)
      tracked.y += 0.93
      let azimuth = 0.46,
        tilt = 0.46,
        span = 4.4
      if (fall) {
        victim.nodes[0].getWorldPosition(tracked)
        tracked.y += 0.34
        const down = smooth(elapsed, 0.89, 2.14)
        if (shot.pos[2] > 0) {
          // Follow the descent while keeping the guest below in the same shot.
          const below = s.actors.get(shot.victims[1])
          if (below) {
            tracked.y = lerp(tracked.y, below.pos[1] + 0.85, 0.43)
            tracked.z = lerp(tracked.z, below.pos[2], 0.43)
          }
          azimuth = 0.52
          tilt = 0.46 + 0.34 * down
          span = 8.6 - 2.4 * down
        } else {
          azimuth = -0.53
          tilt = 0.61 + 0.38 * down
          span = 6.3 - 2 * down
        }
      } else if (kind === 'decapitate') {
        azimuth = 1.92
        tilt = 0.46
        tracked.x += smooth(elapsed, 0.52, 2.2) * 0.78
        tracked.z += smooth(elapsed, 0.52, 2.2)
      } else if (kind === 'bisect') {
        azimuth = -0.36
        tilt = 0.69
        tracked.x -= smooth(elapsed, 0.46, 1.6) * 1.12
        span = 5.2
      } else if (kind === 'drown') {
        const bowl = s.actors.get(shot.victims[0])?.death?.sourcePos
        const follow = smooth(elapsed, 0.35, 1.35)
        if (bowl) {
          tracked.x = lerp(shot.pos[0], bowl[0] + 0.25, follow)
          tracked.y = lerp(0.85, bowl[1] + 0.14, follow)
          tracked.z = lerp(shot.pos[2], bowl[2], follow)
        }
        azimuth = 0.44
        tilt = 0.62
        span = 4.35 - 0.65 * follow
      } else if (electric) {
        if (!indoors(shot.pos)) azimuth = 0.05
        span = 3.77
        tilt = 0.38 + 0.36 * smooth(elapsed, 1.6, 2.5)
        victim.nodes[1].getWorldPosition(tracked)
        tracked.y += 0.22
      } else if (kind === 'explode') {
        azimuth = 1.52
        tilt = 0.54
        span = 6.38 + 4 * smooth(elapsed, 0.53, 1.83)
        tracked.y += 2.48 * smooth(elapsed, 0.54, 1.55)
      } else if (chandelier) {
        span = 8.55 - 3.3 * smooth(elapsed, 0.48, 1.28)
        tracked.y += 2.7 * (1 - smooth(elapsed, 0.24, 0.78))
        tilt = 0.32 + 0.42 * smooth(elapsed, 0.65, 2.38)
      }
      // Keep enough foreground depth for wide 1F/patio Kill-Cam shots without clipping the floor.
      nearClip = Math.min(103.5, 110 - Math.max(6.5, span * 1.25))
      const orbit = azimuth - (0.23 * elapsed) / 2.8 - yaw
      angle += Math.atan2(Math.sin(orbit), Math.cos(orbit)) * k
      elevation = lerp(pitch, tilt, k)
      scale = lerp(baseScale, Math.min(w / (span * 1.32), h / span), k)
      focus.lerp(tracked, k)
      const impact = elapsed - (fall ? 1.98 : 0.55)
      if (quality.shake && !quality.simple && impact > 0)
        focus.x += 0.054 * Math.sin(impact * 73) * Math.exp(-impact * 8)
    }
    camera.position
      .copy(focus)
      .add(direction.setFromSphericalCoords(110, Math.PI / 2 - elevation, angle))
    camera.lookAt(focus)
    const shift = (w < 660 ? 15 : 59) * (1 - k)
    Object.assign(camera, {
      near: lerp(0.1, nearClip, k),
      left: -w / 2 / scale,
      right: w / 2 / scale,
      top: (h / 2 - shift) / scale,
      bottom: -(h / 2 + shift) / scale,
    })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    moon.target.position.set(focus.x, 0, focus.z)
    moon.position.set(focus.x - 23, 38, focus.z + 18)
    const walls = props.exteriorWalls
    props.roofGroup.visible = !interior
    walls.south.visible = !interior || Math.cos(angle) <= -0.25
    walls.north.visible = !interior || Math.cos(angle) >= 0.25
    walls.east.visible = !interior || Math.sin(angle) <= 0.25
    walls.west.visible = !interior || Math.sin(angle) >= -0.25
    props.floor1Group.visible = interior
    props.floor2Group.visible = effectiveView === '2f'
    props.terraceGroup.visible = effectiveView !== '1f'
    for (const p of people) {
      const a = s.actors.get(p.id)!
      p.group.visible = interior ? effectiveView === '2f' || a.pos[1] < 3 || !!a.death : !indoors(a.pos)
    }
  }

  function advanceFireworks(through: number) {
    // A skipped frame only needs the last 1.5 s of sparks, plus the ascent of that shell.
    fireworkTick = Math.max(fireworkTick, through - 2 * HZ)
    while (fireworkTick < through) {
      fx.step(0, 1 / HZ)
      const t = ++fireworkTick
      const shell = Math.floor(t / 36)
      const age = t % 36
      const x = 21 + ((5 * shell + 2) % 8)
      const y = 10.5 + ((7 * shell + 3) % 11) / 2
      const z = 10 + ((3 * shell + 4) % 7)
      if (age === 32) fx.fireworkBurst(x, y, z, quality)
      else if (age < 32) {
        const f = age / 32
        fx.fireworkTrail(
          lerp(shell % 2 ? 26.4 : 24.8, x, f),
          lerp(1.5, y, f * (1.3 - 0.3 * f)),
          lerp(13.8, z, f),
          quality,
        )
      }
    }
  }

  function render(
    s: ManorSimulation,
    clock: BlockClock,
    vision: boolean,
    now: number,
    svg: SVGSVGElement,
    tagRoot: HTMLElement,
    draft: readonly GamePlan[],
    tip: HTMLElement,
    clueBubble?: HTMLElement,
  ) {
    const dt = lastTime ? clamp((now - lastTime) / 1000, 0, 0.25) : 1 / 60
    lastTime = now
    const shot = clock.activeShot
    locked = !!shot
    if (locked) {
      drag = undefined
      inside = false
      hoveredTag = ''
    }
    const elapsed = shot ? 2.8 - clock.shot : 0,
      kind = shot?.deathType
    const impact = Math.max(0, elapsed - (kind === 'fall_smash' ? 0.44 : kind === 'drown' ? 0.22 : 0.54))
    const age =
      impact *
        (kind === 'fall_smash'
          ? 0.68
          : kind === 'electrocute'
            ? 1.06
            : kind === 'drown'
              ? 0.96
              : kind === 'crush'
                ? 0.8
                : 0.34) +
      Math.max(0, impact - 1.12) * 0.65
    const delta = clock.paused ? 0 : shot ? Math.max(0, age - shotTime) : dt * clock.speed
    shotTime = age
    const tick = Math.max(0, s.last)
    const phase = s.activePhase
    const fireworks = phase?.id === 'FIREWORKS' && quality.particles && !clock.paused && (!s.rank || !!shot)
    if (fireworks) {
      // A winning shot freezes the simulation tick. Continue the show on its presentation clock.
      const extra = s.rank && shot ? Math.floor(elapsed * HZ) : 0
      advanceFireworks(tick - phase.startedAt + extra)
    }
    for (const p of people) {
      if (deaths.has(p.id)) continue
      const st = s.actors.get(p.id)!
      p.pose(...st.pos, st.yaw, tick * (st.moving ? 0.19 : 0.083), st.moving, st.activity)
      if (st.activity === 'smoke' && quality.particles && tick - smokeTick >= 6) {
        fx.cigar(p.nodes[2].localToWorld(ember.set(0.06, 0.075, 0.48)))
        smokeTick = tick
      }
      if (st.death) {
        const { type, impulse, sourcePos } = st.death
        let launch = impulse
        if (type === 'decapitate') launch = [1.5, 2.3, 1.9]
        if (type === 'fall_smash' && st.pos[2] > 0 && impulse) {
          // The loosened stone rail tips outward under the leaning guest before giving way,
          // dropping him straight onto the mayor watching fireworks on the carpet below.
          const push = shot?.tick === st.death.tick ? smooth(elapsed, 0.06, 0.28) : 1
          p.group.position.z = lerp(st.pos[2], 6.68, push)
          p.nodes[0].rotation.x += 0.45 * push
          if (push < 1) continue
          launch = [impulse[0], 0.55, 0.36]
        }
        // The collision slabs extend 10 cm above the visible floor. Bind feet on their
        // surface so Rapier does not add a penetration impulse to the scripted launch.
        if (type === 'fall_smash') {
          const [x, , z] = st.pos
          const slab = s.level.blockers.find(
            (b) => b.id.startsWith('SLAB_') && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ,
          )
          if (slab?.maxY !== undefined) p.group.position.y = slab.maxY
        }
        deaths.set(
          p.id,
          animateDeath(scene, p, type, fx, quality, {
            vel: st.vel,
            impulse: launch,
            sourcePos,
            colliders,
            floorY: 0,
          }),
        )
      }
    }
    for (let remaining = delta; remaining > 0; remaining -= 1 / 60) {
      const step = Math.min(remaining, 1 / 60)
      for (const [id, death] of deaths) {
        // The two events share a game tick. Let the guest below react at impact.
        if (shot?.deathType === 'fall_smash' && shot.pos[2] > 0 && shot.victims[1] === id && age - remaining < 0.94)
          continue
        death.advance(step)
      }
      fx.step(step, fireworks ? 0 : step)
    }
    direct(s, clock, dt, elapsed)
    props.sync(s, now / 1000, shot, elapsed, quality.simple, vision)
    if (dynamicPickables.length || s.surfaces.length || s.noiseWaves.length) primitives.sync(s, now)
    fx.draw(quality, props.terraceGroup.visible)
    moon.castShadow = renderer.shadowMap.enabled = quality.shadows
    for (let i = 1; i < lamps.length; i++) lamps[i].visible = !quality.simple
    lamps[0].position.copy(props.chandelier.position)
    lamps[0].intensity = 116 * (s.faults.has('MAIN_BREAKER') ? 0.3 : 1)
    if (shot?.deathType === 'explode') {
      lamps[2].intensity =
        32 + (quality.simple ? 40 : 240) * smooth(elapsed, 0.48, 0.61) * (1 - smooth(elapsed, 0.61, 1.3))
    } else lamps[2].intensity = 32
    updateHalos(s, vision, now, clock.paused ? draft : null, tip, clueBubble)
    props.halos.draw()
    if (!locked) renderOverlay(s, vision, svg, tagRoot)
    staticCalls = 0
    renderer.render(scene, camera)
  }

  function renderOverlay(s: ManorSimulation, vision: boolean, svg: SVGSVGElement, root: HTMLElement) {
    const anchors = new Map<string, [number, number]>([
      ...pickables
        .filter((p) => p.halo.visible)
        .map((p): [string, [number, number]] => [p.id, project(...p.halo.position.toArray())]),
      ...dynamicPickables
        .filter((p) => p.halo.visible)
        .map((p): [string, [number, number]] => [p.id, project(...p.halo.position.toArray())]),
    ])
    const paths: string[] = [],
      links: string[] = []
    const taken = [...anchors.values()]
    if (vision)
      for (const link of s.level.links) {
        const a = anchors.get(link.from),
          b = anchors.get(link.to)
        if (!a || !b) continue
        const x = (a[0] + b[0]) / 2,
          y = (a[1] + b[1]) / 2 - 22
        links.push(
          `<path d="M${a} Q${x} ${y - 22} ${b}" stroke="#7aeaff" stroke-width="1.9" stroke-dasharray="5 4" fill="none"/>`,
        )
        if (
          innerWidth > 660 &&
          scale > 11 &&
          !taken.some(([u, v]) => Math.abs(u - x) < 50 && Math.abs(v - y) < 22)
        ) {
          taken.push([x, y])
          const tw = Math.max(66, link.label.length * 11 + 14)
          links.push(
            `<g class="link-caption" transform="translate(${x} ${y})"><rect x="${-tw / 2}" y="-10" width="${tw}" height="20" rx="8" fill="#0b1728e8" stroke="#7aeaff55"/><text y="4" font-size="11" fill="#9beeff" text-anchor="middle">${link.label}</text></g>`,
          )
        }
      }
    for (const p of people) {
      const a = s.actors.get(p.id)!,
        el = root.querySelector<HTMLElement>(`[data-tag="${p.id}"]`)!
      el.hidden = true
      if (a.death || !p.group.visible) continue
      const panic = a.priority === 'P1'
      if (vision) {
        const pts = s.getIntentPath(p.id)
        const color = panic || a.def.job ? 'amber' : a.def.target ? 'red' : 'blue'
        if (pts.length > 1)
          paths.push(
            `<path d="M${pts.map(([x, y, z]) => project(x, y + 0.16, z)).join(' L')}" stroke="${color === 'amber' ? '#ffb94e' : color === 'red' ? '#ff5454' : '#76dde6'}" stroke-width="${a.def.target ? 3 : 1.7}" marker-end="url(#${color})"/>`,
          )
      }
      if (!a.def.target && !(vision && (panic || a.def.job))) continue
      const [x, y] = project(a.pos[0], a.pos[1] + 2.06, a.pos[2])
      const gap = innerWidth < 660 ? 29 : 65
      let top = y
      while (
        taken.some(
          ([u, v], i) =>
            Math.abs(u - x) < (i < anchors.size ? gap : gap * 1.6) && Math.abs(v - top + 10) < 27,
        )
      )
        top -= 28
      if (top < 86 || top > innerHeight || y - top > 98) continue
      el.hidden = false
      el.classList.toggle('panic', panic)
      el.style.left = x + 'px'
      el.style.top = top + 'px'
      taken.push([x, top - 10])
    }
    svg.querySelector('#m2-links')!.innerHTML = links.join('')
    svg.querySelector('#m2-paths')!.innerHTML = paths.join('')
  }
  function stats() {
    const effects = Array.from(deaths.values(), (d) => d.stats())
    const totals = { bodies: 0, accessoryBodies: 0, joints: 0, colliders: 0, active: 0 }
    for (const e of effects)
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += e[k]
    return {
      ...totals,
      ...fx.stats(),
      effects,
      headSmashedCount: effects.filter((e) => e.headSmashed).length,
      actors: people.length,
      npcModels: Object.fromEntries(people.map((p) => [p.id, p.modelType])),
      viewMode,
      effectiveView,
      zoom,
      focus: focus.toArray(),
      roofVisible: props.roofGroup.visible,
      terraceVisible: props.terraceGroup.visible,
      floor2Visible: props.floor2Group.visible,
      conduitsVisible: props.conduitsVisible(),
      walls: Object.fromEntries(Object.entries(props.exteriorWalls).map(([k, g]) => [k, g.visible])),
      staticCalls,
      calls: renderer.info.render.calls,
      ...renderer.info.memory,
      halos: pickables.length + dynamicPickables.length,
      primitiveCount: dynamicPickables.length,
      actorPoints: Object.fromEntries(
        people.map(({ id, group: { position: p } }) => [id, project(p.x, p.y + 1, p.z)]),
      ),
      haloPoints: Object.fromEntries(
        pickables.map((p) => [p.id, project(...p.halo.position.toArray())]),
      ),
      haloStates: Object.fromEntries(pickables.map((p) => [p.id, p.state])),
      visibleHalos: pickables.filter((p) => p.halo.visible).map((p) => p.id),
      lamps: lamps.filter((l) => l.visible).length,
      moonColor: moon.color.getHex(),
      shadows: moon.castShadow,
      chandelierY: props.chandelier.position.y,
      chandelierLight: lamps[0].intensity,
    }
  }
  return {
    resetCamera,
    setFollow,
    setHoveredTag,
    getFollow,
    render,
    keys,
    stats,
    quality,
    release,
    scene,
    camera,
    project,
    raycastGround,
    setClickInterceptor,
    setHoverInterceptor,
    syncPrimitives,
    setViewMode,
    getViewMode: () => viewMode,
    getEffectiveView: () => effectiveView,
    setZoom,
  }
}
