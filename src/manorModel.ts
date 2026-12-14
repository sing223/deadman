import * as T from 'three'
import { haloGeometry, makeBatch } from './blockModel.ts'
import type { ManorLevel, ManorSimulation } from './manorSim.ts'
import type { GameCameraRequest } from './simInterface.ts'

type Box = ReturnType<typeof makeBatch>['box']
const cream = 0xffedcb,
  stone = 0xc7ad90,
  gold = 0xf7b44c,
  iron = 0x23293b,
  slate = 0x304165,
  wine = 0xa61137,
  amber = 0xffbd58,
  ivory = 0xfff4d4,
  silver = 0xbacbdd,
  teal = 0x17695d
const sides = [-1, 1],
  tau = 2 * Math.PI
const smooth = T.MathUtils.smoothstep
const lit = new T.MeshBasicMaterial({ toneMapped: false })
const glass = new T.MeshStandardMaterial({
  transparent: true,
  opacity: 0.64,
  roughness: 0.15,
  metalness: 0.16,
  depthWrite: false,
})

function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}
function ring(
  box: Box,
  x: number,
  y: number,
  z: number,
  r: number,
  w: number,
  h: number,
  c: number,
  n = 24,
) {
  for (let i = 0; i < n; i++) {
    const a = (i * tau) / n
    box(x + r * Math.sin(a), y, z + r * Math.cos(a), 2 * (r + w / 2) * Math.tan(Math.PI / n), h, w, c, a)
  }
}
function statue(box: Box, x: number, y: number, z: number) {
  for (const [h, w, d, c] of [
    [0, 0.98, 0.22, stone],
    [0.22, 0.72, 0.88, cream],
    [1.1, 0.94, 0.14, gold],
    [1.24, 0.62, 0.21, ivory],
    [1.45, 0.39, 0.55, cream],
    [2, 0.61, 0.28, ivory],
    [2.28, 0.24, 0.14, stone],
    [2.42, 0.38, 0.46, cream],
  ]) {
    box(x, y + h + d / 2, z, w, d, w * 0.85, c)
  }
  box(x - 0.25, y + 2.2, z + 0.16, 0.15, 0.98, 0.24, cream, 0, 0.27, -0.4)
  box(x + 0.35, y + 2.58, z, 0.13, 0.88, 0.18, ivory, 0, 0, -0.26)
  box(x + 0.46, y + 3.04, z, 0.27, 0.13, 0.27, gold)
}

// Facades are drawn in local coordinates, with +Z pointing out into the gardens.
function facade(width: number, entrance: boolean, b: Box, light: Box) {
  const count = width / 4
  for (const s of sides) {
    const gap = entrance ? 3 : 0
    b(s * (width / 4 + gap / 2), 4, 0, width / 2 - gap, 8, 0.5, stone)
  }
  for (const y of [0.24, 3.94, 7.92]) {
    if (entrance && y < 4) {
      for (const s of sides) b(s * 9.5, y, 0, 13, 0.4, 0.87, cream)
    } else b(0, y, 0, width + 0.4, 0.4, 0.87, cream)
    if (y > 3) b(0, y + 0.22, 0, width + 0.55, 0.085, 0.98, gold)
  }
  for (let i = 0; i <= count; i++) {
    const x = 4 * i - width / 2
    if (!entrance || Math.abs(x) >= 3) {
      b(x, 4, 0, 0.56, 8, 0.96, cream)
      for (const y of [0.55, 3.58, 4.37, 7.58]) b(x, y, 0, 0.82, 0.33, 1.18, ivory)
      b(x, 4, 0.52, 0.22, 6.85, 0.1, stone)
    }
    if (i === count || (entrance && Math.abs(x + 2) < 3)) continue
    for (const h of [0.6, 4.55]) {
      const u = x + 2
      b(u, h + 1.1, 0, 2.45, 2.32, 0.66, iron)
      for (let j = -5; j <= 5; j++) {
        const v = Math.sqrt(1 - (j / 5.5) ** 2)
        b(u + 0.2 * j, h + 2.05 + v, 0, 0.224, 0.38, 0.74, cream)
        light(
          u + 0.18 * j,
          h + 1 + v * 0.45,
          0,
          0.182,
          2 + 0.9 * v,
          0.685,
          j % 2 === 0 ? 0xffd27b : amber,
        )
      }
      for (const s of sides) {
        b(u + s * 1.14, h + 1, 0, 0.23, 2.25, 0.8, cream)
        b(u + s * 0.38, h + 1.21, 0, 0.085, 2.55, 0.76, iron)
      }
      b(u, h + 2, 0, 2.22, 0.125, 0.8, iron)
      b(u, h + 0.86, 0, 2.22, 0.076, 0.79, iron)
      b(u, h, 0, 2.84, 0.2, 1.03, ivory)
      b(u, h + 3, 0, 0.37, 0.49, 0.86, gold)
    }
  }
  if (entrance) {
    b(0, 2.14, -0.42, 5.68, 4.28, 0.2, iron)
    for (const side of sides) {
      light(side * 1.25, 2.25, -0.25, 2.28, 3.46, 0.1, 0xff973e)
      for (const x of [0.14, 1.25, 2.42]) b(side * x, 2.22, -0.14, 0.11, 3.75, 0.14, gold)
      for (const y of [0.48, 1.53, 3.08, 4]) b(side * 1.25, y, -0.08, 2.4, 0.12, 0.14, iron)
    }
    b(0, 6.25, 0, 6, 3.5, 0.6, iron)
    light(0, 6, 0.36, 5.6, 2.45, 0.15, amber)
    for (let j = -3; j <= 3; j++) b(j * 0.8, 6, 0.46, 0.13, 2.58, 0.15, gold)
    for (const x of [-4, -2.98, 2.98, 4]) {
      b(x, 3.9, 2, 0.52, 7.8, 0.56, ivory)
      for (const y of [0.36, 7.43]) {
        b(x, y, 2, 0.82, 0.7, 0.82, cream)
        b(x, y + 0.28, 2, 0.93, 0.12, 0.93, gold)
      }
    }
    b(0, 7.88, 1, 10, 0.5, 3.4, ivory)
    for (let j = 0; j < 10; j++) {
      b(0, 8.2 + j * 0.18, 1, 10 - j * 0.98, 0.2, 3.47, stone)
      b(0, 8.3 + j * 0.18, 1, 10.36 - j * 0.98, 0.095, 3.68, cream)
    }
    b(0, 8.89, 2.9, 0.92, 0.92, 0.14, gold, 0, 0, Math.PI / 4)
    light(0, 8.89, 3, 0.54, 0.54, 0.12, ivory, 0, 0, Math.PI / 4)
    for (const s of sides) {
      b(s * 2.74, 2, 0.25, 0.4, 4, 0.66, iron)
      light(s * 2.74, 2.4, 0.66, 0.29, 1.2, 0.28, amber)
    }
  }
}

