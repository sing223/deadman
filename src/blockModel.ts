import * as T from 'three'
import type { BlockLevel, DeviceId } from './blockSim.ts'

const C = {
  white: 0xf4f6f4,
  pearl: 0xd5dde4,
  silver: 0xaab6c2,
  steel: 0x647488,
  ink: 0x2a3444,
  gold: 0xffb82e,
  hazard: 0xff9f1c,
  red: 0xe04444,
  blue: 0x3b8ed6,
  water: 0x36b5e5,
  wood: 0xb7885a,
  woodDark: 0x8a5f3b,
  paint: 0xffd23f,
  glass: 0x7fd2f2,
  cafeWall: 0xf2ece1,
  awningA: 0xc9554d,
}

const cube = new T.BoxGeometry()
const matte = new T.MeshStandardMaterial({ roughness: 0.9 })

// A separate seed keeps decorative variation deterministic across retries.
function noise(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}

function grain(kind: 'stone' | 'road' | 'wood') {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  canvas.width = canvas.height = 64
  const rand = noise(913)
  for (let y = 0; y < 64; y++) {
    const stripe = kind === 'wood' ? rand() * 30 + (y % 19 === 0 ? 24 : 0) : 0
    for (let x = 0; x < 64; ) {
      const w = kind === 'wood' ? 3 + Math.floor(rand() * 11) : 1
      const v = Math.floor(
        255 - stripe - rand() * (kind === 'road' ? 60 : 27) - (rand() < 0.04 ? 38 : 0),
      )
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.fillRect(x, y, w, 1)
      x += w
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.NearestFilter
  map.minFilter = T.NearestMipmapLinearFilter
  const mat = new T.MeshStandardMaterial({ map, roughness: 0.94 })
  // Tile by face dimensions in metres. Keep the built-in instanceColor and lighting path.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `
      #include <uv_vertex>
      vec3 dims = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vec2 face = vec2(abs(normal.x)>0.5 ? dims.z : dims.x, abs(normal.y)>0.5 ? dims.z : dims.y);
      vMapUv = uv * face / 2.4;
    `,
    )
  }
  return mat
}

function contactShadows(parent: T.Object3D) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  for (let i = 1; i < 16; i++) {
    ctx.fillStyle = `rgba(22,29,48,${0.065 * Math.min(1, i / 8)})`
    ctx.fillRect(i, i, 64 - 2 * i, 64 - 2 * i)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const offsets: T.Matrix4[] = []
  function shade(x: number, z: number, w: number, d: number, y = 0.027) {
    offsets.push(
      new T.Matrix4()
        .makeRotationX(-Math.PI / 2)
        .scale(new T.Vector3(w, d, 1))
        .setPosition(x, y, z),
    )
  }
  function build() {
    const mesh = new T.InstancedMesh(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
      offsets.length,
    )
    offsets.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.renderOrder = -2
    parent.add(mesh)
    return mesh
  }
  return { shade, build }
}

// A revolved cross section combines a raised inner lip, falloff skirt and travelling outer rim.
// Only the outer vertices move. All devices share the same vertex and morph buffers.
function haloGeometry() {
  const profile = [
    // radius, height, opacity, brightness, outward travel
    [0.36, 0, 0, 1, 0],
    [0.69, 0, 0.21, 1, 0],
    [0.73, 0, 0.7, 0.06, 0],
    [0.75, 0.072, 1, 1, 0],
    [0.85, 0.072, 1, 1, 0],
    [0.87, 0, 0.76, 0.05, 0],
    [0.92, 0, 0.18, 1, 0],
    [0.96, 0, 0.12, 1, 0.13],
    [0.98, 0.018, 0.88, 1, 0.13],
    [1.048, 0.018, 0.88, 1, 0.13],
    [1.06, 0, 0.18, 1, 0.13],
    [1.23, 0, 0, 1, 0.13],
  ]
  const geo = new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r, y)),
    64,
  )
  const colors = [],
    travel = []
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const [r, , opacity, c, delta] = profile[i % profile.length]
    colors.push(c, c, c, opacity)
    travel.push((p.getX(i) * delta) / r, 0, (p.getZ(i) * delta) / r)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = [new T.Float32BufferAttribute(travel, 3)]
  return geo
}

function deviceHalos(scene: T.Scene) {
  const geometry = haloGeometry()
  const cylinder = new T.CylinderGeometry(1, 1, 1, 32)
  const proxy = new T.MeshBasicMaterial({
    visible: false,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
  const pickables: {
    id: DeviceId
    obj: T.Object3D
    halo: T.Group
    ring: T.Mesh<T.LatheGeometry, T.MeshBasicMaterial>
    hit: T.Mesh
    state: string
  }[] = []
  function add(id: DeviceId, obj: T.Object3D, y: number, r: number) {
    const halo = new T.Group()
    halo.position.set(obj.position.x, y, obj.position.z)
    halo.scale.setScalar(r)
    // Visible through scaffolding, with depth writes disabled even on sloped surfaces.
    const mat = new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    const ring = new T.Mesh(geometry, mat)
    ring.renderOrder = 6
    const hit = new T.Mesh(cylinder, proxy)
    hit.scale.set(1.31, 0.24, 1.31)
    halo.add(ring, hit)
    scene.add(halo)
    pickables.push({ id, obj, halo, ring, hit, state: '就绪' })
  }
  return { add, pickables }
}

function makeBatch(parent: T.Object3D, mat: T.Material = matte) {
  const items: { matrix: T.Matrix4; color: number }[] = []
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color = C.white,
    ry = 0,
    rx = 0,
    rz = 0,
  ) {
    const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
    m.scale(new T.Vector3(w, h, d)).setPosition(x, y, z)
    items.push({ matrix: m, color })
  }
  function build(cast = true, receive = true) {
    const mesh = new T.InstancedMesh(cube, mat, items.length)
    items.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, new T.Color(color))
    })
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    parent.add(mesh)
    return mesh
  }
  return { box, build }
}

export type BlockProps = {
  staticMeshes: T.Mesh[]
  clamp: T.Object3D
  craneSwitch: T.Object3D
  glass: T.Object3D
  hydrant: T.Object3D
  puddle: T.Mesh
  powerbox: T.Object3D
  electricArc: T.Group
  sawGuard: T.Object3D
  sawBlade: T.Object3D
  paintBucket: T.Object3D
  paintSpill: T.Mesh
  trafficLight: T.Object3D
  trafficLamp: T.Mesh
  barricade: T.Object3D
  truck: T.Group
  pickables: ReturnType<typeof deviceHalos>['pickables']
}

export function buildBlockScene(scene: T.Scene, level: BlockLevel): BlockProps {
  const rand = noise(257)
  const stone = makeBatch(scene, grain('stone'))
  const road = makeBatch(scene, grain('road'))
  const wood = makeBatch(scene, grain('wood'))
  const lights = makeBatch(scene, new T.MeshBasicMaterial({ toneMapped: false }))
  const ao = contactShadows(scene)
  const { shade } = ao
  const { box: b } = stone
  const timber = wood.box
  const pi = Math.PI
  function beam(
    x: number,
    y: number,
    z: number,
    ex: number,
    ey: number,
    ez: number,
    t: number,
    color: number,
  ) {
    const len = Math.hypot(ex - x, ey - y, ez - z)
    b(
      (x + ex) / 2,
      (y + ey) / 2,
      (z + ez) / 2,
      t,
      t,
      len,
      color,
      Math.atan2(ex - x, ez - z),
      -Math.asin((ey - y) / len),
    )
  }
  // Paving and road markings sit below the simulation's ground overlays.
  b(0, -0.55, 0, 32.32, 0.38, 32.32, 0x455367)
  b(0, -0.26, 0, 32, 0.2, 32, 0x988979)
  for (const [start, end, rows] of [
    [-16, 8.24, 24],
    [12.76, 16, 3],
  ]) {
    const step = (end - start) / rows
    b(0, -0.1, (start + end) / 2, 32, 0.13, end - start, 0x897f74)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < 32; i++) {
        const tones = [0xddd5c6, 0xd8d2c6, 0xe1dacf, 0xd5cfc4, 0xe0d6c7]
        b(
          i - 15.5,
          -0.04,
          start + (j + 0.5) * step,
          0.99,
          0.08,
          step - 0.012,
          tones[Math.floor(rand() * tones.length)],
        )
      }
  }
  shade(0, 0, 38, 38, -0.79)
  road.box(0, -0.12, 10.5, 32, 0.1, 4.2, 0x59606a)
  for (const side of [-1, 1]) {
    const z = 10.5 + side * 1.86
    for (let i = 0; i < 32; i++)
      b(i - 15.5, -0.052, 10.5 + side * 2.14, 0.986, 0.14, 0.26, i % 3 ? 0xe8decf : 0xd4c9b5)
    shade(0, z, 32, 0.54, -0.066)
    for (const x of [-10, -1.8, 7.8, 14.2]) {
      b(x, -0.06, z, 0.84, 0.03, 0.4, C.ink)
      for (let i = -4; i <= 4; i++) b(x + i * 0.087, -0.035, z, 0.042, 0.026, 0.39, C.steel)
    }
    for (const x of [-0.72, 3.52]) {
      if (side < 0 && x > 0) continue
      const bz = 10.5 + side * 2.52
      b(x, 0.39, bz, 0.17, 0.78, 0.17, C.ink)
      b(x, 0.63, bz, 0.18, 0.13, 0.18, C.gold)
      shade(x, bz, 0.65, 0.65)
    }
  }
  for (let x = -15; x <= 15; x += 2.6)
    if (Math.abs(x - 1.5) > 2.2) road.box(x, -0.058, 10.5, 1.32, 0.03, 0.12, 0xffdfa0)
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 10; i++) {
      road.box(
        0.06 + i * 0.32,
        -0.059,
        8.95 + j * 0.62,
        0.316,
        0.026,
        0.29 + rand() * 0.045,
        rand() < 0.16 ? 0xc8c6b9 : C.white,
      )
    }
  road.box(-8.3, 0.008, -8.5, 13.4, 0.02, 11.2, 0xc6b8a3)
  road.box(-10.2, 0.008, 4.8, 8.6, 0.02, 6.8, 0xd4bfa0)
  for (let i = 0; i < 22; i++)
    timber(8.6, 0.01, -7.77 + i * 0.245, 8.8, 0.025, 0.233, i % 4 ? 0xcc9d70 : 0xd6ae89)

  // Portacabin shell leaves the office-to-door route open through the east wall.
  b(-14.38, 1.65, -11, 0.24, 3.3, 5, C.pearl)
  for (const z of [-13.38, -8.62]) b(-11.5, 1.65, z, 6, 3.3, 0.24, C.pearl)
  for (const z of [-12.58, -9.42]) b(-8.62, 1.65, z, 0.24, 3.3, 1.84, C.pearl)
  b(-8.62, 2.85, -11, 0.24, 0.9, 1.36, C.steel)
  b(-11.5, 3.32, -11, 6.16, 0.16, 5.15, 0x8294a2)
  for (let i = 0; i < 24; i++) {
    const x = -14.44 + i * 0.25
    b(x, 1.65, -8.47, 0.045, 3.28, 0.075, 0xb0becb)
    const z = -13.42 + i * 0.25
    if (z < -8.5 && Math.abs(z + 11) > 0.72) b(-8.48, 1.65, z, 0.07, 3.28, 0.05, C.silver)
  }
  for (const z of [-11.67, -10.33]) b(-8.45, 1.2, z, 0.17, 2.4, 0.12, C.ink)
  b(-8.08, 2.46, -11, 1.14, 0.12, 1.83, 0x497495, 0, 0, -0.08)
  for (let i = 0; i < 2; i++) b(-8.39 + i * 0.32, 0.03, -11, 0.32, 0.12 - i * 0.06, 1.42, C.steel)
  for (const x of [-13.02, -10.48]) {
    b(x, 1.79, -8.4, 2.13, 1.56, 0.22, 0x354658)
    for (const side of [-1, 1]) {
      b(x + side * 0.48, 1.8, -8.28, 0.9, 1.32, 0.06, 0x48758b)
      b(x + side * 0.48, 2.2, -8.24, 0.89, 0.35, 0.04, 0x96c7db)
      b(x, 1.79 + side * 0.76, -8.25, 2.24, 0.12, 0.33, C.white)
      b(x + side * 1.01, 1.79, -8.25, 0.11, 1.52, 0.31, C.white)
    }
  }
  shade(-11.5, -8.5, 7.3, 1.1)
  shade(-8.5, -11, 1.15, 6.2)
  function roof(x: number, y: number, z: number, w: number, d: number, color: number) {
    for (const s of [-1, 1]) {
      b(x, y + 0.14, z + (s * d) / 2, w + 0.12, 0.28, 0.12, color)
      b(x + (s * w) / 2, y + 0.14, z, 0.12, 0.28, d, color)
    }
    const vx = x - w * 0.22
    b(vx, y + 0.41, z, 1.5, 0.82, 1.13, C.pearl)
    for (let j = 0; j < 8; j++) b(vx, y + 0.13 + j * 0.08, z + 0.57, 1.28, 0.047, 0.08, C.ink)
    for (let j = 0; j < 9; j++) b(vx - 0.56 + j * 0.14, y + 0.83, z, 0.08, 0.03, 0.86, C.steel)
    b(x + 0.3, y + 0.28, z, w * 0.49, 0.4, 0.47, C.silver)
    for (let j = 0; j < 5; j++) b(x + 0.1 + j * 0.41, y + 0.28, z, 0.055, 0.45, 0.5, C.steel)
    b(x + w * 0.25, y + 0.68, z, 0.52, 1.36, 0.53, C.steel)
    b(x + w * 0.25, y + 1.4, z, 0.67, 0.13, 0.68, C.silver)
  }
  roof(-11.5, 3.4, -11, 6, 5, C.steel)

  // A pedestrian gate at the intersection with N_SITE_W — N_ELEC_SHED.
  for (const [x, start, end] of [
    [-8.7, -8.5, -6.35],
    [-8.7, -4.85, -3.5],
    [-1.5, -7.84, -3.8],
  ]) {
    const n = Math.ceil((end - start) / 0.31),
      step = (end - start) / n
    for (let i = 0; i < n; i++) {
      const z = start + (i + 0.5) * step
      timber(x, 1.26, z, 0.18, 2.48, step - 0.012, i % 3 ? 0xad7646 : 0xc78e54)
      for (const side of [-1, 1]) b(x + side * 0.113, 0.65, z, 0.034, 0.33, 0.14, C.ink, 0, 0.54)
    }
    b(x, 0.65, (start + end) / 2, 0.217, 0.36, end - start, C.gold)
    b(x, 2.48, (start + end) / 2, 0.28, 0.13, end - start, C.woodDark)
    const count = Math.ceil((end - start) / 1.6)
    for (let i = 0; i <= count; i++) {
      const z = start + 0.14 + ((end - start - 0.28) * i) / count
      b(x, 1.29, z, 0.27, 2.58, 0.16, C.woodDark)
      b(x, 0.18, z, 0.56, 0.36, 0.44, C.steel)
    }
    shade(x, (start + end) / 2, 1.1, end - start + 0.55)
  }
  b(-8.7, 2.33, -5.6, 0.24, 0.44, 1.52, C.woodDark)
  b(-1.5, 2.33, -8.67, 0.24, 0.44, 1.66, C.woodDark)
  b(-1.5, 1.25, -9.43, 0.21, 2.5, 0.14, C.woodDark)
  // Bracing stays above head height across the west approach. Leave the catwalk landing clear.
  for (const x of [-6.52, -2.2]) {
    for (const z of [-8, -4]) {
      b(x, 2.52, z, 0.14, 5.04, 0.14, C.hazard)
      b(x, 0.13, z, 0.31, 0.26, 0.31, C.steel)
      shade(x, z, 1.04, 1.04)
      for (const y of [0.4, 2.15, 3.1, 4.75]) b(x, y, z, 0.22, 0.14, 0.22, C.ink)
      lights.box(x, 5.1, z, 0.16, 0.16, 0.16, 0xff5528)
    }
    for (const y of [2.15, 4.75]) {
      b(x, y, -6, 0.14, 0.12, 4.12, C.steel)
      for (const side of [-1, 1]) {
        if (y === 2.15 && x < -4) continue
        beam(x, y - 1.98, -6 + side * 2, x, y, -6 - side * 2, 0.08, C.silver)
      }
    }
    for (const y of [2.94, 3.32]) b(x, y, -3.45, 0.08, 0.08, 1.18, C.gold)
    b(x, 2.73, -2.92, 0.1, 1.28, 0.1, C.ink)
  }
  for (const z of [-8, -4]) b(-4.36, 4.75, z, 4.52, 0.19, 0.19, C.gold)
  // Open the centre of the deck for the rising edge to N_SCAFF_TOP.
  for (let i = 0; i < 5; i++) {
    const z = -3.96 + i * 0.23
    timber(-5.52, 2.13, z, 2.2, 0.14, 0.22, i % 2 ? C.wood : 0xcd9865)
    timber(-2.84, 2.13, z, 1.48, 0.14, 0.22, i % 2 ? C.wood : 0xcd9865)
  }
  timber(-4, 2.13, -3.04, 0.84, 0.14, 0.24, C.wood)
  for (let i = 0; i < 8; i++) b(-5.45, 0.23 + i * 0.26, -3.02, 0.56, 0.044, 0.06, C.steel)
  for (const x of [-5.74, -5.16]) b(x, 1.08, -3.02, 0.05, 2.16, 0.08, C.steel)
  for (const y of [2.92, 3.31]) b(-4.36, y, -2.92, 4.37, 0.07, 0.08, C.gold)
  for (const side of [-1, 1]) {
    const x = -4 + side * 0.26
    for (const y of [4.92, 5.5]) b(x, y, -6.44, 0.1, 0.11, 5.88, C.hazard)
    for (let j = 0; j < 12; j++) {
      const z = -9.32 + j * 0.48
      beam(x, j % 2 ? 5.5 : 4.92, z, x, j % 2 ? 4.92 : 5.5, z + 0.48, 0.08, C.gold)
    }
    b(x, 4.54, -6, 0.043, 1.12, 0.043, C.ink)
    b(x, 4.96, -6, 0.16, 0.42, 0.42, C.ink)
    b(x, 4.96, -6, 0.18, 0.22, 0.22, C.silver)
  }
  for (let i = 0; i < 3; i++) b(-4, 4.7 + i * 0.26, -9.02, 1.1, 0.24, 0.82, C.steel)
  b(-4.67, 3.29, -7.8, 0.08, 3.04, 0.08, C.ink)
  // Pallets and bundled stock use the unused perimeter of the pad.
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 5; j++) {
      b(
        -14.15 + i * 0.39 + (j % 2) * 0.12,
        0.14 + j * 0.22,
        -3.79,
        0.375,
        0.21,
        0.76,
        i % 3 ? 0xbc5739 : 0xd4774c,
      )
    }
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 3; i++) {
      b(-7.1 + i * 0.73, 0.15 + j * 0.24, -13.1, 0.7, 0.22, 1.12, 0xddd3bb, rand() * 0.12)
      b(-7.1 + i * 0.73, 0.15 + j * 0.24, -12.53, 0.45, 0.08, 0.04, C.red)
    }
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 4 - j; i++) {
      const x = -14.32 + i * 0.36 + j * 0.18
      b(x, 0.22 + j * 0.34, -6.42, 0.34, 0.34, 2.54, C.steel)
      b(x, 0.22 + j * 0.34, -5.14, 0.23, 0.23, 0.026, C.ink)
    }
  for (const [x, z] of [
    [-5.88, -3.77],
    [-7.46, -3.7],
    [-2.1, -10.95],
    [-12, -6.81],
  ]) {
    b(x, 0.07, z, 0.46, 0.11, 0.46, C.ink)
    for (let i = 0; i < 4; i++)
      b(x, 0.18 + i * 0.13, z, 0.34 - i * 0.07, 0.14, 0.34 - i * 0.07, i === 2 ? C.white : 0xff631e)
  }
  for (let i = 0; i < 75; i++) {
    const size = 0.04 + rand() * 0.14
    b(
      -14.8 + rand() * 5,
      0.04,
      -3.95 + rand(),
      size,
      0.09,
      size * 0.76,
      i % 3 ? C.steel : C.pearl,
      rand(),
    )
  }

  // Stucco shell and deep reveals, with a lit pastry counter behind the glazing.
  b(9, 1.8, -11.02, 9, 3.6, 4.96, C.cafeWall)
  b(9, 3.47, -10.75, 9.22, 0.26, 5.7, 0xffe6bd)
  b(9, 0.16, -10.75, 9, 0.32, 5.5, 0x875d4a)
  for (const x of [4.87, 11.21, 13.19]) b(x, 1.76, -8.27, 0.62, 3.52, 0.54, 0xffedca)
  b(9, 2.98, -8.27, 9, 0.9, 0.54, 0xffedca)
  roof(9, 3.6, -10.75, 9, 5.5, 0xe2c9ac)
  for (const [x, w] of [
    [8.04, 5.68],
    [12.2, 1.4],
  ]) {
    lights.box(x, 1.48, -8.51, w, 2.18, 0.05, 0xffbb61)
    for (const side of [-1, 1]) timber(x + (side * w) / 2, 1.46, -7.99, 0.13, 2.32, 0.26, 0x603e32)
    for (const y of [0.44, 2.06, 2.53]) timber(x, y, -7.99, w, 0.1, 0.26, 0x603e32)
  }
  for (let j = 0; j < 5; j++) {
    const x = 5.74 + j * 1.15
    b(x, 1.51, -8.28, 0.97, 0.98, 0.06, 0xa65d34)
    timber(x, 1.49, -8.13, 1.04, 0.052, 0.29, C.woodDark)
    for (let i = 0; i < 4; i++)
      b(x - 0.38 + i * 0.24, 1.64, -8.1, 0.13, 0.25, 0.13, i % 2 ? C.white : C.gold)
    if (j < 4) b(x + 0.58, 1.65, -7.98, 0.076, 1.68, 0.14, 0x563832)
    lights.box(x, 1.95, -8.12, 0.34, 0.14, 0.24, 0xffebac)
  }
  timber(8, 0.54, -7.82, 5.7, 1.08, 0.48, 0x704235)
  for (let i = 0; i < 28; i++) timber(5.25 + i * 0.205, 0.54, -7.56, 0.14, 0.93, 0.07, C.wood)
  b(8, 1.1, -7.72, 5.88, 0.12, 0.78, C.white)
  timber(12.2, 0.63, -8, 1.31, 1.26, 0.17, C.woodDark)
  b(12.64, 1.16, -7.83, 0.12, 0.12, 0.22, C.gold)
  for (let j = 0; j < 16; j++) {
    const x = 5.02 + j * 0.53,
      color = j % 2 ? 0xffedca : C.awningA
    b(x, 2.84, -7.19, 0.53, 0.095, 1.87, color, 0, 0.28)
    b(x, 2.48, -6.3, 0.52, 0.28, 0.08, color)
  }
  for (const x of [4.88, 11.17, 13.1]) beam(x, 2.05, -8, x, 2.54, -6.34, 0.065, C.ink)
  // Raised CAFE pixel sign on roof edge
  const glyphs = [
    '1111/1000/1000/1000/1111',
    '0110/1001/1111/1001/1001',
    '1111/1000/1110/1000/1000',
    '1111/1000/1110/1000/1111',
  ]
  glyphs.forEach((glyph, i) =>
    glyph.split('/').forEach((row, j) =>
      [...row].forEach((p, k) => {
        if (p === '1') b(7.1 + i * 0.85 + k * 0.15, 4.0 - j * 0.15, -7.68, 0.14, 0.14, 0.14, C.ink)
      }),
    ),
  )
  shade(9, -7.75, 11.6, 1.44)
  shade(13.45, -10.75, 1.52, 7.5)
  for (const [x, z] of [
    [5.83, -5.3],
    [9.55, -2.61],
  ]) {
    b(x, 0.43, z, 0.13, 0.86, 0.13, C.ink)
    timber(x, 0.9, z, 1.14, 0.1, 1.04, C.wood)
    shade(x, z, 1.52, 1.38)
    for (const side of [-1, 1]) {
      timber(x + side * 0.84, 0.49, z, 0.44, 0.08, 0.48, C.wood)
      timber(x + side * 1.04, 0.71, z, 0.08, 0.46, 0.47, C.woodDark)
      for (const dz of [-0.18, 0.18]) b(x + side * 0.84, 0.25, z + dz, 0.34, 0.5, 0.065, C.ink)
      b(x + side * 0.31, 0.98, z, 0.28, 0.05, 0.28, C.white)
      b(x + side * 0.31, 1.08, z, 0.156, 0.18, 0.156, C.white)
      b(x + side * 0.31, 1.175, z, 0.115, 0.012, 0.115, C.woodDark)
    }
    if (x < 7) continue
    b(x, 1.78, z, 0.07, 2.04, 0.07, C.ink)
    for (let j = 0; j < 5; j++) {
      const w = 2.44 - j * 0.46
      b(x, 2.4 + j * 0.09, z, w, 0.1, w, j === 1 ? 0xffedca : 0xc94436, pi / 4)
    }
    for (let i = 0; i < 8; i++)
      beam(
        x,
        2.65,
        z,
        x + 1.24 * Math.sin((i * pi) / 4),
        2.32,
        z + 1.24 * Math.cos((i * pi) / 4),
        0.045,
        C.woodDark,
      )
  }
  // Keep signage outside the diagonal approaches from the plaza.
  for (const [x, z] of [
    [3.12, -4.5],
    [8.7, 8],
  ]) {
    b(x, 1.52, z, 1.26, 0.79, 0.12, C.white)
    b(x, 1.52, z + 0.07, 1.14, 0.68, 0.06, 0x26669b)
    b(x, 1.52, z + 0.11, 0.79, 0.095, 0.04, C.white)
    for (const s of [-1, 1])
      b(x + 0.31, 1.52 + s * 0.1, z + 0.11, 0.32, 0.08, 0.04, C.white, 0, 0, -s * 0.8)
    b(x, 0.64, z, 0.1, 1.28, 0.1, C.steel)
  }

  timber(-13.5, 1.32, 6.5, 2, 2.64, 4, C.woodDark)
  for (let i = 0; i < 16; i++)
    timber(-12.5, 1.31, 4.63 + i * 0.25, 0.05, 2.62, 0.23, i % 2 ? C.wood : 0xaf7645)
  timber(-12.44, 1.08, 6.5, 0.13, 2.16, 1.45, 0x694333)
  for (const z of [5.75, 7.25]) timber(-12.38, 1.15, z, 0.16, 2.3, 0.15, 0xe7b874)
  timber(-12.38, 2.23, 6.5, 0.17, 0.15, 1.72, 0xe7b874)
  beam(-12.35, 0.16, 5.84, -12.35, 2.09, 7.14, 0.1, C.wood)
  b(-13.5, 2.79, 6.5, 2.32, 0.16, 4.32, 0x41616a, 0, 0.088)
  for (let i = 0; i < 14; i++) b(-14.61 + i * 0.17, 2.9, 6.5, 0.055, 0.095, 4.33, 0x62818a, 0, 0.088)
  for (let i = 0; i < 16; i++)
    timber(-12.38 + i * 0.25, 1.24, 2.7, 0.235, 2.48, 0.17, i % 3 ? C.wood : 0xc69760)
  for (const x of [-12.38, -10.5, -8.62]) timber(x, 1.29, 2.7, 0.22, 2.58, 0.32, C.woodDark)
  shade(-10.5, 2.7, 4.8, 1.2)
  shade(-12.5, 6.5, 1, 5.2)
  b(-10.5, 0.25, 3.91, 2.1, 0.5, 1.28, 0xa3322d)
  b(-10.5, 0.53, 3.91, 2.25, 0.1, 1.41, C.silver)
  for (let i = 0; i < 10; i++) b(-11.34 + i * 0.09, 0.3, 4.56, 0.047, 0.24, 0.05, C.ink)
  b(-9.79, 0.28, 4.58, 0.44, 0.39, 0.12, C.steel)
  b(-9.79, 0.31, 4.62, 0.15, 0.15, 0.08, C.red)
  shade(-10.5, 3.94, 3.04, 2.06)
  for (let i = 0; i < 40; i++)
    timber(
      -11.8 + rand() * 3,
      0.032,
      4.8 + rand() * 1.13,
      0.04 + rand() * 0.13,
      0.024,
      0.048,
      i % 2 ? 0xf8c781 : 0xad7944,
      rand() * pi,
    )
  for (let i = 0; i < 3; i++)
    timber(-8.97 + rand() * 0.12, 0.09 + i * 0.13, 6.53, 1.78, 0.12, 0.62, C.wood)

  function crown(x: number, y: number, z: number, r: number) {
    const greens = [0x224636, 0x36613a, 0x487641, 0x71923e, 0x97b650]
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4,
          offset = Math.sqrt(rand()) * r * (j === 2 ? 0.5 : 0.88),
          size = r * (0.36 + rand() * 0.52)
        b(
          x + Math.cos(a) * offset,
          y + r * (j * 0.37 + rand() * 0.3),
          z + Math.sin(a) * offset,
          size,
          size * 0.88,
          size * 0.92,
          greens[j + Math.floor(rand() * 3)],
        )
      }
    }
  }
  for (const [x, z, r] of [
    [2.6, -12.74, 1.28],
    [14.63, -2.2, 1.52],
    [14.04, 6.2, 1.35],
    [-14.27, -1.2, 1.49],
    [-14.2, 14.3, 1.3],
    [14.2, 14.3, 1.49],
    [-6.4, 15.1, 1.03],
    [8.32, 15.13, 1.17],
  ]) {
    b(x, 0.17, z, 1.46, 0.34, 1.46, 0xb8afa1)
    b(x, 0.35, z, 1.23, 0.09, 1.23, 0x614539)
    timber(x, 1.51, z, 0.29, 2.92, 0.29, C.woodDark)
    for (const s of [-1, 1]) beam(x, 1.42, z, x + s * 0.71, 2.51, z + 0.13, 0.16, C.woodDark)
    crown(x, 2.53, z, r)
    crown(x, 0.48, z, 0.52)
    shade(x, z, 2.4, 2.4)
  }
  for (const x of [-12.62, -11.44, -10.24]) crown(x, 0.52, 0.74, 0.69)
  for (const x of [4.48, 13.43]) {
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) b(x, 0.14 + j * 0.24, -5.58 + i * 0.65, 0.85, 0.23, 0.64, 0xb8aa96)
    for (let i = 0; i < 4; i++) crown(x, 0.61, -5.58 + i * 0.65, 0.44)
    shade(x, -4.61, 1.45, 3.32)
  }
  for (const [x, z] of [
    [-12.12, 8.07],
    [12.92, 8.04],
    [13.36, -2.76],
    [4.05, -4.28],
    [-3.39, 14.8],
    [5.34, 14.8],
  ]) {
    b(x, 1.64, z, 0.117, 3.28, 0.117, 0x203439)
    for (const [y, w, h] of [
      [0.24, 0.32, 0.48],
      [0.53, 0.22, 0.17],
      [3.04, 0.47, 0.12],
      [3.72, 0.62, 0.09],
      [3.82, 0.37, 0.15],
      [3.98, 0.1, 0.22],
    ])
      b(x, y, z, w, h, w, 0x203439)
    lights.box(x, 3.4, z, 0.37, 0.56, 0.37, 0xffdf90)
    for (const dx of [-0.19, 0.19])
      for (const dz of [-0.19, 0.19]) b(x + dx, 3.39, z + dz, 0.04, 0.6, 0.04, C.ink)
    shade(x, z, 0.82, 0.82)
  }
  for (const [x, z] of [
    [-4.21, 14.8],
    [13.54, 2.43],
    [-12.42, 0.12],
  ]) {
    b(x, 0.46, z, 0.64, 0.92, 0.64, 0x365952)
    b(x, 0.89, z, 0.68, 0.28, 0.68, C.ink)
    b(x, 1.06, z, 0.73, 0.1, 0.73, 0x4b7466)
    for (let i = 0; i < 5; i++) b(x - 0.25 + i * 0.125, 0.39, z + 0.33, 0.05, 0.68, 0.04, 0x517366)
    shade(x, z, 1.12, 1.12)
  }

  // Zone floor border frames (for crystal-clear tactical readability)
  for (const z of level.zones) {
    const color =
      z.id === 'Z_GLASS'
        ? C.gold
        : z.id === 'Z_CORNER'
          ? C.water
          : z.id === 'Z_PAINT' || z.id === 'Z_SAW'
            ? C.hazard
            : C.red
    const t = 0.09
    b(z.x, 0.025, z.z - z.d / 2, z.w, 0.03, t, color)
    b(z.x, 0.025, z.z + z.d / 2, z.w, 0.03, t, color)
    b(z.x - z.w / 2, 0.025, z.z, t, 0.03, z.d, color)
    b(z.x + z.w / 2, 0.025, z.z, t, 0.03, z.d, color)
  }

  const staticMeshes: T.Mesh[] = [
    stone.build(),
    wood.build(),
    road.build(false),
    lights.build(false, false),
    ao.build(),
  ]
  const { pickables, add } = deviceHalos(scene)

  // CLAMP (on north scaffolding post)
  const clampGroup = new T.Group()
  clampGroup.position.set(-4.67, 1.8, -7.8)
  const clampBatch = makeBatch(clampGroup)
  clampBatch.box(0, 0, 0, 0.55, 0.55, 0.55, C.gold)
  clampBatch.box(0, 0.34, 0, 0.28, 0.22, 0.28, C.red)
  clampBatch.build()
  scene.add(clampGroup)
  add('CLAMP', clampGroup, 1.8, 0.83)

  // CRANE switch box (on east scaffolding post)
  const craneGroup = new T.Group()
  craneGroup.position.set(-2.2, 2.7, -6.0)
  const craneBatch = makeBatch(craneGroup)
  craneBatch.box(0, 0, 0, 0.52, 0.72, 0.45, C.gold)
  craneBatch.box(0.28, 0.05, 0, 0.1, 0.28, 0.22, C.red)
  staticMeshes.push(craneBatch.build())
  scene.add(craneGroup)
  add('CRANE', craneGroup, 2.7, 0.83)

  // Suspended Tempered Glass Sheet over Z_GLASS (-4, -6)
  const glass = new T.Mesh(
    new T.BoxGeometry(2.5, 1.9, 0.14),
    new T.MeshStandardMaterial({
      color: C.glass,
      transparent: true,
      opacity: 0.62,
      roughness: 0.12,
      metalness: 0.2,
    }),
  )
  glass.position.set(-4.0, 3.85, -6.0)
  glass.castShadow = true
  scene.add(glass)

  // HYDRANT
  const hydrantGroup = new T.Group()
  hydrantGroup.position.set(3.31, 0, 4.15)
  const hydBatch = makeBatch(hydrantGroup)
  hydBatch.box(0, 0.45, 0, 0.42, 0.9, 0.42, C.red)
  hydBatch.box(0, 0.95, 0, 0.52, 0.18, 0.52, C.red)
  hydBatch.box(0, 0.68, 0, 0.68, 0.2, 0.22, C.silver)
  for (const y of [0.12, 0.76]) hydBatch.box(0, y, 0, 0.58, 0.1, 0.58, 0x942e27)
  for (const side of [-1, 1]) {
    hydBatch.box(side * 0.35, 0.61, 0, 0.16, 0.32, 0.32, C.red)
    hydBatch.box(side * 0.45, 0.61, 0, 0.06, 0.24, 0.24, C.ink)
  }
  hydBatch.box(0, 0.43, 0.25, 0.29, 0.29, 0.14, C.silver)
  hydBatch.box(0, 1.09, 0, 0.16, 0.14, 0.16, C.ink)
  staticMeshes.push(hydBatch.build())
  scene.add(hydrantGroup)
  add('HYDRANT', hydrantGroup, 0.09, 0.78)

  // Water puddle in Z_CORNER (6, 3.5)
  const puddle = new T.Mesh(
    new T.BoxGeometry(3.2, 0.035, 3.2),
    new T.MeshStandardMaterial({
      color: C.water,
      transparent: true,
      opacity: 0.62,
      roughness: 0.1,
      metalness: 0.2,
    }),
  )
  puddle.position.set(6.0, 0.025, 3.5)
  puddle.visible = false
  scene.add(puddle)

  // POWERBOX
  const powerGroup = new T.Group()
  powerGroup.position.set(6.5, 0, 1.8)
  const powBatch = makeBatch(powerGroup)
  powBatch.box(0, 0.9, 0, 0.95, 1.8, 0.65, C.steel)
  powBatch.box(0, 1.25, 0.34, 0.52, 0.52, 0.08, C.gold)
  powBatch.box(0, 1.85, 0, 1.05, 0.16, 0.75, C.ink)
  for (let j = 0; j < 7; j++) powBatch.box(0, 0.26 + j * 0.092, 0.34, 0.72, 0.05, 0.08, C.ink)
  powBatch.box(0, 1.68, 0.34, 0.62, 0.13, 0.06, C.pearl)
  for (const sign of [-1, 1])
    powBatch.box(sign * 0.045, 1.25 + sign * 0.081, 0.39, 0.09, 0.24, 0.04, C.ink, 0, 0, -0.49)
  for (const x of [0.25, 0.38]) {
    powBatch.box(x, 2.04, 0, 0.08, 0.34, 0.08, C.silver)
    powBatch.box(x + 0.32, 2.21, 0, 0.72, 0.08, 0.08, C.ink)
    powBatch.box(x + 0.65, 1.11, 0, 0.08, 2.23, 0.08, C.ink)
  }
  staticMeshes.push(powBatch.build())
  scene.add(powerGroup)
  add('POWERBOX', powerGroup, 0.13, 1.03)

  // Smooth electric glow arc (NO strobing, single smooth opacity envelope!)
  const electricArc = new T.Group()
  const arcMat = new T.MeshBasicMaterial({ color: 0x7ef3ff, transparent: true, opacity: 0.85 })
  const arcWire = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 2.2), arcMat)
  arcWire.position.set(6.2, 0.25, 2.8)
  arcWire.rotation.x = 0.22
  const arcGlow = new T.Mesh(
    new T.BoxGeometry(3.3, 0.09, 3.3),
    new T.MeshBasicMaterial({ color: 0x5be8ff, transparent: true, opacity: 0.45 }),
  )
  arcGlow.position.set(6.0, 0.06, 3.5)
  electricArc.add(arcWire, arcGlow)
  electricArc.visible = false
  scene.add(electricArc)

  // SAW_GUARD + spinning blade
  const sawBlade = new T.Mesh(
    new T.CylinderGeometry(0.42, 0.42, 0.06, 12),
    new T.MeshStandardMaterial({ color: 0xd8e2ec, metalness: 0.85, roughness: 0.2 }),
  )
  const teeth = makeBatch(sawBlade)
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8
    teeth.box(0.437 * Math.sin(a), 0, 0.437 * Math.cos(a), 0.09, 0.052, 0.132, C.silver, a + 0.38)
  }
  teeth.box(0, 0.04, 0, 0.16, 0.07, 0.16, C.ink)
  teeth.build()
  sawBlade.position.set(-10.5, 0.65, 4.12)
  scene.add(sawBlade)

  const sawGuard = new T.Group()
  sawGuard.position.set(-10.5, 0.69, 4.12)
  const sgBatch = makeBatch(sawGuard)
  sgBatch.box(0, 0.05, 0, 1.05, 0.44, 1.05, C.gold)
  sgBatch.build()
  scene.add(sawGuard)
  add('SAW_GUARD', sawGuard, 0.74, 1.06)

  // PAINT bucket + spill
  const paintBucket = new T.Group()
  paintBucket.position.set(-8.16, 0.02, 3.8)
  const pbBatch = makeBatch(paintBucket)
  pbBatch.box(0, 0.32, 0, 0.56, 0.64, 0.56, C.paint)
  pbBatch.box(0, 0.66, 0, 0.6, 0.08, 0.6, C.white)
  pbBatch.build()
  scene.add(paintBucket)
  add('PAINT', paintBucket, 0.09, 0.82)

  const paintSpill = new T.Mesh(
    new T.BoxGeometry(2.4, 0.03, 2.4),
    new T.MeshStandardMaterial({ color: C.paint, roughness: 0.14, transparent: true, opacity: 0.88 }),
  )
  paintSpill.position.set(-7.5, 0.025, 5.0)
  paintSpill.visible = false
  scene.add(paintSpill)

  // TRAFFIC light
  const trafficGroup = new T.Group()
  trafficGroup.position.set(3.5, 0, 8.6)
  const tfBatch = makeBatch(trafficGroup)
  tfBatch.box(0, 1.5, 0, 0.2, 3.0, 0.2, C.ink)
  tfBatch.box(0, 2.75, 0, 0.52, 1.05, 0.48, C.ink)
  staticMeshes.push(tfBatch.build())
  const trafficLamp = new T.Mesh(
    new T.BoxGeometry(0.32, 0.32, 0.52),
    new T.MeshBasicMaterial({ color: 0x3be07c }),
  )
  trafficLamp.position.set(0, 2.55, 0)
  trafficGroup.add(trafficLamp)
  scene.add(trafficGroup)
  add('TRAFFIC', trafficGroup, 0.11, 0.91)

  // BARRICADE (public physical obstacle on N_PLAZA_S <-> N_CORNER)
  const barricade = new T.Group()
  barricade.position.set(3.5, 0, 2.78)
  const barBatch = makeBatch(barricade)
  barBatch.box(0, 0.55, 0, 0.22, 1.1, 2.2, C.gold)
  barBatch.box(0, 0.72, 0, 0.26, 0.28, 2.22, C.ink)
  for (let i = -4; i <= 4; i++) barBatch.box(0, 0.72, i * 0.23, 0.27, 0.28, 0.118, C.gold, 0, 0.48)
  barBatch.build()
  barricade.rotation.y = Math.PI / 2 // open/parallel to curb by default
  scene.add(barricade)
  add('BARRICADE', barricade, 0.91, 1.01)

  // Delivery Truck on South Road (Z = 10.5)
  const truck = new T.Group()
  truck.position.set(-14, 0, 10.5)
  const trBatch = makeBatch(truck)
  // Cargo box
  trBatch.box(-0.7, 1.25, 0, 3.2, 1.85, 1.75, C.white)
  trBatch.box(-0.7, 1.25, 0.89, 2.6, 0.5, 0.04, C.blue)
  trBatch.box(-0.7, 1.25, -0.89, 2.6, 0.5, 0.04, C.blue)
  // Cab
  trBatch.box(1.5, 0.98, 0, 1.35, 1.3, 1.65, C.hazard)
  trBatch.box(2.16, 1.15, 0, 0.1, 0.6, 1.4, 0x89c4e1)
  // Wheels
  for (const wx of [-1.5, 0.4, 1.6]) {
    for (const wz of [-0.85, 0.85]) {
      trBatch.box(wx, 0.34, wz, 0.62, 0.62, 0.24, C.ink)
    }
  }
  const cab = trBatch.box
  for (const side of [-1, 1]) {
    for (let j = 0; j < 11; j++) cab(-2.21 + j * 0.3, 1.28, side * 0.885, 0.043, 1.78, 0.04, C.silver)
    cab(1.59, 1.26, side * 0.84, 0.85, 0.56, 0.045, 0x385568)
    cab(1.96, 1.16, side * 0.97, 0.08, 0.09, 0.38, C.ink)
    cab(1.96, 1.29, side * 1.13, 0.14, 0.28, 0.09, C.steel)
    cab(2.21, 0.66, side * 0.61, 0.082, 0.24, 0.34, 0xffefb4)
    cab(-2.32, 0.55, side * 0.72, 0.08, 0.23, 0.2, C.red)
    for (const x of [-1.5, 0.4, 1.6]) {
      cab(x, 0.68, side * 0.89, 0.79, 0.1, 0.24, C.ink)
      cab(x, 0.34, side * 0.98, 0.31, 0.31, 0.05, C.silver)
    }
  }
  cab(2.21, 0.38, 0, 0.22, 0.19, 1.89, C.steel)
  for (let j = 0; j < 4; j++) cab(2.19, 0.54 + j * 0.086, 0, 0.1, 0.054, 0.79, C.ink)
  cab(1.54, 1.68, 0, 1.39, 0.13, 1.78, C.hazard)
  trBatch.build()
  scene.add(truck)

  return {
    staticMeshes,
    clamp: clampGroup,
    craneSwitch: craneGroup,
    glass,
    hydrant: hydrantGroup,
    puddle,
    powerbox: powerGroup,
    electricArc,
    sawGuard,
    sawBlade,
    paintBucket,
    paintSpill,
    trafficLight: trafficGroup,
    trafficLamp,
    barricade,
    truck,
    pickables,
  }
}
