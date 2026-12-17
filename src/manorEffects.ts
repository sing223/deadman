import * as T from 'three'
import type { Quality } from './effects.ts'
import type { DeathType } from './simInterface.ts'

function decal(scene: T.Scene, upper: boolean) {
  const canvas = document.createElement('canvas')
  const size = upper ? 512 : 1024,
    w = upper ? 32 : 64,
    d = upper ? 32 : 64,
    z = upper ? -9.5 : 0
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const u = (x: number) => Math.round((x / w + 0.5) * size)
  const v = (a: number) => Math.round(((a - z) / d + 0.5) * size)
  if (upper) {
    // Share one texture between the gallery and the overhang, clipping the atrium and wings.
    ctx.rect(u(-15.5), 0, u(15.5) - u(-15.5), v(1.5))
    ctx.rect(u(-8), v(1.5), u(8) - u(-8), size - v(1.5))
    ctx.rect(u(-8.5), v(-19.5), u(8.5) - u(-8.5), v(-2.5) - v(-19.5))
    ctx.clip('evenodd')
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = map.minFilter = T.NearestFilter
  map.generateMipmaps = false
  const plane = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  )
  plane.rotation.x = -Math.PI / 2
  plane.position.set(0, upper ? 4.235 : 0.035, z)
  plane.visible = false
  scene.add(plane)
  let dirty = false,
    marks = 0
  return {
    plane,
    get marks() {
      return marks
    },
    pixel(x: number, z: number, color: string, side: number) {
      ctx.fillStyle = color
      ctx.fillRect(u(x) - (side >> 1), v(z) - (side >> 1), side, side)
      dirty = true
      marks++
    },
    draw(visible: boolean) {
      plane.visible = visible && marks > 0
      if (dirty) map.needsUpdate = true
      dirty = false
    },
    clear() {
      ctx.clearRect(0, 0, size, size)
      dirty = true
      marks = 0
      plane.visible = false
    },
  }
}

const blood = [0xbd1128, 0x810a21, 0xdd1b39, 0x680f19, 0xffebc4]
const fire = [0xff6e19, 0xffbc2d, 0xffea84, 0x28272f, 0x211d20, 0xbc0f2a, 0xffe3ce]
const spark = [0x64eaff, 0xffea77, 0x251f29, 0xff7e31]
const wood = [0xb27237, 0x885331, 0xf3bb4b, 0xa4efff]
const marble = [0xfff4d4, 0xc7ad90, 0xffedcb, 0xf7b44c]
const water = [0x76ebff, 0xcff8ff, 0x38b9f5, 0xffffff]
const stars = [0xff315f, 0xffca35, 0x49efff, 0xc15aff, 0xff61bd, 0xfff4bc]
const dust = [0xb3a690, 0xc9c1b9, 0x9b968a]
const tau = 2 * Math.PI
const capacity = 1536
const enum Motion {
  Ballistic,
  Blood,
  Float,
  Splinter,
  Firework,
}