function roof(b: Box, light: Box, g: Box) {
  // Four terraced hips with an open well for the ribbed glass lantern.
  for (let i = 0; i < 12; i++) {
    const y = 8.17 + i * 0.244,
      r = i < 8 ? i * 0.145 : 1.16 + (i - 8) * 0.58
    const x = 16.5 - r,
      z = 14.5 - r,
      c = i === 0 ? cream : i % 2 ? slate : 0x293959
    for (const s of sides) {
      b(0, y, -12 + (s * (z + 6)) / 2, x * 2, 0.25, z - 6, c)
      b((s * (x + 6)) / 2, y, -12, x - 6, 0.25, 12, c)
      if (i > 0) {
        for (let j = -3; j <= 3; j++) b(j * 4, y + 0.05, -12 + s * z, 0.085, 0.28, 0.22, 0x617296)
      }
    }
  }
  for (const s of sides) {
    for (const x of [-12, -8, 8, 12]) {
      b(x, 9.24, -12 + s * 13.46, 1.85, 1.79, 1.22, cream)
      light(x, 9.29, -12 + s * 14.09, 1.14, 1.29, 0.08, amber)
      b(x, 9.29, -12 + s * 14.17, 0.12, 1.38, 0.1, iron)
      for (let j = 0; j < 5; j++)
        b(x, 10.17 + j * 0.14, -12 + s * 13.55, 2.32 - j * 0.41, 0.16, 1.72, slate)
    }
    for (const z of [-20, -4]) {
      b(s * 12, 10.74, z, 1.3, 2.64, 1.36, stone)
      b(s * 12, 12, z, 1.6, 0.33, 1.6, cream)
      b(s * 12, 12.27, z, 1.28, 0.24, 1.28, iron)
    }
  }
  for (let j = -13; j <= 13; j++) {
    const z = j * 0.86
    if (Math.abs(z) > 6) b(0, 10.99, -12 + z, 26.6, 0.076, 0.071, 0x476189)
    else for (const s of sides) b(9.67 * s, 10.99, -12 + z, 7.3, 0.076, 0.071, 0x476189)
  }
  // Octagonal steel and glass cupola, the curved ribs meet at a gilded boss.
  b(0, 10.96, -12, 12.15, 0.08, 12.15, slate)
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    b(5.9 * Math.sin(a), 11, -12 + 5.9 * Math.cos(a), 4.92, 0.15, 0.16, gold, a)
    for (let j = 0; j < 6; j++) {
      const r = j + 0.5,
        y = 11.83 - 0.023 * r * r
      g(r * Math.sin(a), y, -12 + r * Math.cos(a), r * 0.85, 0.1, 1.11, 0x79b5cc, a, 0.046 * r)
      const edge = a + Math.PI / 8
      b(r * Math.sin(edge), y + 0.1, -12 + r * Math.cos(edge), 0.12, 0.13, 1.15, iron, edge, 0.046 * r)
      if (j === 3) b(r * Math.sin(a), y + 0.11, -12 + r * Math.cos(a), r * 0.85, 0.075, 0.08, gold, a)
    }
  }
  b(0, 11.98, -12, 0.78, 0.35, 0.78, gold)
  light(0, 12.24, -12, 0.34, 0.4, 0.34, ivory)
}

function hall(level: ManorLevel, b: Box, light: Box) {
  b(0, -0.18, -12, 32, 0.32, 28, iron)
  for (let i = -16; i < 16; i++)
    for (let j = -26; j < 2; j++) {
      const trim = Math.abs(i + 0.5) === 8.5 || j === -20 || j === -3
      b(i + 0.5, -0.04, j + 0.5, 0.993, 0.08, 0.993, trim ? 0x514053 : (i + j) % 2 ? 0xe2d5c3 : 0xabc0cb)
    }
  for (const a of level.blockers) {
    if (!['BACKSTAGE', 'STAGE_WING', 'BREAKER', 'LOUNGE_SCREEN'].includes(a.id)) continue
    const w = a.maxX - a.minX,
      d = a.maxZ - a.minZ,
      x = a.minX + w / 2,
      z = a.minZ + d / 2,
      h = a.maxY!
    b(x, h / 2, z, w, h, d, 0x51354a)
    for (const y of [0.15, h - 0.14]) b(x, y, z, w + 0.08, 0.14, d + 0.08, gold)
    for (let i = 0; i < Math.max(w, d); i += 0.5)
      b(
        a.minX + (w > d ? i : w / 2),
        h / 2,
        a.minZ + (d > w ? i : d / 2),
        w > d ? 0.09 : w + 0.07,
        h - 0.38,
        w > d ? d + 0.07 : 0.09,
        stone,
      )
  }
  // Gold-edged runway and broad head of the T. The decal plane clears the velvet.
  for (const [z, w, d] of [
    [-11, 6.4, 14],
    [-16, 11, 4],
  ]) {
    b(0, 0.01, z, w, 0.033, d, gold)
    b(0, 0.023, z, w - 0.28, 0.014, d - 0.26, wine)
  }
  for (const s of sides) {
    for (let i = 0; i < 24; i++) {
      light(3.13 * s, 0.062, -4.23 - i * 0.58, 0.1, 0.065, 0.28, ivory)
    }
    for (let i = 0; i <= 5; i++) {
      const z = -4.3 - 1.86 * i
      b(3.56 * s, 0.45, z, 0.08, 0.9, 0.08, gold)
      b(3.56 * s, 0.062, z, 0.41, 0.12, 0.41, gold)
      b(3.56 * s, 0.95, z, 0.17, 0.17, 0.17, gold)
      if (i < 5 && !(s === 1 && i === 3))
        for (let j = 0; j < 8; j++)
          b(
            3.56 * s,
            0.81 - 0.23 * Math.sin(((j + 0.5) * Math.PI) / 8),
            z - (j + 0.5) * 0.2325,
            0.069,
            0.075,
            0.25,
            wine,
          )
    }
    for (const z of [-5, -15, -22]) {
      const x = (z === -22 ? 5.4 : 6.1) * s
      b(x, 0.5, z, 0.18, 1, 0.18, gold)
      b(x, 0.1, z, 0.68, 0.18, 0.68, iron)
      b(x, 1, z, 1.26, 0.15, 1.26, cream, Math.PI / 4)
      for (const j of sides) b(x + j * 0.21, 1.23, z, 0.12, 0.34, 0.12, j > 0 ? wine : gold)
    }
    for (let j = 0; j < 9; j++)
      b(s * (3 + j * 0.39), 1.9, -18.5, 0.42, 3.8, 0.44, j % 2 ? 0x8f1231 : 0xc22e45)
  }
  b(0, 3.86, -18.5, 12.8, 0.26, 0.54, gold)
  for (let j = -5; j <= 5; j++) light(j, 3.62, -18.14, 0.2, 0.32, 0.2, amber)
}

