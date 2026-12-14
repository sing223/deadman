import * as T from 'three'
import { animateDeath } from './blockDeath.ts'
import { buildBlockScene } from './blockModel.ts'
import { createPrimitiveVisuals, type DynamicPickable } from './primitiveVisuals.ts'
import { decode } from './voxel.ts'
import { figure, prototype } from './rig.ts'
import { preset, type Quality } from './effects.ts'
import { hasLineOfSight, type Vec3 } from './nav.ts'
import {
  fmtSec,
  type DeviceId,
  type BlockPlan,
  type BlockClock,
  type BlockSimulation,
  type DeathType,
  type ModelArchetype,
} from './blockSim.ts'
import workerUrl from './foreman.vox?inline'
import walkerUrl from './passer.vox?inline'
import officeUrl from './office.vox?inline'
import deliveryUrl from './delivery.vox?inline'
import policeUrl from './police.vox?inline'
import womanUrl from './woman.vox?inline'

const clamp = T.MathUtils.clamp
/**
 * 32m x 34m voxel block decal canvas + InstancedMesh particle burst/dust pool.
 * Strictly visual-only (independent LCG PRNG, zero GC per frame).
 */
function createBlockEffects(scene: T.Scene) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.NearestFilter
  const decalPlane = new T.Mesh(
    new T.PlaneGeometry(32, 34),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  )
  decalPlane.rotation.x = -Math.PI / 2
  decalPlane.position.set(0, 0.032, 1.0)
  decalPlane.visible = false

  const poolMax = 512
  const pool = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), poolMax)
  pool.frustumCulled = false
  pool.count = 0
  pool.visible = false
  scene.add(decalPlane, pool)

  type Particle = {
    x: number
    y: number
    z: number
    vx: number
    vy: number
    vz: number
    size: number
    age: number
    life: number
    color: number
    dust: boolean
  }
  const particles: Particle[] = []
  const spare: Particle[] = Array.from({ length: poolMax }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0,
    age: 0,
    life: 0,
    color: 0,
    dust: false,
  }))
  function emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    color: number,
    dust = false,
  ) {
    const part = spare.pop() ?? particles.shift()!
    part.x = x
    part.y = y
    part.z = z
    part.vx = vx
    part.vy = vy
    part.vz = vz
    part.size = size
    part.life = life
    part.age = 0
    part.color = color
    part.dust = dust
    particles.push(part)
  }
  const helper = new T.Object3D()
  const col = new T.Color()
  let seed = 1337
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  let markCount = 0
  let dirty = false,
    uploadDelay = 0

  function stampDecal(wx: number, wz: number, type: DeathType) {
    const cx = ((wx + 16) / 32) * canvas.width
    const cz = ((wz + 16) / 34) * canvas.height
    const count = type === 'electrocute' ? 18 : type === 'pipe_crush' ? 32 : 26
    for (let i = 0; i < count; i++) {
      const ang = rand() * Math.PI * 2
      const r = rand() * (type === 'crush' || type === 'pipe_crush' ? 40 : 30)
      const sz = 4 + rand() * 11
      ctx.fillStyle =
        type === 'electrocute' ? (i % 3 ? '#1c2029cc' : '#4a3019aa') : i % 4 ? '#9d1822cc' : '#630c14dd'
      ctx.fillRect(cx + Math.cos(ang) * r - sz / 2, cz + Math.sin(ang) * r - sz / 2, sz, sz)
    }
    map.needsUpdate = true
    markCount++
    decalPlane.visible = true
  }

  function dustCloud(wx: number, wz: number, quality: Quality) {
    if (!quality.particles) return
    // Concrete impact scuff ring on decal plane
    const cx = ((wx + 16) / 32) * canvas.width
    const cz = ((wz + 16) / 34) * canvas.height
    for (let i = 0; i < 18; i++) {
      const ang = rand() * Math.PI * 2
      const r = 10 + rand() * 44
      const sz = 6 + rand() * 14
      ctx.fillStyle = i % 2 ? '#a8a09555' : '#857d7244'
      ctx.fillRect(cx + Math.cos(ang) * r - sz / 2, cz + Math.sin(ang) * r - sz / 2, sz, sz)
    }
    map.needsUpdate = true
    markCount++
    decalPlane.visible = true

    // Billowing ground-impact dust shockwave ring (stays around pipe perimeter so victim stays clearly readable!)
    const count = quality.simple ? 22 : 56
    const tones = [0xd4ccc0, 0xc2b9ac, 0xb2a89a, 0xe2dcd0, 0x9d9588]
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.35
      const ring = i < count * 0.78
      const radX = ring ? 0.95 + rand() * 0.55 : 0.35 + rand() * 0.65
      const radZ = ring ? 0.52 + rand() * 0.38 : 0.25 + rand() * 0.35
      const spd = ring ? 1.8 + rand() * 2.4 : 0.5 + rand() * 1.1
      emit(
        wx + Math.cos(ang) * radX,
        0.06 + rand() * 0.14,
        wz + Math.sin(ang) * radZ,
        Math.cos(ang) * spd,
        ring ? 0.22 + rand() * 0.55 : 0.55 + rand() * 0.85,
        Math.sin(ang) * spd,
        0.075 + rand() * 0.095,
        0.78 + rand() * 0.58,
        tones[i % tones.length],
        true,
      )
    }
  }

  function burst(wx: number, wz: number, type: DeathType, quality: Quality) {
    if (!quality.particles) return
    stampDecal(wx, wz, type)
    const n = quality.simple ? 18 : type === 'crush' ? 126 : type === 'pipe_crush' ? 68 : 44
    const colors =
      type === 'electrocute'
        ? [0x7bf3ff, 0xfff3b0, 0x242933, 0xff8c2b]
        : type === 'bisect' || type === 'pipe_crush'
          ? [0xc91e28, 0xe85d75, 0x8a1019, 0xf2e4cc]
          : [0xb81a24, 0xdc2832, 0x730e15, 0xffd166]
    for (let i = 0; i < n; i++) {
      const ang = rand() * Math.PI * 2
      const crush = type === 'crush' || type === 'pipe_crush'
      const spd = crush ? 1.8 + rand() * 5.2 : 0.4 + rand() * 2.9
      emit(
        wx + (rand() - 0.5) * 0.38,
        crush ? 0.14 : type === 'bisect' ? 0.68 : 1.06,
        wz + (rand() - 0.5) * 0.38,
        Math.cos(ang) * spd,
        crush ? 0.45 + rand() * 2.1 : rand() * 3.1,
        Math.sin(ang) * spd,
        0.027 + rand() * (crush ? 0.095 : 0.053),
        0.5 + rand() * 0.65,
        crush && i % 5 === 0 ? 0xffecc9 : colors[i % colors.length],
      )
    }
  }

  function spray(p: T.Vector3, dir: T.Vector3, strong: boolean) {
    const power = strong ? 4.8 : 1.67
    for (let i = 0; i < (strong ? 3 : 1); i++) {
      emit(
        p.x,
        p.y,
        p.z,
        dir.x * power + (rand() - 0.4) * 1.28,
        Math.max(0.55, dir.y * power) + rand() * 0.84,
        dir.z * power + rand() - 0.5,
        0.046 + rand() * 0.058,
        1.4,
        i ? 0xc40822 : 0x790824,
      )
    }
  }
  function smoke(p: T.Vector3) {
    emit(
      p.x + rand() * 0.4 - 0.2,
      p.y + 0.26,
      p.z + rand() * 0.36 - 0.18,
      rand() * 0.28,
      0.56 + rand() * 0.56,
      rand() * 0.15,
      0.102 + rand() * 0.156,
      1.12,
      rand() > 0.5 ? 0x28262b : 0x49434a,
    )
  }

  function step(dt: number, quality: Quality) {
    if (!quality.particles) {
      decalPlane.visible = false
      pool.visible = false
      pool.count = 0
      return
    }
    decalPlane.visible = markCount > 0
    let write = 0
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.age += dt
      if (p.age >= p.life) {
        spare.push(p)
        particles[i] = particles[particles.length - 1]
        particles.pop()
        continue
      }
      const smokeP = p.color === 0x28262b || p.color === 0x49434a
      if (p.dust) {
        p.vx *= Math.pow(0.18, dt)
        p.vz *= Math.pow(0.18, dt)
        p.vy *= Math.pow(0.35, dt)
      } else if (!smokeP) {
        p.vy -= 9.8 * dt
      }
      p.x += p.vx * dt
      p.y = Math.max(0.04, p.y + p.vy * dt)
      p.z += p.vz * dt
      if (p.y <= 0.045 && !p.dust) {
        if (p.color === 0xc40822 || p.color === 0x790824) {
          ctx.fillStyle = '#8a1019dd'
          ctx.fillRect(
            Math.round(((p.x + 16) / 32) * canvas.width),
            Math.round(((p.z + 16) / 34) * canvas.height),
            3,
            3,
          )
          dirty = true
          p.color = 0x810d19
        }
        p.vx *= 0.82
        p.vz *= 0.82
      }
      const frac = p.age / p.life
      const fade = 1 - frac
      helper.position.set(p.x, p.y, p.z)
      if (p.dust) {
        // Dust puffs bloom outward cleanly along the ground then dissipate
        const swell = (0.7 + 0.65 * Math.sin(Math.min(1, frac * 1.45) * (Math.PI / 2))) * Math.max(0.05, fade)
        helper.scale.set(p.size * swell * 1.12, p.size * swell * 0.82, p.size * swell * 1.12)
        helper.rotation.set(p.age * 1.1 + i, p.age * 1.4, i * 0.7)
      } else {
        helper.scale.setScalar(p.size * (0.4 + 0.6 * fade))
        helper.rotation.set(p.age * 5, p.age * 3, i)
      }
      helper.updateMatrix()
      pool.setMatrixAt(write, helper.matrix)
      pool.setColorAt(write, col.setHex(p.color))
      write++
    }
    uploadDelay -= dt
    if (dirty && uploadDelay <= 0) {
      map.needsUpdate = true
      uploadDelay = 0.1
      dirty = false
    }
    pool.count = write
    pool.visible = write > 0
    if (write > 0) {
      pool.instanceMatrix.needsUpdate = true
      if (pool.instanceColor) pool.instanceColor.needsUpdate = true
    }
  }

  function clear() {
    if (markCount > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      map.needsUpdate = true
    }
    markCount = 0
    spare.push(...particles)
    dirty = false
    uploadDelay = 0
    seed = 1337
    particles.length = 0
    decalPlane.visible = false
    pool.visible = false
    pool.count = 0
  }

  return {
    burst,
    dustCloud,
    spray,
    smoke,
    step,
    clear,
    activeCount: () => particles.length,
    stats: () => ({ marks: markCount, particles: pool.count }),
  }
}