export function createManorEffects(scene: T.Scene) {
  const decal1F = decal(scene, false),
    decal2F = decal(scene, true)
  const pool = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), capacity)
  pool.frustumCulled = false
  pool.count = 0
  scene.add(pool)
  const helper = new T.Object3D(),
    color = new T.Color()
  pool.setColorAt(0, color)
  const slots = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    color: 0,
    size: 0,
    age: 0,
    life: 0,
    mode: Motion.Ballistic as Motion,
  }))
  let count = 0,
    cursor = 0,
    seed = 42
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    c: number,
    size: number,
    life: number,
    mode: Motion,
  ) {
    const p = slots[count < capacity ? count++ : cursor++ % capacity]
    p.x = x
    p.y = y
    p.z = z
    p.vx = vx
    p.vy = vy
    p.vz = vz
    p.color = c
    p.size = size
    p.life = life
    p.age = 0
    p.mode = mode
  }
  function scatter(
    x: number,
    y: number,
    z: number,
    n: number,
    palette: number[],
    speed: number,
    dir?: T.Vector3,
  ) {
    for (let i = 0; i < n; i++) {
      const a = rand() * tau,
        r = (0.16 + 0.84 * rand()) * speed
      const c = palette[i % palette.length]
      const floating = palette === dust || c === 0x28272f || c === 0x211d20
      const mode = dir
        ? Motion.Splinter
        : floating
          ? Motion.Float
          : palette === blood && c !== 0xffebc4
            ? Motion.Blood
            : Motion.Ballistic
      emit(
        x,
        y,
        z,
        Math.sin(a) * r + (dir?.x ?? 0) * 4,
        0.5 + rand() * speed * 0.78,
        Math.cos(a) * r + (dir?.z ?? 0) * 4,
        c,
        (0.55 + rand()) * (floating ? 0.25 : palette === fire ? 0.15 : 0.084),
        1.42 + rand() * 0.62,
        mode,
      )
    }
  }
  function stain(x: number, z: number, radius: number, n: number, char = false, ring = false) {
    for (let i = 0; i < n; i++) {
      const a = rand() * tau,
        r = radius * (ring ? 0.68 + 0.32 * rand() : rand() ** 1.7)
      decal1F.pixel(
        x + Math.sin(a) * r,
        z + Math.cos(a) * r,
        char ? '#211920ad' : i % 3 ? '#9c0921eb' : '#670a17cc',
        Math.ceil(2 + rand() * 7 * (1 - r / radius)),
      )
    }
  }
  function burst(x: number, z: number, type: DeathType, q: Quality) {
    if (!q.particles) return
    const electric = type === 'electrocute'
    stain(x, z, 1.21, 48, electric)
    scatter(x, electric ? 1 : 0.41, z, q.simple ? 18 : 52, electric ? spark : blood, 4)
  }
  function smoke(p: T.Vector3) {
    emit(
      p.x,
      p.y + 0.16,
      p.z,
      rand() * 0.26,
      0.68 + rand() * 0.42,
      rand() * 0.31,
      0x36333b,
      0.16,
      1.5,
      Motion.Float,
    )
  }
  function cigar(p: T.Vector3) {
    emit(
      p.x,
      p.y,
      p.z,
      rand() * 0.12,
      0.36,
      rand() * 0.11,
      rand() < 0.22 ? 0xfe7536 : 0xb8b2ab,
      0.042,
      0.87,
      Motion.Float,
    )
  }
  function spray(p: T.Vector3, d: T.Vector3, strong: boolean) {
    const s = strong ? 4.8 : 1.7
    for (let i = 0; i < (strong ? 3 : 1); i++)
      emit(
        p.x,
        p.y,
        p.z,
        d.x * s + rand() - 0.5,
        Math.max(d.y * s, 0.5) + rand(),
        d.z * s + rand() - 0.5,
        blood[i],
        0.048 + 0.057 * rand(),
        2.4,
        Motion.Blood,
      )
  }
  function dustCloud(x: number, z: number, q: Quality) {
    if (q.particles) scatter(x, 0.15, z, 40, dust, 2)
  }
  function shatterWood(p: T.Vector3, d: T.Vector3, q: Quality) {
    if (!q.particles) return
    if (p.z > 0) scatter(p.x, p.y, 6.45, 36, marble, 3, d)
    else scatter(8.5, p.y, p.z, 28, wood, 3, d)
  }
  function fireworkTrail(x: number, y: number, z: number, q: Quality) {
    if (!q.particles) return
    emit(x, y, z, 0, 1.6, 0, 0xfff8bf, 0.24, 0.28, Motion.Firework)
    for (let i = 0; i < (q.simple ? 1 : 3); i++)
      emit(x, y, z, rand() - 0.5, -rand(), rand() - 0.5, 0xffb32c, 0.14, 0.55, Motion.Firework)
  }
  function fireworkBurst(x: number, y: number, z: number, q: Quality) {
    if (!q.particles) return
    // Distribute rays on a sphere. Slower sparks trace each bright tip back to the core.
    const rays = q.simple ? 18 : 48
    const spin = rand() * tau
    for (let i = 0; i < rays; i++) {
      const a = spin + i * 2.399963
      const up = (2 * i + 1) / rays - 1
      const r = Math.sqrt(1 - up * up)
      const speed = 5.5 + 2.5 * rand()
      const tint = stars[i % stars.length]
      for (let j = 0; j < 4; j++) {
        const v = speed * (1 - j * 0.16)
        emit(
          x,
          y,
          z,
          Math.cos(a) * r * v,
          up * v,
          Math.sin(a) * r * v,
          j === 3 ? 0xffd060 : tint,
          0.26 - j * 0.04,
          1.48 - j * 0.2,
          Motion.Firework,
        )
      }
    }
  }
  function skullSmash(p: T.Vector3, q: Quality) {
    if (!q.particles) return
    stain(p.x, p.z, 1.94, 165)
    scatter(p.x, p.y, p.z, 72, blood, 7.5)
  }
  function explosionBurst(p: T.Vector3, q: Quality) {
    if (!q.particles) return
    stain(p.x, p.z, 3, 208, true)
    stain(p.x, p.z, 1.94, 80, false, true)
    scatter(p.x, 0.66, p.z, 110, fire, 9.1)
  }
  function waterSplash(p: T.Vector3, q: Quality, strong = false) {
    if (!q.particles) return
    const n = q.simple ? (strong ? 10 : 4) : strong ? 28 : 9
    for (let i = 0; i < n; i++) {
      const a = rand() * tau,
        r = (0.18 + 0.82 * rand()) * (strong ? 2.4 : 1.15)
      emit(
        p.x + (rand() - 0.5) * 0.25,
        p.y,
        p.z + (rand() - 0.5) * 0.25,
        Math.sin(a) * r,
        (strong ? 1.8 : 1.0) + rand() * (strong ? 2.2 : 1.3),
        Math.cos(a) * r,
        water[i % water.length],
        (strong ? 0.075 : 0.055) + rand() * 0.04,
        0.55 + rand() * 0.45,
        Motion.Ballistic,
      )
    }
  }
  function step(dt: number, skyDt = dt) {
    for (let i = count - 1; i >= 0; i--) {
      const p = slots[i]
      const firework = p.mode === Motion.Firework
      const elapsed = firework ? skyDt : dt
      if (!elapsed) continue
      p.age += elapsed
      if (p.age >= p.life) {
        slots[i] = slots[--count]
        slots[count] = p
        continue
      }
      if (firework) {
        p.vx *= 0.985
        p.vy = p.vy * 0.985 - 2.6 * elapsed
        p.vz *= 0.985
        p.x += p.vx * elapsed
        p.y += p.vy * elapsed
        p.z += p.vz * elapsed
        continue
      }
      const floating = p.mode === Motion.Float
      if (!floating) p.vy -= 9.81 * dt
      p.x += p.vx * dt
      p.z += p.vz * dt
      const upper =
        p.y >= 4.2 &&
        ((Math.abs(p.x) <= 8 && p.z > 1.5 && p.z <= 6.5) ||
          (Math.abs(p.x) <= 15.5 &&
            p.z >= -25.5 &&
            p.z <= 1.5 &&
            (Math.abs(p.x) >= 8.5 || p.z <= -19.5 || p.z >= -2.5)))
      p.y += p.vy * dt
      const ground = upper ? 4.2 : 0
      if (!floating && p.y <= ground + 0.04) {
        if (p.mode === Motion.Blood) {
          const canvas = upper ? decal2F : decal1F
          canvas.pixel(p.x, p.z, '#89091adf', 2)
          p.mode = Motion.Ballistic
        }
        p.y = ground + 0.04
        p.vy = 0
        p.vx *= 0.79
        p.vz *= 0.79
      }
    }
  }
  function draw(q: Quality, upperVisible: boolean) {
    decal1F.draw(q.particles)
    decal2F.draw(q.particles && upperVisible)
    let n = 0
    if (q.particles)
      for (let i = 0; i < count; i++) {
        const p = slots[i]
        const size = p.size * (1 - (0.84 * p.age) / p.life)
        helper.position.set(p.x, p.y, p.z)
        helper.scale.set(size, p.mode === Motion.Splinter ? size * 3 : size, size)
        helper.rotation.set(i + p.age * 5, p.age * 4, i * 0.42)
        helper.updateMatrix()
        pool.setMatrixAt(n, helper.matrix)
        pool.setColorAt(n++, color.setHex(p.color))
      }
    pool.visible = n > 0
    pool.count = n
    if (n) pool.instanceMatrix.needsUpdate = pool.instanceColor!.needsUpdate = true
  }
  function clear() {
    count = cursor = pool.count = 0
    seed = 42
    decal1F.clear()
    decal2F.clear()
  }
  return {
    burst,
    spray,
    smoke,
    dustCloud,
    shatterWood,
    fireworkBurst,
    fireworkTrail,
    skullSmash,
    explosionBurst,
    waterSplash,
    cigar,
    clear,
    step,
    draw,
    stats: () => ({
      marks: decal1F.marks + decal2F.marks,
      particles: pool.count,
      marks2F: decal2F.marks,
    }),
  }
}