function railing(b: Box, x: number, z: number, len: number, alongZ = false) {
  for (const y of [4.36, 5.16]) b(x, y, z, alongZ ? 0.13 : len, 0.12, alongZ ? len : 0.13, gold)
  const n = Math.ceil(len / 0.42)
  for (let i = 0; i <= n; i++) {
    const off = len * (i / n - 0.5),
      w = i % 4 ? 0.074 : 0.16
    b(x + (alongZ ? 0 : off), 4.72, z + (alongZ ? off : 0), w, 1.04, w, i % 4 ? iron : gold)
  }
}
function gallery(b: Box, light: Box) {
  for (const [x, z, w, d] of [
    [0, -22.5, 31, 6],
    [0, -0.5, 31, 4],
    ...sides.flatMap((s) => [
      [s * 10.11, -11, 3.22, 17],
      [s * 14.92, -11, 1.16, 17],
      [s * 13.03, -17, 2.62, 5],
      [s * 13.03, -4.25, 2.62, 3.5],
    ]),
  ]) {
    b(x, 4.05, z, w, 0.3, d, 0xc0a885)
    b(x, 4.084, z, w + 0.03, 0.07, d + 0.03, gold)
  }
  for (const z of [-19.5, -2.5]) railing(b, 0, z, 17)
  // Narrow gallery runners with brass borders. Leave the winch platform clear.
  for (const s of sides) {
    b(s * 10, 4.209, -11, 1.86, 0.016, 17, 0x762039)
    for (const j of sides) b(s * 10 + j * 0.85, 4.221, -11, 0.054, 0.006, 17, gold)
    for (let i = 0; i < 8; i++) b(s * 10, 4.221, -18 + i * 2, 0.27, 0.008, 0.27, gold, Math.PI / 4)
    for (const z of [-21, -1]) {
      b(s * 7.26, 4.209, z, 7.31, 0.016, 1.86, 0x762039)
      for (const j of sides) b(s * 7.26, 4.221, z + 0.85 * j, 7.31, 0.006, 0.054, gold)
    }
  }
  b(0, 4.209, -1, 7.22, 0.016, 1.86, 0x762039)
  // The cleaning cart waits on a landing projecting over the east flight.
  b(12.44, 4.125, -11, 1.46, 0.15, 1.68, stone)
  b(13.16, 4.14, -11, 0.06, 0.12, 1.69, gold)
  railing(b, -8.5, -11, 17, true)
  for (const z of [-16.05, -5.95]) railing(b, 8.5, z, 6.9, true)
  for (const s of sides) {
    for (let i = 1; i <= 21; i++) {
      const y = 0.2 * i,
        z = -6 - ((i - 0.5) * 8.5) / 21
      b(13 * s, y - 0.11, z, 2.65, 0.22, 0.41, cream)
      b(13 * s, y + 0.007, z, 1.81, 0.017, 0.41, wine)
      for (const j of sides) {
        const x = 13 * s + 1.23 * j
        b(x, y + 0.9, z, 0.14, 0.11, 0.49, gold, 0, 0.46)
        if (i % 2) b(x, y + 0.42, z, 0.09, 0.87, 0.09, iron)
      }
    }
    for (const x of [5, 11]) {
      statue(b, x * s, 4.2, -23.6)
      b(x * s, 6.24, -25.23, 3.36, 2.47, 0.22, gold)
      b(x * s, 6.24, -25.07, 3.14, 2.25, 0.12, slate)
      for (let j = 0; j < 7; j++)
        b(x * s - 1.32 + j * 0.44, 5.76, -24.97, 0.44, 0.57 + 0.47 * Math.sin(j), 0.1, teal)
      light(x * s + 0.74, 6.59, -24.97, 0.51, 0.52, 0.09, amber)
    }
    statue(b, 6 * s, 4.2, 0.33)
  }
  b(0, 4.211, -21, 7.1, 0.022, 2.64, iron)
  for (let i = -6; i <= 6; i++) b(i * 0.54, 4.227, -21, 0.03, 0.012, 2.6, silver)
  b(-1.22, 4.72, -21, 3.26, 1, 0.64, slate)
  for (const x of [-2.7, -1.7, -0.7, 0.2]) b(x, 5.28, -21, 0.17, 0.31, 0.91, gold)
  b(0, 6.66, -20.2, 0.15, 4.82, 0.15, iron)
  b(0, 9, -15.6, 0.14, 0.14, 9.2, silver)
}

