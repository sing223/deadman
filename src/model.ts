import * as T from 'three'
import type { Level } from './sim.ts'

const white = 0xf5f6f4,
  pearl = 0xd4dce3,
  silver = 0xa9b5c1,
  steel = 0x657589,
  ink = 0x334052,
  gold = 0xffb529
const cube = new T.BoxGeometry()
const matte = new T.MeshStandardMaterial({ roughness: 0.92 })
// Assemble static blocks into one instance batch per moving part.
function blocks(parent: T.Object3D) {
  const data: { matrix: T.Matrix4; color: number }[] = []
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color = white,
    ry = 0,
    rx = 0,
  ) {
    const matrix = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, 0))
    matrix.scale(new T.Vector3(w, h, d)).setPosition(x, y, z)
    data.push({ matrix, color })
  }
  function build() {
    const mesh = new T.InstancedMesh(cube, matte, data.length)
    data.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, new T.Color(color))
    })
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  return { box, build }
}

export function cafe(scene: T.Scene, level: Level) {
  const { box: b, build } = blocks(scene)
  b(0, -0.52, 0, 12, 0.24, 8.7, steel)
  b(0, -0.29, 0, 12, 0.23, 8.7, silver)
  b(0, -0.155, 3.38, 12, 0.08, 1.94, steel)
  for (let i = 0; i < 12; i++) {
    const x = i - 5.5
    for (let j = 0; j < 7; j++)
      b(x, -0.086, -3.85 + j, 0.989, 0.17, 0.989, (i + 3 * j) % 5 ? pearl : 0xcad3db)
    b(x, -0.07, 2.7, 0.99, 0.15, 0.22, white)
    if (i % 2 === 0) b(x, -0.112, 3.89, 1.03, 0.01, 0.065, pearl)
  }
  for (let i = 0; i < 6; i++) b(-4.58, -0.107, 2.97 + i * 0.245, 1.55, 0.015, 0.135, white)
  for (const x of [-5.67, -3.05, 2.34, 5.65]) {
    b(x, 0.05, 2.56, 0.25, 0.1, 0.25, steel)
    b(x, 0.29, 2.56, 0.14, 0.48, 0.14, ink)
    b(x, 0.45, 2.56, 0.145, 0.08, 0.145, white)
    b(x, 0.55, 2.56, 0.16, 0.07, 0.16, steel)
  }
  // Cafe shell and inset service window
  b(-1.64, 1.66, -2.9, 6.55, 3.32, 2.76, white)
  b(-1.64, 0.12, -2.9, 6.64, 0.24, 2.82, silver)
  b(-1.64, 3.36, -2.9, 6.86, 0.2, 3.06, pearl)
  b(-1.64, 3.48, -2.9, 6.55, 0.04, 2.76, silver)
  for (const z of [-4.29, -1.51]) b(-1.64, 3.55, z, 6.75, 0.19, 0.14, white)
  for (const x of [-4.95, 1.67]) b(x, 3.55, -2.9, 0.14, 0.19, 2.8, white)
  for (const x of [-3.98, -2.86]) {
    b(x, 3.74, -3.37, 0.92, 0.49, 1.01, pearl)
    b(x, 4, -3.37, 0.7, 0.035, 0.7, steel)
    for (let j = 0; j < 6; j++) b(x, 4.03, -3.66 + j * 0.116, 0.7, 0.03, 0.053, silver)
    for (let j = 0; j < 4; j++) b(x, 3.59 + j * 0.095, -2.86, 0.73, 0.034, 0.02, steel)
  }
  for (const x of [-1.55, 0.26]) {
    b(x, 3.55, -3.62, 1.58, 0.11, 0.75, pearl)
    b(x, 3.62, -3.62, 1.4, 0.035, 0.56, steel)
    for (let i = -1; i <= 1; i++) b(x + i * 0.36, 3.66, -3.62, 0.05, 0.045, 0.58, pearl)
  }
  for (let i = 0; i < 3; i++) {
    b(1.65, 1.37, -3.75 + i * 0.84, 0.07, 2.13, 0.71, steel)
    b(1.7, 1.43, -3.75 + i * 0.84, 0.055, 1.86, 0.57, 0x8497a8)
  }
  b(1.73, 0.36, -2.91, 0.24, 0.14, 2.66, white)
  b(1.73, 2.55, -2.91, 0.23, 0.16, 2.68, pearl)
  b(-3.85, 1.14, -1.5, 1.46, 2.28, 0.12, ink)
  b(-3.85, 1.43, -1.42, 1.19, 1.48, 0.08, 0x8394a6)
  b(-3.41, 1.08, -1.33, 0.06, 0.41, 0.11, white)
  b(-3.85, 0.06, -1.26, 1.64, 0.12, 0.47, silver)
  b(-0.95, 1.44, -1.5, 3.94, 1.78, 0.14, ink)
  for (const x of [-2.69, -1.15, 0.79]) b(x, 1.55, -1.4, 0.08, 1.39, 0.11, steel)
  for (let i = 0; i < 6; i++) {
    b(-2.49 + i * 0.2, 1.74, -1.36, 0.136, 0.26, 0.13, i % 2 ? pearl : silver)
    b(-2.49 + i * 0.2, 1.9, -1.36, 0.105, 0.07, 0.12, white)
  }
  b(-1.97, 1.59, -1.34, 1.45, 0.07, 0.22, pearl)
  b(-0.95, 0.45, -1.14, 4.04, 0.9, 0.84, silver)
  for (let j = 0; j < 18; j++) b(-2.84 + j * 0.222, 0.45, -0.71, 0.19, 0.74, 0.06, pearl)
  b(-0.95, 0.92, -1.11, 4.19, 0.115, 1, white)
  b(-2.28, 1.22, -1.09, 0.77, 0.49, 0.41, steel)
  b(-2.28, 1.41, -1.07, 0.8, 0.17, 0.48, pearl)
  for (const x of [-2.46, -2.14]) b(x, 1.12, -0.87, 0.16, 0.22, 0.16, white)
  for (let i = 0; i < 3; i++) b(0.51, 1 + i * 0.097, -1.08, 0.22, 0.08, 0.22, white)
  // Stepped fabric valance
  for (let i = 0; i < 17; i++) {
    const x = -4.52 + i * 0.365,
      c = i % 2 ? 0x8696a7 : white
    for (let k = 0; k < 5; k++) b(x, 2.66 - k * 0.076, -1.43 + k * 0.212, 0.366, 0.117, 0.235, c)
    b(x, 2.24, -0.55, 0.366, 0.26, 0.085, c)
  }
  // Raised pixel lettering
  const glyphs = [
    '1111/1000/1000/1000/1111',
    '0110/1001/1111/1001/1001',
    '1111/1000/1110/1000/1000',
    '1111/1000/1110/1000/1111',
  ]
  glyphs.forEach((glyph, i) =>
    glyph.split('/').forEach((row, j) =>
      [...row].forEach((p, k) => {
        if (p === '1') b(-2.85 + i * 0.66 + k * 0.113, 3.42 - j * 0.113, -1.322, 0.115, 0.115, 0.11, ink)
      }),
    ),
  )
  b(-0.62, 3.61, -1.32, 0.21, 0.08, 0.11, ink, 0)
  // Cup sign and bracket
  b(1.32, 2.92, -1.05, 0.08, 0.1, 1.18, ink)
  b(1.32, 2.54, -0.56, 0.12, 0.81, 0.82, ink)
  b(1.411, 2.52, -0.59, 0.08, 0.29, 0.42, gold)
  b(1.411, 2.55, -0.35, 0.08, 0.15, 0.13, gold)
  b(1.411, 2.31, -0.57, 0.08, 0.06, 0.61, white)
  for (const z of [-0.69, -0.49]) b(1.411, 2.79, z, 0.08, 0.12, 0.047, white)
  function tree(x: number, z: number, h: number) {
    b(x, 0.21, z, 1, 0.42, 1, white)
    b(x, 0.43, z, 0.83, 0.06, 0.83, steel)
    b(x, h / 2, z, 0.23, h, 0.23, steel)
    b(x, h + 0.15, z, 1.3, 1.24, 1.16, 0xb0bfc5)
    b(x - 0.17, h + 0.75, z - 0.08, 0.93, 0.58, 0.91, pearl)
    b(x + 0.44, h + 0.38, z + 0.31, 0.74, 0.73, 0.8, 0xc3cfd4)
    b(x - 0.46, h - 0.03, z + 0.37, 0.7, 0.76, 0.68, 0xcdd8da)
  }
  tree(-5.39, -1.39, 1.85)
  tree(5.15, -3.45, 2.19)
  function shrub(x: number, z: number, n: number) {
    b(x, 0.19, z, n * 0.32 + 0.12, 0.38, 0.67, white)
    for (let i = 0; i < n; i++)
      b(
        x + (i - (n - 1) / 2) * 0.32,
        0.55,
        z,
        0.324,
        0.4 + ((i * 7) % 5) * 0.09,
        0.57,
        i % 2 ? silver : 0xbecbd2,
      )
  }
  shrub(3.02, -3.92, 7)
  shrub(5.54, -1.68, 5)
  shrub(-2.84, -0.16, 6)
  for (const x of [2.88, 4.45]) {
    const z = x < 4 ? -2.48 : -0.93
    b(x, 0.36, z, 0.1, 0.72, 0.1, steel)
    b(x, 0.08, z, 0.46, 0.08, 0.46, silver)
    b(x, 0.78, z, 0.91, 0.115, 0.91, white)
    b(x + 0.22, 0.93, z + 0.16, 0.15, 0.18, 0.15, steel)
    for (const d of [-1, 1]) {
      const px = x < 4 ? x : x + d * 0.76,
        pz = x < 4 ? z + d * 0.76 : z
      for (const i of [-1, 1])
        for (const j of [-1, 1]) b(px + i * 0.18, 0.22, pz + j * 0.18, 0.06, 0.44, 0.06, steel)
      b(px, 0.46, pz, 0.52, 0.09, 0.52, pearl)
      b(
        px + (x < 4 ? 0 : d * 0.23),
        0.73,
        pz + (x < 4 ? d * 0.23 : 0),
        x < 4 ? 0.52 : 0.07,
        0.48,
        x < 4 ? 0.07 : 0.52,
        white,
      )
    }
  }
  // Patio umbrella
  b(2.88, 1.55, -2.48, 0.064, 1.5, 0.064, steel)
  for (let i = 0; i < 4; i++)
    b(
      2.88,
      2.04 + i * 0.135,
      -2.48,
      2.04 - i * 0.47,
      0.14,
      2.04 - i * 0.47,
      i % 2 ? pearl : white,
      Math.PI / 4,
    )
  b(2.88, 2.6, -2.48, 0.12, 0.19, 0.12, steel)
  const { x, z, size } = level.zone
  b(x, 0.013, z, size, 0.026, size, ink)
  for (const i of [-1, 1]) {
    b(x + i * 0.945, 0.055, z, 0.098, 0.08, 2, gold)
    b(x, 0.055, z + i * 0.945, 1.8, 0.08, 0.098, gold)
    for (let j = 0; j < 8; j++)
      b(x - 0.76 + j * 0.22, 0.097, z + i * 0.944, 0.095, 0.012, 0.119, ink, -0.48)
  }
  build()
  const hatch = blocks(scene)
  // Mark the scheduled zone on the moving surface.
  for (const sign of [-1, 1]) hatch.box(x, 0.102, z + sign * 0.195, 0.46, 0.018, 0.085, white)
  hatch.box(x, 0.102, z, 0.085, 0.018, 0.53, white, -0.785)
  for (let i = -1; i <= 1; i++) {
    hatch.box(x + i * 0.58, 0.052, z, 0.56, 0.07, 1.73, 0x83909c)
    for (const d of [-1, 1]) hatch.box(x + i * 0.58, 0.092, z + d * 0.74, 0.33, 0.025, 0.065, steel)
  }
  const bell = blocks(scene)
  bell.box(-0.66, 1.036, -0.88, 0.6, 0.11, 0.47, ink)
  for (let i = 0; i < 4; i++)
    bell.box(-0.66, 1.13 + i * 0.072, -0.88, 0.46 - i * 0.06, 0.08, 0.42 - i * 0.05, gold)
  bell.box(-0.66, 1.46, -0.88, 0.115, 0.104, 0.115, ink)
  return { hatch: hatch.build(), bell: bell.build() }
}