function tintPrototype(base: ReturnType<typeof prototype>, hex?: number) {
  if (hex === undefined) return base
  return base.map(({ geo, mats }) => ({
    geo,
    mats: mats.map((m) => {
      const c = m.clone() as T.MeshStandardMaterial
      c.color.multiply(new T.Color(hex))
      return c
    }),
  }))
}

function atmosphere(scene: T.Scene, sun: T.DirectionalLight) {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const glow = ctx.createLinearGradient(0, 0, 128, 0)
  for (const [x, a] of [
    [0, 0],
    [0.27, 0.35],
    [0.38, 0.93],
    [0.55, 0.42],
    [0.62, 0.73],
    [1, 0],
  ]) {
    glow.addColorStop(x, `rgba(255,219,143,${a})`)
  }
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 128, 256)
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createLinearGradient(0, 0, 0, 256)
  fade.addColorStop(0, 'transparent')
  fade.addColorStop(0.42, 'white')
  fade.addColorStop(1, 'transparent')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 128, 256)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const rays = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      map,
      transparent: true,
      opacity: 0.105,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    }),
    4,
  )
  const dir = sun.position.clone().normalize()
  const right = new T.Vector3(dir.z, 0, -dir.x).normalize()
  const basis = new T.Matrix4().makeBasis(right, dir, new T.Vector3().crossVectors(right, dir))
  ;[
    [-8, -4, 3.8],
    [1, 4, 2.6],
    [11, -3, 5.4],
    [14, 7, 3.5],
  ].forEach(([x, z, w], i) => {
    const center = new T.Vector3(x, 0, z).addScaledVector(dir, 7)
    rays.setMatrixAt(
      i,
      basis
        .clone()
        .scale(new T.Vector3(w, 18, 1))
        .setPosition(center),
    )
  })
  const motes = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({
      color: 0xffdf93,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      toneMapped: false,
      blending: T.AdditiveBlending,
    }),
    128,
  )
  motes.frustumCulled = false
  const matrix = new T.Matrix4()
  const lamps = [new T.PointLight(0xffab52, 7, 5), new T.PointLight(0xffbc66, 3.5, 4)]
  lamps[0].position.set(8.4, 1.81, -7.34)
  lamps[1].position.set(13.36, 3.27, -2.76)
  scene.add(...lamps, rays, motes)
  return {
    rays,
    motes,
    lamps,
    update(quality: Quality, time: number) {
      for (const light of lamps) light.visible = !quality.simple
      rays.visible = motes.visible = quality.particles && !quality.simple
      if (!motes.visible) return
      for (let i = 0; i < motes.count; i++) {
        const t = time * 0.31 + i
        const size = 0.019 + 0.015 * (1 + Math.sin(t * 1.65))
        matrix
          .makeScale(size, size, size)
          .setPosition(
            ((i * 17.37) % 30) - 15 + Math.sin(t),
            0.75 + ((i * 3.79) % 5) + 0.48 * Math.cos(t),
            ((i * 9.79) % 28) - 14 + Math.sin(t * 0.71),
          )
        motes.setMatrixAt(i, matrix)
      }
      motes.instanceMatrix.needsUpdate = true
    },
  }
}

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
  s: BlockSimulation,
  id: DeviceId,
  draft: readonly BlockPlan[] | null,
): keyof typeof palette {
  const d = s.devices.get(id)!
  if (d.preparingUntil !== undefined) return '准备中'
  // Timed effects have individual end ticks. Permanent changes consume the device.
  const end =
    id === 'POWERBOX'
      ? s.powerLiveUntil
      : id === 'TRAFFIC'
        ? s.truckSweepUntil
        : id === 'PAINT'
          ? s.paintActiveUntil
          : d.activeUntil
  if (end >= 0 && s.last <= end) return '生效中'
  if (d.used) return '已消耗'
  if (s.next < d.cooldownUntil) return '冷却中'
  if (draft) {
    const plan = draft.find((p) => p.device === id)
    if (plan) return plan.keep !== undefined ? '已预约' : '草稿'
  } else if (s.queue.some((o) => o.device === id)) return '已预约'
  return '就绪'
}