function garden(level: ManorLevel, b: Box, light: Box, canopy: Box) {
  b(0, -0.72, 0, 64, 1.28, 64, 0x1c3440)
  b(0, -0.14, 0, 64, 0.2, 64, 0x195541)
  for (const s of sides) {
    b(s * 31.95, -0.39, 0, 0.1, 0.09, 64, gold)
    b(0, -0.39, s * 31.95, 64, 0.09, 0.1, gold)
  }
  // Paths follow the simulation graph including the west detour.
  const nodes = new Map(level.nodes.map((n) => [n.id, n.pos]))
  for (const edge of level.edges) {
    const [x, , z] = nodes.get(edge.from)!,
      [u, , v] = nodes.get(edge.to)!
    if (
      Math.min(z, v) < 2 ||
      Math.max(z, v) > 23 ||
      (edge.from.startsWith('N_P') && edge.from !== 'N_PAVILION' && edge.from !== 'N_PLAZA')
    )
      continue
    const len = Math.hypot(u - x, v - z),
      angle = Math.atan2(u - x, v - z)
    const w = x === 0 && u === 0 ? 5.8 : 2.63
    b((u + x) / 2, -0.032, (v + z) / 2, w, 0.06, len + 0.8, 0xb2a591, angle)
    for (let j = 1; j < len; j++) {
      b(
        x + ((u - x) * j) / len,
        0.001,
        z + ((v - z) * j) / len,
        w - 0.19,
        0.006,
        0.964,
        j % 2 ? 0xd8cab2 : 0xced0c2,
        angle,
      )
    }
  }
  b(0, 0.01, 4, 3.64, 0.02, 4, wine)
  for (let i = 0; i < 4; i++) b(0, -0.01, 11, 10, 0.04, 10, cream, (i * Math.PI) / 8)
  for (const r of [3.72, 4.5]) ring(b, 0, 0.014, 11, r, 0.1, 0.01, gold, 32)
  for (const [r, h, y, c] of [
    [2.29, 0.24, 0.12, stone],
    [2.13, 0.39, 0.36, cream],
    [2.2, 0.13, 0.58, ivory],
  ]) {
    ring(b, 0, y, 11, r, 0.3, h, c)
  }
  for (let j = 0; j < 8; j++) light(0, 0.31, 11, 3.83, 0.09, 1.55, 0x32c6f8, (j * Math.PI) / 8)
  for (const [w, y, h] of [
    [1, 0.5, 0.66],
    [0.44, 1, 0.88],
    [1.66, 1.44, 0.18],
    [0.31, 1.74, 0.63],
    [0.93, 2.1, 0.13],
    [0.24, 2.28, 0.32],
  ]) {
    for (let i = 0; i < 3; i++) b(0, y, 11, w, h, w, cream, (i * Math.PI) / 6)
  }
  ring(light, 0, 1.55, 11, 0.78, 0.15, 0.08, 0x73efff)
  function lamp(x: number, z: number, y = 0) {
    b(x, y + 1.4, z, 0.14, 2.8, 0.14, iron)
    b(x, y + 0.35, z, 0.4, 0.7, 0.4, iron)
    for (const [v, w] of [
      [0.73, 0.38],
      [2.57, 0.56],
      [3.28, 0.69],
      [3.41, 0.4],
      [3.54, 0.15],
    ])
      b(x, y + v, z, w, 0.13, w, gold)
    light(x, y + 2.93, z, 0.43, 0.61, 0.43, 0xffdc82)
    for (const s of sides) b(x + s * 0.224, y + 2.93, z + 0.21, 0.045, 0.64, 0.05, iron)
  }
  function hedge(x: number, z: number, w: number, d: number) {
    b(x, 0.38, z, w, 0.89, d, 0x125142)
    b(x, 0.89, z, w - 0.09, 0.17, d - 0.09, 0x318158)
  }
  function roses(x: number, z: number, w: number) {
    b(x, 0.16, z, w, 0.32, 1.65, stone)
    b(x, 0.33, z, w - 0.2, 0.17, 1.47, 0x54393a)
    for (let i = 0; i < w * 4 - 1; i++) {
      const u = x - w / 2 + 0.28 + i * 0.25,
        v = z + 0.46 * Math.sin(i * 4.2)
      b(u, 0.58, v, 0.43, 0.44, 0.41, i % 3 ? teal : 0x388950)
      b(
        u,
        0.84 + 0.09 * Math.sin(i),
        v,
        0.31,
        0.27,
        0.31,
        [0xff4665, 0xb81847, 0xff9b94, ivory][i % 4],
        i,
      )
    }
  }
  for (const s of sides) {
    for (const z of [4.9, 16.8]) for (const x of [4.6, 12.4, 21.1, 29.8]) lamp(x * s, z)
    for (const z of [-27, -18, -9, 0]) {
      lamp(s * 20, z)
      hedge(s * 18.5, z, 1.3, 7.6)
    }
    for (const x of [8.7, 16.8, 25.5]) {
      roses(x * s, 3.65, 6)
      hedge(x * s, 2.58, 6.5, 0.8)
    }
    for (const x of [9.2, 22.4]) {
      roses(x * s, 17.8, 8.4)
      hedge(x * s, 19.05, 9.2, 0.8)
    }
    for (let i = 0; i < 8; i++) {
      const z = -28.6 + i * 6.4
      for (const x of [24, 29.5]) {
        const k = 1 + 0.22 * Math.cos(i * 3.73 + x)
        b(x * s, 0.83, z, 0.56, 1.8, 0.56, 0x594337)
        for (let j = 0; j < 6; j++) {
          const w = (3.56 - j * 0.53) * k
          b(x * s, (1.52 + j * 0.73) * k, z, w, k, w, [0x0c393a, 0x115342, 0x24654b][j % 3], 0.19 * i)
        }
      }
    }
    for (let i = 0; i < 5; i++) hedge((i * 4.25 + 1.95) * s, -29.5, 3.86, 1.7)
    for (const x of [5.7, 10.4]) {
      for (const z of [6.2, 14.94]) {
        const u = x * s
        b(u, 0.44, z, 0.47, 0.88, 0.47, stone)
        for (let i = 0; i < 3; i++)
          b(u, 1.14 + i * 0.43, z, 1.48 - i * 0.36, 0.56, 1.48 - i * 0.36, 0x238553)
      }
    }
  }
  // Pavilion, iron sentry kiosk and the two statuary beds.
  b(-16.5, -0.03, 11.5, 8, 0.1, 7, 0xb59984)
  b(18.5, -0.026, 11, 7, 0.09, 6, 0xaba69d)
  for (const s of sides) {
    for (const j of sides) {
      const x = -16.5 + s * 3.39,
        z = 11.5 + j * 2.86
      b(x, 1.66, z, 0.38, 3.34, 0.38, cream)
      b(x, 3.21, z, 0.78, 0.45, 0.78, stone)
      b(18.5 + 2 * s, 1.52, 11 + j * 1.9, 0.15, 3.04, 0.15, iron)
    }
    canopy(-16.5, 3.49, 11.5 + s * 2.86, 8, 0.26, 0.4, 0x8c634a)
    b(18.5, 2.98, 11 + s * 1.9, 4.35, 0.18, 0.22, gold)
    statue(b, 13.32, 0, 10.88 + s * 2.75)
    roses(18.5, 11 + s * 3.68, 5.65)
    for (let j = 0; j < 13; j++) b(20.5, 0.76, 9.1 + j * 0.31, 0.08, 1.52, 0.08, iron)
  }
  for (let j = 0; j < 11; j++) {
    const x = -20.25 + j * 0.75
    canopy(x, 3.74, 11.5, 0.2, 0.29, 6.92, 0xad8060)
    for (const s of sides) light(x, 3.3, 11.5 + s * 2.89, 0.16, 0.21, 0.17, amber)
  }
  for (let i = 0; i < 5; i++) b(18.5, 3.15 + i * 0.18, 11, 4.7 - i * 0.83, 0.2, 4.7 - i * 0.83, slate)
  b(18.5, 2.27, 11, 0.18, 4.55, 0.18, iron)
  for (let j = 0; j < 3; j++) {
    b(-18.7 + j * 0.3, 0.49, 10, 0.26, 1, 0.26, 0xe54a33)
    b(-18.7 + j * 0.3, 1.11, 10, 0.09, 0.32, 0.09, gold)
  }
  b(-18.5, 1.25, 10.54, 0.14, 0.13, 1.21, silver)
  b(-18.4, 1.25, 10, 0.83, 0.12, 0.13, silver)
  for (const [x, z] of [
    [-18.5, 11],
    [-3.2, 10.5],
  ]) {
    b(x, 0.65, z, 0.26, 1.25, 0.26, iron)
    ring(b, x, 1.29, z, 0.32, 0.085, 0.1, 0xff473d, 12)
    b(x, 1.3, z, 0.65, 0.08, 0.08, gold)
  }
  for (const h of [0.31, 0.94]) b(-14.5, h, 13.5, 1.57, 0.22, 1.11, iron)
  for (const s of sides) b(-14.5 + s * 0.56, 0.62, 13.5, 0.14, 0.7, 0.74, iron)
  for (let j = 0; j < 8; j++)
    light(-15.13 + j * 0.18, 1.08, 13.5, 0.12, 0.1, 0.89, j % 2 ? 0xff5625 : amber)

  b(0, -0.09, 26, 64, 0.16, 12, 0x394253)
  for (const s of sides) {
    b(0, -0.015, 26 + s * 4.86, 64, 0.045, 2.25, 0xada89b)
    b(0, 0.011, 26 + s * 3.41, 64, 0.011, 0.11, cream)
    for (let i = 0; i < 9; i++) b(s * (4 + i * 3.18), 0.003, 26, 2, 0.018, 0.16, gold)
    for (const x of [4, 14, 22, 30]) {
      b(x * s, 1.71, 20.6, 1.21, 3.42, 1.18, stone)
      for (const y of [0.26, 3.32]) b(x * s, y, 20.6, 1.55, 0.45, 1.56, cream)
      light(x * s, 3.98, 20.6, 0.67, 0.94, 0.67, amber)
      b(x * s, 4.51, 20.6, 0.89, 0.16, 0.89, iron)
    }
    for (let j = 0; j < 70; j++) {
      const x = s * (4.5 + j * 0.37),
        h = 2.36 + 0.31 * Math.cos(j * 0.21)
      b(x, h / 2, 20.6, 0.078, h, 0.08, iron)
      b(x, h, 20.6, 0.14, 0.23, 0.15, gold, 0, 0, 0.75)
    }
    for (const y of [0.38, 1.86]) b(s * 17, y, 20.6, 26, 0.12, 0.12, iron)
  }
  for (let i = 0; i < 10; i++) b(0, 0.006, 22.76 + i * 0.72, 4.33, 0.02, 0.43, ivory)
  b(5, 1.56, 22.5, 0.19, 3.15, 0.19, iron)
  b(5, 2.86, 22.5, 0.72, 1.46, 0.53, iron)
  b(-6.5, 0.34, 23.17, 0.54, 0.72, 0.54, 0x202033)
  b(-6.5, 0.62, 23.17, 0.56, 0.18, 0.56, gold)
}

// A single instanced pass for all visible rings. The same lathed profile and
// travelling rim as M2, with a per-instance phase and opacity.
function indicators(scene: T.Scene, level: ManorLevel) {
  const geo = haloGeometry()
  geo.setAttribute('travel', geo.morphAttributes.position![0])
  delete geo.morphAttributes.position
  const values = new T.InstancedBufferAttribute(new Float32Array(level.devices.length * 2), 2)
  geo.setAttribute('pulse', values)
  const rings = new T.InstancedMesh(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
      attribute vec3 travel;
      attribute vec4 color;
      attribute vec2 pulse;
      varying vec4 tint;
      void main(){
        tint = color * vec4(instanceColor, pulse.y);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position+travel*pulse.x,1.);
      }`,
      fragmentShader: `varying vec4 tint;
      void main(){
        gl_FragColor=tint;
        #include <colorspace_fragment>
      }`,
    }),
    level.devices.length,
  )
  rings.renderOrder = 6
  rings.frustumCulled = false
  scene.add(rings)
  const cylinder = new T.CylinderGeometry(1.31, 1.31, 0.36, 32)
  const proxy = new T.MeshBasicMaterial({ visible: false })
  const pickables = level.devices.map(({ id, pos, floor = 0 }) => {
    const halo = group(scene, pos[0], pos[1] + 0.11, pos[2])
    halo.scale.setScalar(floor === 0 ? 1.24 : 0.95)
    const hit = new T.Mesh(cylinder, proxy)
    halo.add(hit)
    return { id, floor, hit, halo, state: '就绪', tint: new T.Color(), pulse: 0, opacity: 1 }
  })
  function draw() {
    let i = 0
    for (const p of pickables) {
      if (!p.halo.visible) continue
      p.halo.updateMatrix()
      rings.setMatrixAt(i, p.halo.matrix)
      rings.setColorAt(i, p.tint)
      values.setXY(i++, p.pulse, p.opacity)
    }
    rings.visible = i > 0
    rings.count = i
    rings.instanceMatrix.needsUpdate = values.needsUpdate = true
    if (rings.instanceColor) rings.instanceColor.needsUpdate = true
  }
  return { pickables, rings, draw }
}

function cart(b: Box, janitor: boolean, candles: boolean) {
  const metal = janitor ? silver : gold
  for (const s of sides)
    for (const t of sides) {
      b(s * 0.55, 0.13, t * 0.32, 0.24, 0.25, 0.14, iron)
      b(s * 0.55, 0.63, t * 0.32, 0.056, 0.98, 0.056, metal)
    }
  for (const h of [0.29, 0.93]) b(0, h, 0, 1.27, 0.08, 0.8, metal)
  b(0.61, 1.09, 0, 0.14, 0.11, 0.87, iron)
  if (janitor) {
    b(-0.23, 0.61, 0, 0.66, 0.55, 0.61, 0x158abc)
    b(-0.23, 0.88, 0, 0.71, 0.08, 0.67, 0x62e1ff)
    b(0.38, 1.17, 0.2, 0.06, 1.84, 0.06, stone, 0, 0, -0.15)
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.46 + i * 0.25
    b(x, 1.14, 0, 0.13, 0.34, 0.14, janitor ? [0xffc22e, 0x32b7da][i % 2] : candles ? wine : teal)
    b(x, 1.36, 0, 0.072, 0.14, 0.071, gold)
    b(x, 1.15, 0.01, 0.14, 0.09, 0.15, ivory)
    b(x, 1.12, -0.21, 0.05, 0.28, 0.05, ivory)
    b(x, 1.28, -0.21, 0.12, 0.16, 0.12, candles ? amber : silver)
  }
}
function motorcar(b: Box, limo: boolean) {
  const c = limo ? 0x121829 : 0x243b60,
    l = limo ? 4.6 : 4
  b(0, 0.61, 0, l, 0.61, 1.54, c)
  b(-0.2, 1.15, 0, l - 1.6, 0.55, 1.42, 0x547599)
  b(-0.2, 1.45, 0, l - 1.65, 0.1, 1.48, c)
  for (const s of sides) {
    b(0, 0.92, s * 0.774, l - 0.16, 0.055, 0.052, silver)
    b((s * l) / 2, 0.44, 0, 0.09, 0.15, 1.58, silver)
    b(s * (l / 2 - 0.74), 0.32, 0, 0.62, 0.62, 1.62, iron)
    for (const j of sides) {
      b(s * (l / 2 - 0.74), 0.32, j * 0.82, 0.36, 0.36, 0.05, silver)
      b((s * l) / 2, 0.72, j * 0.51, 0.1, 0.19, 0.4, s > 0 ? ivory : wine)
      b(-0.2 + j * (l / 2 - 0.84), 1.19, s * 0.725, 0.09, 0.53, 0.1, c)
    }
    b(-0.14, 1.19, s * 0.72, 0.13, 0.55, 0.06, c)
  }
}

// Soft additive light around the lamps and panes in one billboard pass.
// The facade glows are last, so the cutaway can omit them by changing count.
function lampGlows(scene: T.Scene) {
  const lights: number[][] = []
  for (const s of sides) {
    for (const z of [4.9, 16.8])
      for (const x of [4.6, 12.4, 21.1, 29.8]) lights.push([s * x, 2.93, z, 4.5])
    for (const z of [-27, -18, -9, 0]) lights.push([s * 20, 2.93, z, 4.5])
    for (const x of [4, 14, 22, 30]) lights.push([s * x, 3.98, 20.6, 5.6])
  }
  const gardenCount = lights.length
  for (const s of sides)
    for (const y of [2, 6]) {
      for (let j = -14; j <= 14; j += 4) {
        if (s === 1) lights.push([j, y, -26.33, 6], [j, y, 2.34, 6])
      }
      for (let j = -24; j <= 0; j += 4) lights.push([16.33 * s, y, j, 6])
    }
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `varying vec2 coord;
      void main(){
        coord=position.xy*2.;
        vec4 p=modelViewMatrix*instanceMatrix[3];
        p.xy+=position.xy*instanceMatrix[0].x;
        p.z+=.37;
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `varying vec2 coord;
      void main(){
        float radius=length(coord);
        gl_FragColor=vec4(1.,.56,.13,.62*pow(max(0.,1.-radius),2.4));
      }`,
    }),
    lights.length,
  )
  lights.forEach(([x, y, z, w], i) =>
    mesh.setMatrixAt(i, new T.Matrix4().makeScale(w, w, w).setPosition(x, y, z)),
  )
  mesh.frustumCulled = false
  scene.add(mesh)
  return { mesh, gardenCount }
}