export function createBlockWorld(sim: BlockSimulation, onSelect: (id: string) => void) {
  const canvas = document.querySelector('canvas')!
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.shadowMap.enabled = true
  // r185 converts PCFSoftShadowMap to PCFShadowMap and warns. PCF now supports radius.
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12

  const scene = new T.Scene()
  let staticCalls = 0
  const camera = new T.OrthographicCamera(-18, 18, 12, -12, 0.1, 140)

  const sun = new T.DirectionalLight(0xffcb86, 3.6)
  sun.position.set(-24, 18, 15)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 74 })
  sun.shadow.normalBias = 0.02
  sun.shadow.bias = -0.0002
  sun.shadow.radius = 2.5
  const rim = new T.DirectionalLight(0xadcfff, 0.68)
  rim.position.set(12, 9, -14)
  scene.add(new T.HemisphereLight(0xafdbff, 0xe6bfa5, 1.46), rim, sun)
  const air = atmosphere(scene, sun)
  const props = buildBlockScene(scene, sim.level)
  // Count fixed scenery and device meshes, including shadow passes. Also
  // budget all eight indicators and the light shafts. Exclude dynamic actors,
  // movable props (e.g. steel pipes and traffic vehicles), signal changes and particles.
  const staticMeshes = [...props.staticMeshes, air.rays, ...props.pickables.map((p) => p.ring)]
  for (const mesh of staticMeshes) {
    mesh.onBeforeRender = () => {
      staticCalls++
    }
    mesh.onBeforeShadow = () => {
      staticCalls++
    }
  }

  // Decode all 6 VOX character prototypes once (targets keep distinct fixed rigs, non-targets use seeded random archetypes)
  const prototypes: Record<ModelArchetype, ReturnType<typeof prototype>> = {
    foreman: prototype(decode(workerUrl)),
    passer: prototype(decode(walkerUrl)),
    office: prototype(decode(officeUrl)),
    delivery: prototype(decode(deliveryUrl)),
    police: prototype(decode(policeUrl)),
    woman: prototype(decode(womanUrl)),
  }
  const targetAccent: Record<string, ReturnType<typeof prototype>> = {
    agent: tintPrototype(prototypes.office, 0xffd2d2),
    reporter: tintPrototype(prototypes.passer, 0xffc6a8),
  }

  type PersonView = ReturnType<typeof figure> & {
    id: string
    target: boolean
    role: string
    modelType: ModelArchetype
  }
  let people: PersonView[] = []
  function buildPeople(s: BlockSimulation) {
    for (const p of people) scene.remove(p.group)
    people = s.actorList.map((a) => {
      const proto =
        a.def.target && targetAccent[a.def.role] ? targetAccent[a.def.role] : prototypes[a.modelType]
      const fig = figure(proto)
      scene.add(fig.group)
      return { ...fig, id: a.def.id, target: a.def.target, role: a.def.role, modelType: a.modelType }
    })
  }
  buildPeople(sim)

  const fx = createBlockEffects(scene)
  const primVisuals = createPrimitiveVisuals(scene)
  let dynamicPickables: DynamicPickable[] = primVisuals.rebuild(sim)
  const allPickables = () => [...props.pickables, ...dynamicPickables]
  const syncPrimitives = (s: BlockSimulation) => {
    dynamicPickables = primVisuals.rebuild(s)
    // Rebuild character figures if seed/archetype assignment changed
    const changed =
      people.length !== s.actorList.length ||
      s.actorList.some((a, i) => people[i]?.id !== a.def.id || people[i]?.modelType !== a.modelType)
    if (changed) buildPeople(s)
  }
  const quality = preset()
  const deaths = new Map<string, ReturnType<typeof animateDeath>>()
  let shotTime = 0
  let truckExit = 0
  let pipesImpacted = false
  let followId: string | null = null
  let savedFocus: { cx: number; cz: number; yaw: number; pitch: number; zoom: number } | null = null
  let shotAzimuth = 0.78

  const keys = new Set<string>()
  let yaw = 0.31
  let pitch = 0.7
  let zoom = 1
  let cx = 0
  let cz = 1.8
  let scale = 30
  let locked = false
  let lastTime = 0
  function resetCamera() {
    followId = null
    yaw = 0.31
    pitch = 0.7
    zoom = 1
    cx = 0
    cz = 1.8
  }

  function setFollow(actorId: string | null) {
    followId = actorId
  }

  function getFollow() {
    return followId
  }

  function release() {
    deaths.forEach((d) => d.free())
    deaths.clear()
    shotTime = truckExit = 0
    pipesImpacted = false
    fx.clear()
    inside = false
    hovered = ''
    drag = undefined
    keys.clear()
    savedFocus = null
  }

  function pan(u: number, v: number) {
    followId = null
    cx = clamp(cx + u * Math.cos(yaw) - v * Math.sin(yaw), -15, 15)
    cz = clamp(cz - u * Math.sin(yaw) - v * Math.cos(yaw), -15, 17)
  }

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(innerWidth, innerHeight, false)
  }
  window.addEventListener('resize', resize)
  resize()

  let drag: { x: number; y: number; ox: number; oy: number; button: number; moved: boolean } | undefined
  const ray = new T.Raycaster()

  const pointer = new T.Vector2()
  let inside = false
  let hovered = ''
  const centers = new T.Vector3()
  const pointerRay = (x: number, y: number) => {
    ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
  }
  // A single screen ray serves both hover and click. Prefer the nearest ring centre
  // when two padded hit volumes overlap, then check the actual models and actors.
  function pickDevice() {
    let id = '',
      best = Infinity
    for (const p of allPickables()) {
      if (!ray.intersectObject(p.hit, false).length) continue
      const d = ray.ray.distanceSqToPoint(p.halo.getWorldPosition(centers))
      if (d < best) {
        best = d
        id = p.id
      }
    }
    if (id) return id
    for (const p of allPickables()) {
      if (!p.obj.visible) continue
      const hit = ray.intersectObject(p.obj, true)[0]
      if (hit && hit.distance < best) {
        best = hit.distance
        id = p.id
      }
    }
    return id
  }
  function pick(ev: PointerEvent) {
    pointerRay(ev.clientX, ev.clientY)
    const dev = pickDevice()
    if (dev) return dev
    const hit = ray.intersectObjects(
      people.filter((p) => p.group.visible).map((p) => p.group),
      true,
    )[0]
    let cur: T.Object3D | null = hit?.object
    while (cur) {
      const person = people.find((p) => p.group === cur)
      if (person) return person.id
      cur = cur.parent
    }
    return ''
  }
  let px = 0,
    py = 0
  canvas.onpointerleave = () => {
    inside = false
  }
  window.addEventListener('blur', () => {
    inside = false
    drag = undefined
  })
  function updateHalos(
    s: BlockSimulation,
    vision: boolean,
    now: number,
    draft: readonly BlockPlan[] | null,
    tip: HTMLElement,
  ) {
    hovered = ''
    if (inside && !drag && !locked && !s.rank) {
      pointerRay(px, py)
      hovered = pickDevice()
    }
    if (!drag) canvas.style.cursor = hovered ? 'pointer' : 'grab'
    tip.hidden = !hovered
    for (const p of allPickables()) {
      const { id, ring, halo } = p
      if (!s.devices.has(id)) {
        halo.visible = false
        continue
      }
      halo.visible = !locked
      const state = deviceState(s, id, draft)
      p.state = state
      const hot = hovered === id,
        used = state === '已消耗'
      const pulse = 0.5 + 0.5 * Math.sin(now * (state === '冷却中' ? 0.00135 : 0.00285))
      const boost = vision && !used && state !== '冷却中'
      ring.material.color.setHex(palette[state])
      if (hot) ring.material.color.lerp(white, 0.38)
      else if (boost) ring.material.color.multiplyScalar(1.24)
      ring.material.opacity = used
        ? hot
          ? 0.26
          : 0.085
        : hot
          ? 1
          : (boost ? 0.88 : 0.68) + 0.12 * pulse
      ring.scale.setScalar(hot ? 1.1 : 1)
      if (ring.morphTargetInfluences) ring.morphTargetInfluences[0] = pulse
      if (!hot) continue
      const d = s.devices.get(id)!.def
      if (tip.dataset.device !== id || tip.dataset.state !== state) {
        tip.dataset.device = id
        tip.dataset.state = state
        tip.children[0].textContent = d.name
        tip.children[1].textContent = `${state} · 准备 ${fmtSec(d.prepare)} 秒`
        tip.children[2].textContent = d.description
        tip.style.borderColor = '#' + palette[state].toString(16)
      }
      tip.style.left = clamp(px + 18, 8, innerWidth - tip.offsetWidth - 8) + 'px'
      tip.style.top = Math.max(8, py - tip.offsetHeight - 16) + 'px'
    }
  }
  const white = new T.Color(0xffffff)

  let clickInterceptor: ((ev: PointerEvent, worldPos: Vec3 | null, pickedId: string) => boolean) | null =
    null
  let hoverInterceptor: ((ev: PointerEvent, worldPos: Vec3 | null) => void) | null = null
  const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 0)
  const hitGround = new T.Vector3()
  function raycastGround(clientX: number, clientY: number): Vec3 | null {
    pointerRay(clientX, clientY)
    if (!ray.ray.intersectPlane(groundPlane, hitGround)) return null
    return [hitGround.x, 0, hitGround.z]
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
    zoom = clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.55, 3.2)
  }

  function project(px: number, py: number, pz: number): [number, number] {
    const p = new T.Vector3(px, py, pz).project(camera)
    return [((p.x + 1) * innerWidth) / 2, ((1 - p.y) * innerHeight) / 2]
  }

  /** Choose an unobstructed azimuth angle around the accident site against level blockers (SPEC §6.1). */
  function chooseShotAngle(pos: Vec3, blockers: BlockSimulation['level']['blockers'], type: DeathType) {
    const candidates = [
      type === 'decapitate'
        ? 3.25
        : type === 'pipe_crush'
          ? 0.38
          : type === 'bisect'
            ? 0.16
            : type === 'crush'
              ? 0.58
              : 0.31,
      0.65,
      1.35,
      -0.55,
      2.2,
      -1.45,
      2.9,
      -2.35,
      0.1,
    ]
    for (const ang of candidates) {
      const camPos: Vec3 = [pos[0] + Math.sin(ang) * 9, 3.2, pos[2] + Math.cos(ang) * 9]
      if (hasLineOfSight(camPos, pos, blockers, 14)) return ang
    }
    return yaw
  }

  function stats() {
    const effects = Array.from(deaths.values(), (d) => d.stats())
    const r = { active: 0, bodies: 0, colliders: 0, joints: 0 }
    for (const stat of effects)
      for (const key of Object.keys(r) as (keyof typeof r)[]) r[key] += stat[key]
    return {
      actors: people.filter((p) => p.group.visible).length,
      vehicleCount: Object.keys(props.vehicles).length,
      npcModels: Object.fromEntries(people.map((p) => [p.id, p.modelType])),
      ...r,
      effects,
      ...fx.stats(),
      calls: renderer.info.render.calls,
      staticCalls,
      halos: allPickables().length,
      haloPoints: Object.fromEntries(
        allPickables().map((p) => [p.id, project(...p.halo.position.toArray())]),
      ),
      haloStates: Object.fromEntries(allPickables().map((p) => [p.id, p.state])),
      primitiveCount: dynamicPickables.length,
      beams: air.rays.visible,
      dust: air.motes.visible,
      lamps: air.lamps.filter((l) => l.visible).length,
      shadows: renderer.shadowMap.enabled,
      triangles: renderer.info.render.triangles,
      width: canvas.width,
      height: canvas.height,
      ...renderer.info.memory,
    }
  }

  function render(
    s: BlockSimulation,
    clock: BlockClock,
    vision: boolean,
    now: number,
    overlaySvg: SVGSVGElement,
    tagRoot: HTMLElement,
    draft: readonly BlockPlan[],
    tip: HTMLElement,
  ) {
    sun.castShadow = renderer.shadowMap.enabled = quality.shadows
    air.update(quality, now / 1000)
    const dt = lastTime ? Math.min(0.2, Math.max(0, (now - lastTime) / 1000)) : 1 / 60
    lastTime = now

    const shot = clock.shot
    const activeShot = clock.activeShot
    locked = shot > 0
    if (locked) {
      drag = undefined
      inside = false
    }

    // Save/restore camera state around Kill-Cam (SPEC §6.1)
    if (shot > 0 && activeShot && !savedFocus) {
      savedFocus = { cx, cz, yaw, pitch, zoom }
      shotAzimuth = chooseShotAngle(activeShot.pos, s.level.blockers, activeShot.deathType)
    } else if (shot <= 0 && savedFocus) {
      cx = savedFocus.cx
      cz = savedFocus.cz
      yaw = savedFocus.yaw
      pitch = savedFocus.pitch
      zoom = savedFocus.zoom
      savedFocus = null
    }

    // Target follow tracking (gracefully falls back to last map focus if target dies!)
    if (followId && !locked) {
      const fa = s.actors.get(followId)
      if (!fa || s.dead.has(followId)) {
        followId = null
      } else {
        cx += (fa.pos[0] - cx) * Math.min(1, dt * 8)
        cz += (fa.pos[2] - cz) * Math.min(1, dt * 8)
      }
    }

    // WASD camera pan
    const kVal = (code: string) => Number(keys.has('Key' + code))
    if (keys.size && !locked) {
      pan((kVal('D') - kVal('A')) * dt * 11, (kVal('W') - kVal('S')) * dt * 11)
    }

    const w = innerWidth
    const h = innerHeight
    const elapsed = shot > 0 ? 2.8 - shot : 0
    const progress = elapsed / 2.8
    const smooth = T.MathUtils.smoothstep
    const k = smooth(elapsed, 0, 0.42) * (1 - smooth(elapsed, 2.32, 2.8))
    const impact = Math.max(0, elapsed - 0.58)
    const shake = quality.shake && !quality.simple && impact > 0 ? Math.exp(-impact * 9) * 0.043 : 0
    const kind = activeShot?.deathType
    const baseScale = Math.min((w - 32) / 40, Math.max(6, (h - 210) / 31.2)) * zoom
    const closeHeight =
      kind === 'electrocute' ? 3.25 : kind === 'crush' ? 4.45 : kind === 'pipe_crush' ? 3.85 : 4.05
    const targetCloseScale = activeShot?.multi
      ? Math.min(w / 14, h / 11)
      : Math.min(w / (kind === 'electrocute' ? 3.6 : 5.15), h / closeHeight)
    const runner = s.actors.get('T1')!
    const witness = s.witnessFlight
    const chase =
      witness &&
      (runner.moving || (kind === 'crush' && s.chainTick === activeShot?.tick && elapsed < 0.42)) &&
      !clock.paused &&
      clock.closeUpMode !== 'off' &&
      (!followId || followId === 'T1')
        ? smooth(s.last - witness.tick, 0, 32)
        : 0
    const trackScale = baseScale + (Math.min(w / 13, h / 12) - baseScale) * chase
    scale = trackScale + (targetCloseScale - trackScale) * k
    const lookBack = witness ? 1 - smooth(s.last - witness.tick, 30, 85) : 0
    const trackX = cx + (runner.pos[0] + 1.9 * lookBack - cx) * chase
    const trackZ = cz + (runner.pos[2] + 1.9 - cz) * chase
    const drift = smooth(impact, 0, 1.6)
    const collapse = kind === 'electrocute' ? smooth(impact, 1.02, 1.62) : 0
    const aimX = activeShot
      ? activeShot.pos[0] -
        collapse * 0.28 +
        drift * (kind === 'decapitate' ? 0.75 : kind === 'bisect' ? -0.52 : 0)
      : cx
    const aimZ = activeShot
      ? activeShot.pos[2] +
        collapse * 1.04 +
        (kind === 'bisect' ? drift * 0.85 : kind === 'pipe_crush' ? drift * 0.28 : 0)
      : cz
    const desiredYaw = shotAzimuth - progress * 0.36
    const angle = yaw + Math.atan2(Math.sin(desiredYaw - yaw), Math.cos(desiredYaw - yaw)) * k
    const elevation =
      pitch +
      ((kind === 'crush'
        ? 0.68
        : kind === 'pipe_crush'
          ? 0.54
          : kind === 'decapitate'
            ? 0.27
            : 0.34) +
        progress * 0.24 +
        collapse * 0.36 -
        pitch) *
        k

    const focus = new T.Vector3(
      trackX + (aimX - trackX) * k + shake * Math.sin(impact * 65),
      0.85 +
        k *
          ((kind === 'decapitate'
            ? 0.53
            : kind === 'pipe_crush'
              ? -0.25
              : kind === 'bisect'
                ? 0.14
                : 0) -
            drift * (kind === 'decapitate' ? 0.46 : kind === 'pipe_crush' ? 0.12 : 0.35)) +
        shake * Math.cos(impact * 80),
      trackZ + (aimZ - trackZ) * k,
    )
    const dir = new T.Vector3().setFromSphericalCoords(52, Math.PI / 2 - elevation, angle)
    camera.position.copy(focus).add(dir)
    camera.lookAt(focus)
    const yShift = shot > 0 ? 0 : w < 660 ? 18 : 48
    Object.assign(camera, {
      left: -w / 2 / scale,
      right: w / 2 / scale,
      top: (h / 2 - yShift) / scale,
      bottom: -(h / 2 + yShift) / scale,
    })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    // ---- Animate Interactive Scene Props from Simulation State ----
    const t = Math.max(0, s.last)
    props.clamp.position.y = s.clampLoosened ? 1.85 : 2.2
    props.clamp.visible = kind !== 'decapitate' || k < 0.5
    props.clamp.rotation.z = s.clampLoosened ? 0.65 : 0

    props.barricade.rotation.y = s.publicObstacles.has('BARRICADE') ? 0 : Math.PI / 2
    props.barricade.position.z = s.publicObstacles.has('BARRICADE') ? 3.5 : 2.78
    const craneDev = s.devices.get('CRANE')!
    const pipesDropped = craneDev.used
    if (!pipesDropped) {
      props.pipeBundle.position.set(-4.0, 3.6 + Math.sin(now * 0.0022) * 0.03, -6.0)
      props.pipeBundle.rotation.set(0, 0, Math.sin(now * 0.0017) * 0.018)
      props.bindingRope.visible = true
      for (const m of props.pipes) {
        m.position.set(0, m.userData.baseY as number, m.userData.baseZ as number)
        m.rotation.set(0, 0, 0)
      }
    } else {
      props.bindingRope.visible = false
      const drop = kind === 'pipe_crush' ? smooth(elapsed, 0.22, 0.56) : 1
      props.pipeBundle.position.set(-4.0, 3.6 - 3.06 * drop, -6.0)
      props.pipeBundle.rotation.set(0, 0, 0)
      if (drop >= 0.88 && !pipesImpacted) {
        pipesImpacted = true
        const hasPipeVictim = s.actorList.some((a) => a.death?.type === 'pipe_crush')
        if (!hasPipeVictim) fx.dustCloud(-4.0, -6.0, quality)
      }
      const scatter = clamp((drop - 0.72) / 0.28, 0, 1)
      // Scatter steel pipes visibly across concrete & pinning lower body on impact
      const spreadZ = [-0.52, -0.24, 0.08, -0.36, -0.06, -0.68, 0.22]
      const restY = [-0.38, -0.38, -0.38, -0.15, -0.15, -0.39, -0.39]
      const yawSpread = [-0.09, 0.04, -0.05, 0.08, -0.06, 0.11, -0.1]
      props.pipes.forEach((m, i) => {
        const by = m.userData.baseY as number
        const bz = m.userData.baseZ as number
        m.position.set(
          (i % 2 ? 0.14 : -0.14) * scatter,
          T.MathUtils.lerp(by, restY[i], scatter),
          T.MathUtils.lerp(bz, spreadZ[i], scatter),
        )
        m.rotation.set(0, yawSpread[i] * scatter, 0)
      })
    }
    for (const p of props.pickables) {
      if (p.id === 'CLAMP') p.halo.position.y = props.clamp.position.y
      if (p.id === 'CRANE') p.halo.position.y = props.pipeBundle.position.y
      if (p.id === 'BARRICADE') p.halo.position.z = props.barricade.position.z
    }

    props.puddle.visible = s.waterActive
    const powerLive = s.powerLiveUntil >= t
    props.electricArc.visible = powerLive
    if (powerLive) {
      // Smooth single-envelope opacity (NO high-frequency flashing!)
      const remain = clamp((s.powerLiveUntil - t) / 120, 0, 1)
      const env = Math.sin(remain * Math.PI)
      props.electricArc.children.forEach((child) => {
        const mat = (child as T.Mesh).material as T.MeshBasicMaterial
        mat.opacity = 0.25 + 0.55 * env
      })
    }

    props.sawBlade.rotation.y = t * 0.45
    props.sawGuard.visible = !s.sawExposed

    const paintWet = s.paintActiveUntil >= t
    props.paintSpill.visible = paintWet
    props.paintBucket.rotation.z = s.devices.get('PAINT')!.used ? 1.35 : 0

    // Two-lamp red/green traffic signal synced from simulation's trafficLightPhase
    const redMat = props.trafficRedLamp.material as T.MeshBasicMaterial
    const greenMat = props.trafficGreenLamp.material as T.MeshBasicMaterial
    if (s.trafficLightPhase === 'override') {
      redMat.color.setHex(0xff5228)
      greenMat.color.setHex(0x5cff9d)
    } else if (s.trafficLightPhase === 'red') {
      redMat.color.setHex(0xff3636)
      greenMat.color.setHex(0x112b1b)
    } else {
      redMat.color.setHex(0x361313)
      greenMat.color.setHex(0x3be07c)
    }

    // Sync all continuous two-way traffic vehicles from simulation state
    const truckActive = t >= s.truckSweepStart && t <= s.truckSweepUntil
    let crushVehicleId = ''
    if (activeShot && kind === 'crush') {
      let bestDist = Infinity
      for (const v of s.vehicles) {
        const d = Math.hypot(v.x - activeShot.pos[0], (v.z - activeShot.pos[2]) * 2.5)
        if (d < bestDist) {
          bestDist = d
          crushVehicleId = v.id
        }
      }
    }
    for (const v of s.vehicles) {
      const grp = props.vehicles[v.id]
      if (!grp) continue
      grp.position.z = v.z
      if (activeShot && kind === 'crush' && v.id === crushVehicleId) {
        const approach = activeShot.pos[0] - v.lane * 2.41 + v.lane * (elapsed - 0.58) * 6.75
        truckExit = T.MathUtils.lerp(v.x, approach, smooth(elapsed, 0, 0.33))
        grp.position.x = truckExit
      } else if (s.rank && truckActive && v.id === 'V_TRUCK') {
        if (!truckExit) truckExit = v.x
        if (!clock.paused) truckExit = Math.min(18, truckExit + dt * 8)
        grp.position.x = truckExit
      } else {
        if (v.id === 'V_TRUCK') truckExit = 0
        grp.position.x = v.x
      }
    }
    const shotAge =
      impact * (kind === 'electrocute' ? 1.05 : kind === 'crush' ? 0.8 : kind === 'pipe_crush' ? 0.85 : 0.32) +
      Math.max(0, impact - 1.05) * (kind === 'electrocute' ? 1.42 : 0.64)
    const delta = clock.paused ? 0 : shot > 0 ? Math.max(0, shotAge - shotTime) : dt * clock.speed
    shotTime = shotAge
    for (const p of people) {
      const st = s.actors.get(p.id)!
      if (!deaths.has(p.id)) {
        const panic = st.priority === 'P1' || st.death?.type === 'crush'
        const phase = t * (panic ? 0.34 : 0.19)
        p.pose(...st.pos, st.yaw, phase, st.moving || (!!st.death && panic))
        if ((st.moving || st.death) && panic) {
          if (p.id === 'T1' && witness) {
            const victim = s.actors.get('T2')!
            const angle = Math.atan2(victim.pos[0] - st.pos[0], victim.pos[2] - st.pos[2]) - st.yaw
            p.nodes[2].rotation.y =
              clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -1.14, 1.14) *
              (1 - smooth(t - witness.tick, 16, 45))
          }
          const swing = Math.sin(phase)
          p.nodes[1].rotation.x = 0.32
          for (const side of [0, 1]) {
            const drive = side ? -swing : swing
            p.nodes[3 + 2 * side].rotation.x = drive * 1.04
            p.nodes[4 + 2 * side].rotation.x = -1.18
            p.nodes[7 + side].rotation.x = -drive * 0.94
          }
        }
        if (st.slip) {
          const r = st.slip.progress / st.slip.duration
          p.nodes[1].rotation.x = -0.6 * Math.sin(r * Math.PI)
          p.nodes[3].rotation.z = -1.22 * r
          p.nodes[5].rotation.z = 1.22 * r
        }
        if (st.death) {
          if (st.death.type === 'bisect') p.group.rotation.y = 0.15
          if (st.death.type === 'electrocute') p.group.rotation.y = 0.2
          deaths.set(p.id, animateDeath(scene, p, st.death.type, fx, quality))
        }
      }
    }
    const fxDelta = clock.paused ? 0 : shot > 0 ? delta : dt * clock.speed
    if (fxDelta > 0 && (deaths.size > 0 || fx.activeCount() > 0)) {
      // Keep particle ages and substep emissions aligned even at low frame rates.
      for (let remain = fxDelta; remain > 0; remain -= 1 / 60) {
        const slice = Math.min(remain, 1 / 60)
        if (deaths.size > 0) deaths.forEach((d) => d.advance(slice))
        fx.step(slice, quality)
      }
    }
    // ---- Update 2D Overlay (Reaper Vision Paths, Hidden Links, Floating Tags) ----
    if (shot <= 0) {
      renderOverlay(s, vision, overlaySvg, tagRoot)
    }

    primVisuals.sync(s, now)
    updateHalos(s, vision, now, clock.paused ? draft : null, tip)
    staticCalls = 0
    renderer.render(scene, camera)
  }

  function renderOverlay(s: BlockSimulation, vision: boolean, svg: SVGSVGElement, tagRoot: HTMLElement) {
    const anchors = new Map(props.pickables.map((p) => [p.id, project(...p.halo.position.toArray())]))
    const captions: { x: number; y: number; w: number }[] = []
    // 1. SVG Paths (NPC intent paths + Hidden device links)
    const pathLayer = svg.querySelector('#m2-paths') as SVGGElement | null
    const linkLayer = svg.querySelector('#m2-links') as SVGGElement | null
    if (pathLayer && linkLayer) {
      if (!vision) {
        pathLayer.innerHTML = ''
        linkLayer.innerHTML = ''
      } else {
        const pathHtml: string[] = []
        for (const a of s.actorList) {
          if (s.dead.has(a.def.id)) continue
          const pts = s.getIntentPath(a.def.id)
          if (pts.length < 2) continue
          const d =
            'M' +
            pts
              .map(([px, py, pz]) => {
                const [u, v] = project(px, py + 0.16, pz)
                return `${u.toFixed(1)},${v.toFixed(1)}`
              })
              .join(' L')
          const stroke =
            a.priority === 'P1'
              ? '#ff9f1c'
              : a.def.target
                ? '#fa4946'
                : a.def.job
                  ? '#f0c44d'
                  : '#38bcd0'
          const marker =
            a.priority === 'P1'
              ? 'url(#amber)'
              : a.def.target
                ? 'url(#red)'
                : a.def.job
                  ? 'url(#amber)'
                  : 'url(#blue)'
          const opacity = a.def.target || a.priority === 'P1' || a.def.job ? 0.92 : 0.42
          const width = a.def.target || a.priority === 'P1' ? 3.2 : 2.1
          pathHtml.push(
            `<path d="${d}" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${width}" marker-end="${marker}" />`,
          )
        }
        pathLayer.innerHTML = pathHtml.join('')

        // Hidden Device Links (SPEC §2, §3.1: show circuit/water/cable links in Reaper Vision!)
        const linkHtml: string[] = []
        for (const l of s.level.links) {
          if (s.witnessFlight && s.actors.get('T1')!.moving) continue
          const [x1, y1] = anchors.get(l.from)!,
            [x2, y2] = anchors.get(l.to)!
          const mx = (x1 + x2) / 2,
            my = (y1 + y2) / 2
          const width = l.label.length * 11 + 16
          const dx = l.to === 'TRAFFIC' ? 80 : 0
          const side = l.to === 'TRAFFIC' || l.to === 'PAINT' ? 1 : -1
          const x = mx + dx
          let y = my + side * (l.to === 'POWERBOX' ? 62 : 40)
          for (let i = 0; i < 6; i++) {
            const blocked = [...anchors.values()].some(
              ([u, v]) => Math.abs(x - u) < width / 2 + scale && Math.abs(y - v) < scale * 0.9 + 12,
            )
            if (
              !blocked &&
              !captions.some((c) => Math.abs(c.x - x) < (width + c.w) / 2 && Math.abs(c.y - y) < 23)
            )
              break
            y += side * 15
          }
          if (innerWidth > 660) captions.push({ x, y, w: width })
          const controlX = innerWidth > 660 ? 2 * x - mx : mx
          const controlY = innerWidth > 660 ? 2 * y - my : my + side * 22
          linkHtml.push(
            `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} Q${controlX.toFixed(1)},${controlY.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" stroke="#6ee7ff" stroke-opacity="0.72" stroke-width="2" stroke-dasharray="5 5" fill="none" />`,
            `<g class="link-caption" transform="translate(${x} ${y})"><rect x="${-width / 2}" y="-10" width="${width}" height="20" rx="10" fill="#0c1c2bea"/><text y="4" fill="#a8f2ff" font-size="11" font-weight="600" text-anchor="middle">${l.label}</text></g>`,
          )
        }
        const witness = s.witnessFlight
        if (witness && s.last - witness.tick < 65) {
          const a = s.actors.get('T1')!.pos,
            b = s.actors.get('T2')!.pos
          const [x, y] = project(a[0], 1.35, a[2])
          const [u, v] = project(b[0], 0.42, b[2])
          linkHtml.push(
            `<path d="M${x},${y} L${u},${v}" stroke="#fa8421" stroke-width="3" stroke-dasharray="3 5" />`,
          )
        }
        linkLayer.innerHTML = linkHtml.join('')
      }
    }

    // 2. Position floating tags for 3 targets (and job NPCs when vision is on)
    const placed: [number, number][] = []
    const placeTag = (el: HTMLElement, wx: number, wy: number, wz: number, visible: boolean) => {
      el.hidden = !visible
      if (!visible) return
      let [u, v] = project(wx, wy, wz)
      const h = innerWidth < 660 ? 27 : 32
      const gap = innerWidth < 660 ? 39 : 92
      while (
        placed.some(([px, py]) => Math.abs(u - px) < gap && Math.abs(v - py) < h) ||
        [...anchors.values()].some(
          ([x, y]) => Math.abs(u - x) < gap / 2 + scale && Math.abs(v - 12 - y) < 14 + scale * 0.9,
        ) ||
        captions.some((c) => Math.abs(u - c.x) < (gap + c.w) / 2 && Math.abs(v - 12 - c.y) < 24)
      ) {
        v -= h
      }
      if (v < (innerWidth < 660 ? 142 : 40) || u < 0 || u > innerWidth || v > innerHeight) {
        el.hidden = true
        return
      }
      placed.push([u, v])
      el.style.left = u.toFixed(1) + 'px'
      el.style.top = v.toFixed(1) + 'px'
    }

    for (const a of s.actorList) {
      const el = tagRoot.querySelector<HTMLElement>(`[data-tag="${a.def.id}"]`)
      if (!el) continue
      const dead = s.dead.has(a.def.id)
      const showTag = !dead && (a.def.target || (vision && (!!a.def.job || a.priority === 'P1')))
      el.classList.toggle('panic', a.priority === 'P1')
      placeTag(el, a.pos[0], a.pos[1] + 1.95, a.pos[2], showTag)
    }
  }

  return {
    resetCamera,
    setFollow,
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
  }
}

export type BlockWorld = ReturnType<typeof createBlockWorld>