export function buildManorScene(scene: T.Scene, level: ManorLevel) {
  const staticMeshes: T.Mesh[] = []
  const roofGroup = group(scene),
    floor1Group = group(scene),
    floor2Group = group(scene),
    gardenGroup = group(scene)
  const balconyRailIntact = group(floor2Group),
    balconyRailBroken = group(floor2Group)
  const exteriorWalls = {
    north: group(scene, 0, 0, -25.75),
    south: group(scene, 0, 0, 1.75),
    east: group(scene, 15.75, 0, -12),
    west: group(scene, -15.75, 0, -12),
  }
  exteriorWalls.north.rotation.y = Math.PI
  exteriorWalls.east.rotation.y = Math.PI / 2
  exteriorWalls.west.rotation.y = -Math.PI / 2
  function scenery(parent: T.Group, fn: (box: Box, glow: Box) => void) {
    const solid = makeBatch(parent),
      lights = makeBatch(parent, lit)
    fn(solid.box, lights.box)
    staticMeshes.push(solid.build(), lights.build(false, false))
  }
  for (const [name, wall] of Object.entries(exteriorWalls)) {
    scenery(wall, (b, l) => facade(name === 'east' || name === 'west' ? 28 : 32, name === 'south', b, l))
  }
  const dome = makeBatch(roofGroup, glass)
  scenery(roofGroup, (b, l) => roof(b, l, dome.box))
  staticMeshes.push(dome.build(false, false))
  function cabinet(b: Box, id: string) {
    const [x, , z] = level.devices.find((d) => d.id === id)!.pos
    b(x, 0.8, z, 1.04, 1.6, 0.66, slate)
    b(x, 0.92, z + 0.36, 0.83, 1.12, 0.12, silver)
    for (let i = 0; i < 4; i++) b(x, 0.63 + i * 0.16, z + 0.44, 0.52, 0.08, 0.07, iron)
  }
  scenery(floor1Group, (b, l) => {
    hall(level, b, l)
    cabinet(b, 'MAIN_BREAKER')
    b(-14.2, 0.34, -21.44, 2, 0.68, 1.35, iron)
    b(-14.2, 0.69, -21.44, 2.13, 0.1, 1.48, silver)
  })
  scenery(floor2Group, gallery)
  const canopy = makeBatch(gardenGroup)
  scenery(gardenGroup, (b, l) => {
    garden(level, b, l, canopy.box)
    cabinet(b, 'GARDEN_POWER')
  })
  const pergola = canopy.build(false)
  const glow = lampGlows(scene)
  staticMeshes.push(pergola, glow.mesh)
  const rail = makeBatch(balconyRailIntact),
    broken = makeBatch(balconyRailBroken)
  railing(rail.box, 8.5, -11, 3.2, true)
  for (const s of sides)
    for (let i = 0; i < 4; i++)
      broken.box(
        8.5 - i * 0.05,
        4.39,
        -11 + s * (1.53 - i * 0.09),
        0.09,
        0.45 + i * 0.087,
        0.09,
        i % 2 ? gold : iron,
        0,
        s * 0.48,
        0.28,
      )
  staticMeshes.push(rail.build(), broken.build())
  const halos = indicators(scene, level)
  staticMeshes.push(halos.rings)
  const cube = new T.BoxGeometry()
  function prop(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    build: (b: Box) => void,
    material?: T.Material,
  ) {
    const obj = group(parent, x, y, z),
      batch = makeBatch(obj, material)
    build(batch.box)
    batch.build(!material, !material)
    return obj
  }
  function bulb(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: number,
  ) {
    const m = new T.Mesh(cube, new T.MeshBasicMaterial({ color: c, toneMapped: false }))
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  const chandelier = group(floor1Group, 0, 7.6, -11)
  prop(chandelier, 0, 0, 0, (b) => {
    b(0, 0, 0, 0.22, 1.86, 0.22, gold)
    for (const [r, y] of [
      [2.35, 0.22],
      [1.64, -0.11],
      [0.9, -0.42],
    ]) {
      ring(b, 0, y, 0, r, 0.14, 0.17, gold, 32)
      for (let j = 0; j < 12; j++) b(0, y, 0, 0.064, 0.086, 2 * r, gold, (j * Math.PI) / 12)
    }
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4
      b(1.17 * Math.sin(a), 0.62, 1.17 * Math.cos(a), 0.065, 0.065, 2.52, gold, a, 0.35)
    }
  })
  prop(
    chandelier,
    0,
    0,
    0,
    (b) => {
      for (const [r, y, n] of [
        [2.35, 0.22, 36],
        [1.64, -0.11, 24],
        [0.9, -0.42, 16],
      ]) {
        for (let i = 0; i < n; i++) {
          const a = (i * tau) / n,
            x = r * Math.sin(a),
            z = r * Math.cos(a)
          b(x, y - 0.25, z, 0.11, i % 2 ? 0.34 : 0.54, 0.11, i % 2 ? amber : ivory, a)
          if (i % 2 === 0) b(x, y + 0.29, z, 0.16, 0.42, 0.16, 0xffd277, a)
        }
      }
    },
    lit,
  )
  const cable = bulb(floor1Group, 0, 8.86, -11, 0.08, 1.92, 0.08, silver)
  const pin = prop(floor2Group, -2.5, 5.25, -21.5, (b) => {
    b(0, 0, 0, 0.94, 0.17, 0.19, silver)
    b(-0.42, 0, 0, 0.25, 0.43, 0.31, 0xff3c35)
  })
  const sconce = prop(
    floor1Group,
    -9.5,
    4.2,
    -11,
    (b) => {
      for (let i = 0; i < 9; i++)
        b(
          0,
          -i * 0.14,
          0,
          0.89 - i * 0.093,
          0.16,
          0.57 - i * 0.06,
          i === 0 ? gold : i % 2 ? 0x9feaff : ivory,
          i * 0.37,
        )
    },
    lit,
  )
  const clean = prop(floor2Group, 12.4, 4.2, -11, (b) => cart(b, true, false))
  const west = prop(floor1Group, -6.8, 0, -6.8, (b) => cart(b, false, false))
  const east = prop(floor1Group, 9.2, 0, -8.2, (b) => cart(b, false, true))
  function puddle(parent: T.Group, zone: string, color: number, device?: string) {
    const a = level.zones.find((v) => v.id === zone)!
    const mesh = new T.Mesh(
      new T.CircleGeometry(1, 24),
      new T.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: 0.76,
        roughness: 0.08,
        metalness: 0.17,
        depthWrite: false,
      }),
    )
    mesh.rotation.x = -Math.PI / 2
    const center = device ? level.devices.find((d) => d.id === device)!.pos : null
    mesh.position.set(center?.[0] ?? a.x, 0.031, center?.[2] ?? a.z)
    parent.add(mesh)
    return (f: number) => {
      mesh.visible = f > 0
      mesh.scale.set(f * a.w * 0.59, f * a.d * 0.57, 1)
    }
  }
  const spills = [
    puddle(floor1Group, 'Z_CART_W_SPILL', 0xefbc57),
    puddle(floor1Group, 'Z_CART_E_SPILL', 0x4ebefe),
    puddle(gardenGroup, 'Z_FOUNTAIN', 0x158bea),
  ]
  const redWine = puddle(floor1Group, 'Z_WINE_SLIP', 0xcd092b)
  const oil = puddle(gardenGroup, 'Z_GATE_ROAD', 0x1a0d35, 'GATE_OIL')
  const bottle = prop(floor1Group, -11, 0, -20.5, (b) => {
    b(0, 0.34, 0, 0.32, 0.68, 0.31, wine)
    b(0, 0.76, 0, 0.14, 0.24, 0.14, gold)
    b(0, 0.33, 0, 0.33, 0.21, 0.32, cream)
  })
  const blade = prop(floor1Group, -14.2, 0.81, -21, (b) => {
    for (let j = 0; j < 15; j++)
      b(0, 0, 0, 0.22, 1.05, 0.055, j % 2 ? silver : ivory, 0, 0, (j * Math.PI) / 15)
    b(0, 0, 0, 0.23, 0.23, 0.18, iron)
  })
  const hood = prop(floor1Group, -14.2, 0.94, -21, (b) => {
    b(0, 0.22, 0, 1.32, 0.55, 0.38, 0xff9633)
    for (const s of sides) b(0.46 * s, 0.18, 0, 0.12, 0.52, 0.4, iron, 0, 0, -0.3)
  })
  // Fixed workbench, switch cabinets and ice carving.
  const swan = makeBatch(floor1Group, glass)
  swan.box(-14.2, 1.04, -21.83, 1.39, 0.59, 0.55, 0x52eaff)
  for (let j = 0; j < 5; j++) {
    swan.box(-14.68 + 0.14 * Math.sin(j), 1.35 + j * 0.18, -21.81, 0.26, 0.27, 0.29, 0x73ebff)
    swan.box(-14.25 + j * 0.16, 1.41, -21.78, 0.18, 0.28 + j * 0.16, 0.52, 0xcaffff, 0, 0, -0.45)
  }
  swan.box(-14.57, 2.18, -21.81, 0.48, 0.24, 0.34, 0xa9faff)
  const boxes = ['MAIN_BREAKER', 'GARDEN_POWER'].map((id) => {
    const [x, , z] = level.devices.find((d) => d.id === id)!.pos
    const parent = id === 'MAIN_BREAKER' ? floor1Group : gardenGroup
    const warning = bulb(parent, x, 1.35, z + 0.45, 0.46, 0.12, 0.1, 0x39f1a4)
    const arc = prop(
      parent,
      x,
      0.88,
      z + 0.58,
      (b) => {
        for (let i = 0; i < 7; i++)
          b((i - 3) * 0.27, 0.23 * (i % 2), 0, 0.058, 0.55, 0.058, 0x9ffaff, 0, 0, i % 2 ? 0.78 : -0.78)
      },
      lit,
    )
    return { id, warning, arc }
  })
  staticMeshes.push(swan.build(false))

  const spray = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ color: 0x9df8ff }), 96)
  const mist = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ color: 0xb8ecff }), 48)
  spray.frustumCulled = mist.frustumCulled = false
  gardenGroup.add(spray)
  floor1Group.add(mist)
  const matrix = new T.Matrix4()
  function droplets(time: number) {
    for (let i = 0; i < 96; i++) {
      const angle = ((i % 12) * tau) / 12,
        f = (Math.floor(i / 12) / 8 + time * 1.14) % 1
      matrix
        .makeScale(0.064, 0.12, 0.064)
        .setPosition(
          1.82 * f * Math.sin(angle),
          2.43 + f * (2.46 - 4.5 * f),
          11 + 1.82 * f * Math.cos(angle),
        )
      spray.setMatrixAt(i, matrix)
    }
    spray.instanceMatrix.needsUpdate = true
    if (!mist.visible) return
    for (let i = 0; i < 48; i++) {
      const f = (time * 1.46 + i * 0.377) % 1
      mist.setMatrixAt(
        i,
        matrix
          .makeScale(0.04, 0.19, 0.04)
          .setPosition(9.2 + 1.66 * f * Math.sin(i), 3.8 * (1 - f * f), -8.2 + 1.66 * f * Math.cos(i)),
      )
    }
    mist.instanceMatrix.needsUpdate = true
  }
  const flames = prop(
    floor1Group,
    9.2,
    0.14,
    -8.2,
    (b) => {
      for (let j = 0; j < 24; j++) {
        const h = 0.34 + 0.86 * Math.abs(Math.cos(5 * j))
        b(
          Math.cos(j) * 0.84,
          h / 2,
          Math.sin(j) * 0.65,
          0.32,
          h,
          0.29,
          j % 3 ? 0xff5d13 : 0xffce31,
          j,
          0,
          0.24,
        )
      }
    },
    lit,
  )
  const cloud = prop(
    gardenGroup,
    -16.5,
    0.76,
    11.5,
    (b) => {
      for (let j = 0; j < 18; j++)
        b(
          Math.sin(j) * 1.9,
          0.3 * Math.cos(j * 8),
          Math.cos(j) * 1.7,
          1.4,
          0.68,
          1.24,
          j % 2 ? 0xcce645 : 0x87d357,
          j,
        )
    },
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.19, depthWrite: false }),
  )
  const blast = prop(
    gardenGroup,
    -16.5,
    0.33,
    11.5,
    (b) => ring(b, 0, 0, 0, 1, 0.09, 0.41, 0xffab31),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.62,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  const beacon = bulb(gardenGroup, 18.5, 4.63, 11, 0.42, 0.33, 0.67, 0xe52721)
  const wave = prop(gardenGroup, 18.5, 0.16, 11, (b) => ring(b, 0, 0, 0, 1, 0.033, 0.08, 0xff625a), lit)
  const barrier = prop(gardenGroup, 4, 1.14, 20.6, (b) => {
    for (let j = 0; j < 16; j++) b(-j * 0.48, 0, 0, 0.48, 0.21, 0.17, j % 2 ? ivory : wine)
  })
  const red = bulb(gardenGroup, 5, 3.16, 22.82, 0.48, 0.49, 0.16, 0xff3026)
  const green = bulb(gardenGroup, 5, 2.54, 22.82, 0.48, 0.49, 0.16, 0x153c24)
  const cars = [true, false].map((limo) => prop(gardenGroup, 0, 0, 0, (b) => motorcar(b, limo)))
  const hazard = prop(
    cars[1],
    0,
    0.77,
    0,
    (b) => {
      for (const s of sides) for (const j of sides) b(2 * s, 0, j * 0.7, 0.16, 0.24, 0.21, 0xffb828)
    },
    lit,
  )
  // Non-repeating motions use simulation ticks outside a close-up, and
  // cinematic seconds for the shot that caused them (including a frozen win).
  function sync(
    sim: ManorSimulation,
    time: number,
    shot: GameCameraRequest | null,
    elapsed: number,
    simple: boolean,
  ) {
    glow.mesh.count = roofGroup.visible ? glow.mesh.instanceMatrix.count : glow.gardenCount
    pergola.visible = shot?.deathType !== 'explode'
    const dev = (id: string) => sim.devices.get(id)!
    const live = (id: string) => dev(id).activeUntil >= Math.max(0, sim.last)
    // A win freezes sim.last, and a skip may leave it just past the activation.
    // Keep completed impacts settled instead of rewinding their presentation.
    const seconds = (tick: number) =>
      shot?.tick === tick
        ? elapsed
        : sim.rank || sim.cameraRequests.some((req) => req.tick === tick)
          ? Math.max(2.8, (sim.last - tick) / 60)
          : (sim.last - tick) / 60
    const age = (id: string) => {
      const event = dev(id).lastActivatedEventId
      if (!event) return -1
      const tick = sim.events[event - 1].tick
      return seconds(tick)
    }
    balconyRailIntact.visible = !sim.railingBroken
    balconyRailBroken.visible = sim.railingBroken
    const drop = smooth(age('CHANDELIER_DROP'), 0.16, 0.66)
    chandelier.position.y = 7.6 - 6.88 * drop
    chandelier.rotation.z = drop * 0.14
    cable.visible = drop === 0
    pin.position.x = -2.5 - 0.88 * smooth(age('CHANDELIER_PIN'), 0, 0.27)
    pin.visible = age('CHANDELIER_PIN') < 0.27
    sconce.position.y = 4.2 - 3.77 * smooth(age('GLASS_SCONCE'), 0.18, 0.61)
    sconce.rotation.z = 1.41 * smooth(age('GLASS_SCONCE'), 0.54, 0.8)
    clean.position.x = 12.4 - 3.6 * smooth(age('CART_2F_CLEAN'), 0.14, 0.51)
    for (const { id, arc, warning } of boxes) {
      warning.material.color.setHex(sim.faults.has(id) ? 0xff3121 : 0x36ff99)
      arc.visible = live(id) && (simple || Math.sin(time * 14) > -0.54)
      arc.rotation.z = 0.22 * Math.sin(time * 12)
    }
    const since = (kind: string, source: string) => {
      const e = sim.events.findLast((e) => e.kind === kind && e.source === source)
      return !e ? -1 : seconds(e.tick)
    }
    for (const [i, obj] of [west, east].entries()) {
      const id = i ? 'CART_E' : 'CART_W'
      const tilt = dev(id).used ? smooth(since('cart_tip', id), 0, 0.31) : 0
      obj.rotation.z = tilt * (i ? -1.49 : 1.49)
      obj.position.y = tilt * 0.52
    }
    const fireAge = since('fire', 'CART_E'),
      wetAge = since('sprinkler', 'CART_E')
    flames.visible = fireAge >= 0 && wetAge < 0
    flames.scale.y = 1 + 0.28 * Math.sin(time * 19)
    mist.visible = wetAge >= 0 && wetAge < 1.84
    for (const [i, zone] of ['Z_CART_W_SPILL', 'Z_CART_E_SPILL', 'Z_FOUNTAIN'].entries()) {
      const event = sim.wetZones.get(zone)
      spills[i](event ? smooth(sim.last - sim.events[event - 1].tick, 0, 26) : 0)
    }
    droplets(time)
    blade.rotation.z = time * 16
    hood.position.y = 0.94 + 1.62 * smooth(age('SAW_GUARD'), 0, 0.37)
    hood.visible = age('SAW_GUARD') < 0.37
    bottle.rotation.z = dev('WINE_SPILL').used ? 1.39 : 0
    redWine(live('WINE_SPILL') ? smooth(age('WINE_SPILL'), 0, 0.33) : 0)
    cloud.visible = live('GAS_VALVE')
    cloud.rotation.y = time * 0.6
    cloud.position.y = 0.73 + 0.16 * Math.sin(time * 3)
    const flash = since('effect', 'GAS_VALVE')
    blast.visible = flash >= 0.48 && flash < 1.13
    const radius = 1 + smooth(flash, 0.48, 1.13) * 4
    blast.scale.set(radius, 1, radius)
    wave.visible = live('GARDEN_ALARM')
    wave.scale.setScalar(0.7 + ((time * 5) % 5))
    beacon.rotation.y = wave.visible ? time * 9 : 0
    beacon.material.color.setHex(
      wave.visible && (simple || Math.sin(time * 10) > 0) ? 0xff5045 : 0x752324,
    )
    const go = live('GATE_OVERRIDE'),
      crash = sim.publicObstacles.has('CRASH_BLOCK')
    red.material.color.setHex(go ? 0x421c1c : 0xff3026)
    green.material.color.setHex(go ? 0x45ff6a : 0x143a22)
    barrier.rotation.z = go ? -1.46 : 0
    oil(dev('GATE_OIL').used ? 0.77 : 0)
    hazard.visible = crash && (simple || Math.sin(time * 7) > 0)
    for (const [i, v] of sim.vehicles.entries()) {
      const k = i && crash ? smooth(age('GATE_OIL'), 0, 0.63) : 0
      const surge = i === 0 && shot?.deathType === 'crush' && shot.pos[2] > 20
      cars[i].position.set(
        surge ? shot.pos[0] - 2.3 + 6 * (elapsed - 0.54) : v.x + 5.4 * k,
        0,
        v.z + 0.53 * k,
      )
      cars[i].rotation.y = -k * 0.88
    }
  }
  return {
    staticMeshes,
    roofGroup,
    exteriorWalls,
    floor1Group,
    floor2Group,
    gardenGroup,
    balconyRailIntact,
    balconyRailBroken,
    chandelier,
    halos,
    sync,
  }
}
