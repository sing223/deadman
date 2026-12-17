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
  opacity: 0.56,
  roughness: 0.14,
  metalness: 0.18,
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
    [0, 0.94, 0.22, stone],
    [0.22, 0.68, 0.88, cream],
    [1.1, 0.9, 0.14, gold],
    [1.24, 0.6, 0.21, ivory],
    [1.45, 0.38, 0.55, cream],
    [2, 0.58, 0.28, ivory],
    [2.28, 0.24, 0.14, stone],
    [2.42, 0.36, 0.46, cream],
  ]) {
    box(x, y + h + d / 2, z, w, d, w * 0.85, c)
  }
  box(x - 0.24, y + 2.2, z + 0.15, 0.15, 0.98, 0.24, cream, 0, 0.27, -0.4)
  box(x + 0.34, y + 2.58, z, 0.13, 0.88, 0.18, ivory, 0, 0, -0.26)
  box(x + 0.44, y + 3.04, z, 0.27, 0.13, 0.27, gold)
}

// Facades are drawn in local coordinates, with +Z pointing out into the gardens.
function facade(width: number, entrance: boolean, b: Box, light: Box, westDoor = false) {
  const count = width / 4
  // West local X = world Z + 12. Leave the full 2 m gap open through the plinth.
  const spans = westDoor
    ? [
        [-14, 1.4],
        [3.4, 14],
      ]
    : entrance
      ? [
          [-16, -3],
          [3, 16],
        ]
      : [[-width / 2, width / 2]]
  for (const [a, c] of spans) {
    b((a + c) / 2, 4, 0, c - a, 8, 0.5, stone)
    b((a + c) / 2, 0.24, 0, c - a, 0.4, 0.87, cream)
  }
  if (westDoor) {
    b(2.4, 5.7, 0, 2, 4.6, 0.5, stone)
    for (const s of sides) {
      b(2.4 + s * 1.14, 1.7, 0, 0.28, 3.4, 0.74, cream)
      b(2.4 + s * 1.04, 1.7, 0, 0.08, 3.4, 0.82, gold)
    }
    for (let j = -6; j <= 6; j++) {
      const y = 3.46 + 0.34 * Math.sqrt(1 - (j / 6) ** 2)
      b(2.4 + j * 0.19, y + 0.07, 0, 0.2, 0.14, 1.26, j === 0 ? gold : ivory)
      light(2.4 + j * 0.19, y - 0.03, 0, 0.19, 0.06, 1.22, amber)
    }
  }
  for (const y of [3.94, 7.92]) {
    if (entrance && y < 4) {
      for (const s of sides) b(s * 9.5, y, 0, 13, 0.4, 0.87, cream)
    } else b(0, y, 0, width + 0.4, 0.4, 0.87, cream)
    b(0, y + 0.21, 0, width + 0.55, 0.08, 0.98, gold)
  }
  for (let i = 0; i <= count; i++) {
    const x = 4 * i - width / 2
    if (!entrance || Math.abs(x) >= 3) {
      const start = westDoor && x === 2 ? 3.4 : 0
      b(x, 4 + start / 2, 0, 0.56, 8 - start, 0.96, cream)
      for (const y of [0.55, 3.58, 4.37, 7.58]) if (y > start) b(x, y, 0, 0.82, 0.33, 1.18, ivory)
      b(x, 4 + start / 2, 0.52, 0.22, 6.85 - start, 0.1, stone)
    }
    if (i === count || (entrance && Math.abs(x + 2) < 3)) continue
    for (const h of [0.6, 4.55]) {
      const u = x + 2
      if (westDoor && h < 4 && (u === 0 || u === 4)) continue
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
    // Open grand double doors swung inward so guests walk cleanly through the archway.
    b(0, 4.09, -0.06, 5.8, 0.18, 0.72, gold)
    for (const side of sides) {
      b(side * 2.55, 2.02, -0.92, 0.16, 3.88, 1.56, iron)
      light(side * 2.48, 2.08, -0.92, 0.08, 3.3, 1.24, 0xff9b42)
      b(side * 2.55, 2.02, -1.66, 0.18, 3.9, 0.14, gold)
    }
    // French doors swung inward beneath the fanlight. Keep the gallery runner clear.
    b(0, 7.5, 0, 4, 0.6, 0.52, iron)
    for (let j = -10; j <= 10; j++) {
      const h = 0.5 * Math.sqrt(1 - (j / 10.5) ** 2)
      light(j * 0.19, 7.2 + h / 2, 0, 0.168, h, 0.58, amber)
      b(j * 0.19, 7.25 + h, 0, 0.2, 0.1, 0.76, j === 0 ? gold : ivory)
    }
    for (const s of sides) {
      b(s * 2.74, 2, 0.25, 0.4, 4, 0.66, iron)
      light(s * 2.74, 2.4, 0.66, 0.29, 1.2, 0.28, amber)
      b(s * 2.5, 6, 0, 1, 3.6, 0.6, cream)
      b(s * 2.17, 5.7, 0, 0.34, 3, 0.84, ivory)
      for (const y of [4.37, 7.08]) b(s * 2.21, y, 0, 0.42, 0.2, 0.94, gold)
      light(s * 2.6, 6, 0.49, 0.27, 0.72, 0.32, 0xffd78a)
      for (const y of [5.6, 6.4]) b(s * 2.6, y, 0.49, 0.39, 0.09, 0.44, iron)
      const x = s * 1.85
      for (const z of [-1.2, -0.65, -0.1]) b(x, 5.7, z, 0.11, 2.98, 0.07, iron)
      for (let j = 0; j <= 4; j++) b(x, 4.26 + j * 0.72, -0.65, 0.13, 0.08, 1.16, j % 2 ? iron : gold)
      b(x - s * 0.11, 5.56, -1.11, 0.09, 0.34, 0.09, gold)
    }
  }
}

function roof(b: Box, light: Box, g: Box) {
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

  // VIP Private Restroom matching dark-blue slate mansard roof (X in [-22, -15.7], Z in [-12.6, -7.4]).
  b(-18.95, 2.92, -10.0, 6.5, 0.16, 5.65, cream)
  b(-18.95, 3.03, -10.0, 6.6, 0.06, 5.75, gold)
  for (let i = 0; i < 6; i++) {
    b(
      -18.95 + i * 0.22,
      3.16 + i * 0.18,
      -10.0,
      6.3 - i * 0.44,
      0.2,
      5.4 - i * 0.68,
      i % 2 ? slate : 0x293959,
    )
  }
  b(-17.8, 4.22, -10.0, 2.6, 0.09, 1.35, gold)

  // Exterior Pump & Electrical Control Room matching slate hipped roof (X in [7.4, 12.6], Z in [8.2, 13.8]).
  b(10.0, 2.74, 11.0, 5.56, 0.14, 5.96, cream)
  b(10.0, 2.84, 11.0, 5.64, 0.06, 6.04, gold)
  for (let i = 0; i < 6; i++) {
    b(
      10.0,
      2.98 + i * 0.18,
      11.0,
      5.3 - i * 0.72,
      0.2,
      5.7 - i * 0.72,
      i % 2 ? slate : 0x293959,
    )
  }
  b(10.0, 4.02, 11.0, 0.85, 0.12, 1.25, gold)
}

function conduit(b: Box, x1: number, z1: number, x2: number, z2: number, color = 0x262e3d, stripe = gold) {
  const len = Math.hypot(x2 - x1, z2 - z1)
  const ang = Math.atan2(x2 - x1, z2 - z1)
  const mx = (x1 + x2) / 2,
    mz = (z1 + z2) / 2
  b(mx, 0.028, mz, 0.22, 0.048, len + 0.14, color, ang)
  for (let d = 0.3; d < len; d += 0.65) {
    const f = d / len
    b(x1 + (x2 - x1) * f, 0.055, z1 + (z2 - z1) * f, 0.18, 0.012, 0.24, stripe, ang)
  }
}

function hallConduits(b: Box) {
  conduit(b, -14.7, -17.0, -10.2, -17.0)
  conduit(b, -10.2, -17.0, -10.2, -7.8)
  conduit(b, -10.2, -7.8, -7.6, -7.8)
  conduit(b, -10.2, -17.0, -10.2, -18.2)
  conduit(b, -10.2, -18.2, 7.8, -18.2)
  conduit(b, 7.8, -18.2, 7.8, -10.2)
  conduit(b, 7.8, -10.2, 8.2, -10.2)
}

function gardenConduits(b: Box) {
  conduit(b, 9.0, 9.3, 6.2, 9.3, 0x1e6ea8, 0x62e1ff)
  conduit(b, 6.2, 9.3, 2.0, 10.6, 0x1e6ea8, 0x62e1ff)
  conduit(b, 11.2, 11.35, 2.0, 11.35, 0x272f40, gold)
}

function stageDesk(b: Box, light: Box) {
  const x = 5.8,
    z = -20.2,
    cyan = 0x3fffff
  b(x, 0.43, z - 0.02, 1.8, 0.86, 0.86, iron)
  b(x, 0.96, z, 1.36, 0.19, 0.82, slate, 0, 0.23)
  for (let j = -4; j <= 4; j++) {
    const u = x + j * 0.14,
      f = 0.11 * Math.sin(j * 2)
    b(u, 1.056, z + 0.07, 0.045, 0.024, 0.39, iron, 0, 0.23)
    b(u, 1.09 - f * 0.23, z + 0.07 + f, 0.084, 0.055, 0.065, silver, 0, 0.23)
    light(u, 1.135, z - 0.24, 0.083, 0.047, 0.1, j % 2 ? cyan : amber, 0, 0.23)
  }
  for (const s of sides) {
    const u = x + s * 0.78
    for (const j of sides) b(u + j * 0.085, 0.97, z - 0.27, 0.04, 0.46, 0.06, silver)
    b(u, 1, z - 0.27, 0.045, 0.36, 0.06, silver, 0, 0, 0.45)
    b(u, 1.18, z - 0.2, 0.22, 0.19, 0.27, iron, 0, -0.16)
    light(u, 1.21, z - 0.05, 0.16, 0.14, 0.05, s > 0 ? cyan : amber, 0, -0.16)
  }
}

function hall(level: ManorLevel, b: Box, light: Box) {
  b(0, -0.18, -12, 32, 0.32, 28, iron)
  for (let i = -16; i < 16; i++)
    for (let j = -26; j < 2; j++) {
      const backstage = i < -8 && j < -14
      const trim = Math.abs(i + 0.5) === 8.5 || j === -20 || j === -3
      const color = backstage
        ? (i + j) % 2
          ? 0x354154
          : 0x2a3444
        : trim
          ? 0x514053
          : (i + j) % 2
            ? 0xe2d5c3
            : 0xabc0cb
      b(i + 0.5, -0.04, j + 0.5, 0.993, 0.08, 0.993, color)
    }
  // Brass threshold separating main ballroom marble from backstage prep studio.
  b(-9.4, 0.008, -13.5, 2.8, 0.02, 0.18, gold)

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

  // Gold-edged red carpet T-stage runway.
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
    // Velvet rope stanchions with wide unobstructed side passages at z in [-12.5, -7.9].
    const segments: [number, number][] = [
      [-4.3, -6.1],
      [-6.1, -7.9],
      [-12.5, -14.0],
    ]
    const posts = [-4.3, -6.1, -7.9, -12.5, -14.0]
    for (const z of posts) {
      b(3.56 * s, 0.45, z, 0.08, 0.9, 0.08, gold)
      b(3.56 * s, 0.062, z, 0.38, 0.12, 0.38, gold)
      b(3.56 * s, 0.95, z, 0.16, 0.16, 0.16, gold)
    }
    for (const [z0, z1] of segments) {
      const span = z1 - z0
      for (let j = 0; j < 8; j++)
        b(
          3.56 * s,
          0.81 - 0.2 * Math.sin(((j + 0.5) * Math.PI) / 8),
          z0 + ((j + 0.5) * span) / 8,
          0.068,
          0.072,
          Math.abs(span) / 7.5,
          wine,
        )
    }
    // Stage backdrop velvet curtains flanking the central north arch.
    for (let j = 0; j < 9; j++)
      b(s * (2.8 + j * 0.36), 1.9, -18.5, 0.38, 3.8, 0.42, j % 2 ? 0x8f1231 : 0xc22e45)
    // Lower half of the twin symmetrical south-climbing staircases (steps 1..10) + stepped mahogany under-stair trim.
    for (let i = 1; i <= 10; i++) {
      const y = 0.2 * i,
        z = -7.2 + ((i - 0.5) * 6.4) / 21
      b(13.6 * s, y / 2, z, 2.58, y, 0.34, 0x4b2f42)
      b(13.6 * s, y - 0.05, z, 2.6, 0.1, 0.35, cream)
      b(13.6 * s, y + 0.007, z, 1.76, 0.017, 0.35, wine)
      for (const j of sides) {
        const x = 13.6 * s + 1.2 * j
        b(x, y + 0.9, z, 0.14, 0.11, 0.42, gold, 0, -0.58)
        if (i % 2) b(x, y + 0.42, z, 0.09, 0.87, 0.09, iron)
      }
    }
    // Welcoming foyer potted palms tucked against the south entry wall.
    b(s * 4.5, 0.38, 0.65, 0.72, 0.76, 0.72, stone)
    b(s * 4.5, 0.8, 0.65, 0.8, 0.1, 0.8, gold)
    for (let k = 0; k < 3; k++) b(s * 4.5, 1.15 + k * 0.35, 0.65, 1.05 - k * 0.25, 0.42, 1.05 - k * 0.25, teal)
  }
  b(0, 3.86, -18.5, 12.8, 0.26, 0.54, gold)
  for (let j = -5; j <= 5; j++) light(j, 3.62, -18.14, 0.2, 0.32, 0.2, amber)

  // Cocktail tables placed strictly in non-walkway architectural pockets.
  for (const [x, z] of [
    [-5.2, -1.2],
    [5.2, -1.2],
    [8.6, -17.0],
    [-2.2, -23.5],
    [2.2, -23.5],
  ]) {
    b(x, 0.5, z, 0.18, 1, 0.18, gold)
    b(x, 0.1, z, 0.66, 0.18, 0.66, iron)
    b(x, 1, z, 1.18, 0.14, 1.18, cream, Math.PI / 4)
    for (const j of sides) b(x + j * 0.2, 1.22, z, 0.11, 0.32, 0.11, j > 0 ? wine : gold)
  }
  // East wall banquet sideboard & candelabra display (completely clear of walkways).
  b(14.8, 0.5, -13.0, 1.0, 1.0, 4.4, 0x4b2f42)
  b(14.8, 1.04, -13.0, 1.12, 0.1, 4.55, cream)
  for (const z of [-14.4, -13.0, -11.6]) {
    b(14.8, 1.32, z, 0.14, 0.46, 0.14, gold)
    light(14.8, 1.62, z, 0.2, 0.22, 0.2, amber)
  }

  // Rebuilt Backstage Ice-Sculpture & Banquet Catering Studio.
  // Flush West-wall stainless steel ice-carving butcher bench.
  b(-14.7, 0.44, -21.2, 1.48, 0.88, 4.4, 0x455163)
  b(-14.66, 0.91, -21.2, 1.6, 0.1, 4.56, silver)
  b(-14.2, 0.96, -21.0, 0.16, 0.05, 1.25, iron) // recessed circular saw blade slot
  // North-wall backstage catering prep counter with integrated stainless prep sink (WINE_SPILL) & champagne tray (EMETIC_VALVE).
  b(-11.0, 0.44, -24.6, 5.4, 0.88, 1.25, 0x455163)
  b(-11.0, 0.91, -24.6, 5.56, 0.1, 1.38, silver)
  // Left station: recessed stainless catering prep sink + tall chrome faucet + red shutoff wheel at x = -11.8.
  b(-11.8, 0.962, -24.55, 1.46, 0.04, 0.88, iron)
  b(-11.8, 0.985, -24.55, 1.3, 0.015, 0.72, 0x44b8f2)
  b(-11.8, 1.22, -25.02, 0.09, 0.54, 0.09, silver)
  b(-11.8, 1.47, -24.84, 0.09, 0.09, 0.4, silver)
  b(-11.8, 1.4, -24.68, 0.08, 0.16, 0.08, gold)
  b(-11.42, 1.07, -24.98, 0.08, 0.2, 0.08, iron)
  ring(b, -11.42, 1.18, -24.98, 0.13, 0.045, 0.05, 0xff3b30, 10)
  // Right station: silver champagne tray & 3 chilled champagne flutes right on the stainless counter at x = -9.4.
  b(-9.4, 0.985, -24.42, 1.12, 0.04, 0.68, ivory)
  b(-9.4, 1.01, -24.42, 1.04, 0.015, 0.6, silver)
  for (const dx of [-0.26, 0, 0.26]) {
    b(-9.4 + dx, 1.08, -24.42, 0.045, 0.14, 0.045, ivory)
    b(-9.4 + dx, 1.21, -24.42, 0.13, 0.15, 0.13, gold)
    light(-9.4 + dx, 1.3, -24.42, 0.145, 0.04, 0.145, 0xb1faff)
  }

  for (const [jx, jz] of [
    [-7.6, -7.8],
    [8.2, -10.2],
  ]) {
    b(jx, 0.14, jz, 0.56, 0.28, 0.56, iron)
    b(jx, 0.29, jz, 0.48, 0.05, 0.48, gold)
    light(jx, 0.34, jz, 0.22, 0.06, 0.22, 0x59e9ff)
  }
  // Fire-suppression wall riser box tucked cleanly against the East wall beside CART_E.
  b(15.25, 1.9, -10.2, 0.16, 3.8, 0.16, 0xc93535)
  b(15.12, 1.35, -10.2, 0.34, 0.56, 0.48, 0x992323)
  b(15.05, 1.35, -10.2, 0.1, 0.36, 0.3, gold)
}

function railing(b: Box, x: number, z: number, len: number, alongZ = false) {
  for (const y of [4.36, 5.16]) b(x, y, z, alongZ ? 0.13 : len, 0.12, alongZ ? len : 0.13, gold)
  const n = Math.max(2, Math.ceil(len / 0.42))
  for (let i = 0; i <= n; i++) {
    const off = len * (i / n - 0.5),
      w = i % 4 ? 0.074 : 0.16
    b(x + (alongZ ? 0 : off), 4.72, z + (alongZ ? off : 0), w, 1.04, w, i % 4 ? iron : gold)
  }
}

function stoneRail(b: Box, x: number, z: number, length: number, alongZ = false, baseY = 4.2) {
  for (const [y, h, w, c] of [
    [baseY + 0.08, 0.16, 0.22, stone],
    [baseY + 0.89, 0.06, 0.24, gold],
    [baseY + 0.96, 0.08, 0.28, ivory],
  ])
    b(x, y, z, alongZ ? w : length, h, alongZ ? length : w, c)
  const n = Math.round(length / 0.4)
  for (let i = 0; i < n; i++) {
    const off = length * ((i + 0.5) / n - 0.5)
    const u = alongZ ? x : x + off,
      v = alongZ ? z + off : z
    b(u, baseY + 0.51, v, 0.115, 0.7, 0.115, ivory)
    b(u, baseY + 0.36, v, 0.19, 0.22, 0.19, cream)
    b(u, baseY + 0.74, v, 0.17, 0.1, 0.17, cream)
  }
}

function terrace(b: Box) {
  b(0, 4.05, 4, 16, 0.3, 5, cream)
  b(0, 4.02, 4, 16.1, 0.065, 5.1, gold)
  b(0, 4.21, 3.85, 4, 0.02, 4.7, wine)
  for (const s of sides) {
    b(s * 1.9, 4.222, 3.85, 0.058, 0.008, 4.7, gold)
    stoneRail(b, s * 7.9, 4, 4.8, true)
    stoneRail(b, s * 5, 6.45, 6)
    for (const x of [2.18, 5, 7.83]) {
      b(s * x, 4.7, 6.45, 0.34, 1, 0.34, cream)
      b(s * x, 5.23, 6.45, 0.36, 0.06, 0.36, gold)
    }
  }
}

function gallery(b: Box, light: Box) {
  // Solid 2F marble slabs with stairwell openings ONLY in the South-West and South-East corners.
  for (const [x, z, w, d] of [
    [0, -22.5, 31, 6], // North gallery: z in [-25.5, -19.5]
    [0, -0.5, 24.4, 4], // South central gallery: x in [-12.2, 12.2], z in [-2.5, 1.5]
    ...sides.flatMap((s) => [
      [s * 12, -13.35, 7.0, 12.3], // 100% SOLID East & West galleries: x in [8.5,15.5], z in [-19.5, -7.2]
      [s * 10.35, -4.85, 3.7, 4.7], // Inner corridor beside stairwell: x in [8.5,12.2], z in [-7.2, -2.5]
      [s * 13.85, 0.35, 3.3, 2.3], // Top landing behind stairs: x in [12.2,15.5], z in [-0.8, 1.5]
      [s * 15.25, -4.0, 0.5, 6.4], // Outer wall curb beside stairs
    ]),
  ]) {
    b(x, 4.05, z, w, 0.3, d, 0xc0a885)
    b(x, 4.084, z, w + 0.03, 0.07, d + 0.03, gold)
  }
  for (const z of [-19.5, -2.5]) railing(b, 0, z, 17)
  railing(b, -8.5, -11, 17, true)
  for (const z of [-16.05, -5.95]) railing(b, 8.5, z, 6.9, true)

  // Protective 2F stairwell balustrades framing the south-climbing stair cutouts.
  for (const s of sides) {
    railing(b, s * 12.2, -4.0, 6.4, true)
    railing(b, s * 13.6, -7.2, 2.8, false)
  }

  // Seamless gallery crimson carpet runners with gold inlay.
  for (const s of sides) {
    b(s * 10, 4.209, -11, 1.86, 0.016, 17, 0x762039)
    for (const j of sides) b(s * 10 + j * 0.85, 4.221, -11, 0.054, 0.006, 17, gold)
    for (let i = 0; i < 8; i++) b(s * 10, 4.221, -18 + i * 2, 0.27, 0.008, 0.27, gold, Math.PI / 4)
  }
  for (const z of [-21.5, 0.2]) {
    b(0, 4.209, z, 22, 0.016, 1.86, 0x762039)
    for (const j of sides) b(0, 4.221, z + 0.85 * j, 22, 0.006, 0.054, gold)
  }

  // East 2F Staff Linen/Service Cabinet flush against the East wall right behind CART_2F_CLEAN.
  b(14.85, 4.8, -11.0, 1.1, 1.2, 3.2, 0x4b2f42)
  b(14.85, 5.44, -11.0, 1.18, 0.1, 3.3, cream)
  for (const z of [-11.8, -11.0, -10.2]) b(14.82, 5.62, z, 0.56, 0.24, 0.52, ivory)

  // Overhead fire-sprinkler pipe & nozzle mounted neatly beneath the 2F East slab directly above CART_E.
  b(12.2, 3.84, -10.2, 6.2, 0.1, 0.1, 0xc93535)
  b(9.2, 3.74, -10.2, 0.26, 0.18, 0.26, gold)
  light(9.2, 3.64, -10.2, 0.14, 0.08, 0.14, 0xff6f4a)

  // Upper half of the symmetrical south-climbing staircases (steps 11..21) + stepped wainscoting beneath.
  for (const s of sides) {
    for (let i = 11; i <= 21; i++) {
      const y = 0.2 * i,
        z = -7.2 + ((i - 0.5) * 6.4) / 21
      b(13.6 * s, y / 2, z, 2.58, y, 0.34, 0x4b2f42)
      b(13.6 * s, y - 0.05, z, 2.6, 0.1, 0.35, cream)
      b(13.6 * s, y + 0.007, z, 1.76, 0.017, 0.35, wine)
      for (const j of sides) {
        const x = 13.6 * s + 1.2 * j
        b(x, y + 0.9, z, 0.14, 0.11, 0.42, gold, 0, -0.58)
        if (i % 2) b(x, y + 0.42, z, 0.09, 0.87, 0.09, iron)
      }
    }
    // 2F North gallery classical sculptures & illuminated framed paintings.
    for (const x of [5.5, 11.5]) {
      statue(b, x * s, 4.2, -24.1)
      b(x * s, 6.24, -25.25, 3.2, 2.35, 0.2, gold)
      b(x * s, 6.24, -25.1, 2.98, 2.12, 0.12, slate)
      for (let j = 0; j < 7; j++)
        b(x * s - 1.24 + j * 0.41, 5.76, -25.0, 0.41, 0.54 + 0.44 * Math.sin(j), 0.1, teal)
      light(x * s + 0.7, 6.56, -25.0, 0.48, 0.48, 0.09, amber)
    }
    statue(b, 6 * s, 4.2, 1.0)
  }

  // 2F Overhead Structural Ceiling Truss & Ceiling-Mounted Chandelier Hoist Frame (y = 7.55).
  // Cross-truss spanning East-West along the north atrium edge (leaves 2F floor completely unobstructed!).
  b(0, 7.62, -19.2, 31.0, 0.24, 0.42, iron)
  b(0, 7.44, -19.2, 31.0, 0.1, 0.48, gold)
  for (let x = -14; x <= 14; x += 2) {
    b(x, 7.82, -19.2, 0.1, 0.34, 0.38, iron)
  }
  // Wall corbel brackets anchoring the ceiling truss into East & West walls.
  for (const s of sides) b(s * 15.1, 7.15, -19.2, 0.72, 0.9, 0.56, gold)
  // Longitudinal ceiling suspension girder carrying the steel cable straight to the chandelier pulley.
  b(0, 7.72, -18.0, 0.34, 0.26, 14.6, iron)
  b(0, 7.56, -18.0, 0.4, 0.08, 14.6, gold)
  // Central overhead pulley wheel directly above the crystal chandelier at (0, 7.65, -11).
  b(0, 7.48, -11.0, 0.64, 0.34, 0.64, gold)
  b(0, 7.42, -11.0, 0.44, 0.44, 0.16, iron)
  // Ceiling-mounted winch drum & motor housing at (0, 7.55, -19.2) + safety lock bracket at (-2.6, 7.55, -19.2).
  b(0, 7.62, -19.2, 1.56, 0.68, 0.96, slate)
  for (const dx of [-0.62, 0.62]) b(dx, 7.62, -19.2, 0.16, 0.82, 1.06, gold)
  b(-1.3, 7.62, -19.2, 2.3, 0.18, 0.22, silver) // locking shaft between winch and safety pin
  b(-2.6, 7.62, -19.2, 0.68, 0.52, 0.68, slate)
  b(-2.6, 7.9, -19.2, 0.74, 0.1, 0.74, gold)
  // Horizontal steel cable running along ceiling girder from winch drum to central chandelier pulley.
  b(0, 7.45, -15.1, 0.08, 0.08, 8.2, silver)
}

function portico(b: Box) {
  for (const s of sides) {
    for (const [x, z, w] of [
      [2.98, 3.75, 0.82],
      [4, 3.75, 0.82],
      [7.3, 5.2, 0.84],
    ]) {
      b(s * x, 1.95, z, 0.53, 3.1, 0.53, cream)
      b(s * x, 1.95, z, 0.53, 3.1, 0.53, ivory, Math.PI / 4)
      for (const y of [0.22, 3.68]) b(s * x, y, z, w, 0.44, w, ivory)
      for (const y of [0.47, 3.43]) b(s * x, y, z, w - 0.04, 0.06, w - 0.04, gold)
      for (const y of [0.57, 3.33]) b(s * x, y, z, w - 0.11, 0.14, w - 0.11, stone)
    }
  }
}

function restroomInterior(b: Box, light: Box) {
  // Checkered marble tiles + brass threshold at the arched west doorway into 1F west hall.
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 8; j++)
      b(-21.5 + i * 0.6, -0.04, -12.1 + j * 0.6, 0.6, 0.08, 0.6, (i + j) % 2 ? ivory : 0x455168)
  b(-15.8, 0.01, -9.6, 0.6, 0.02, 2, gold)

  // Walnut vanity, inset porcelain basin, gold faucet & illuminated gilt mirror.
  b(-18.8, 0.43, -11.4, 2.14, 0.86, 0.93, 0x55334a)
  b(-18.8, 0.91, -11.4, 2.2, 0.1, 1, ivory)
  b(-18.8, 0.966, -11.35, 0.92, 0.03, 0.54, silver)
  b(-18.8, 0.984, -11.35, 0.75, 0.01, 0.38, 0x6be0ff)
  b(-18.8, 1.06, -11.74, 0.08, 0.24, 0.08, gold)
  b(-18.8, 1.16, -11.61, 0.09, 0.08, 0.32, gold)
  b(-18.8, 1.81, -12.12, 2, 1.25, 0.12, gold)
  b(-18.8, 1.81, -12.04, 1.78, 1.08, 0.06, 0x9fcedc)
  for (const s of sides) {
    light(-18.8 + s * 1.08, 1.81, -12.1, 0.11, 1.18, 0.19, 0xffe2ae)
    b(-18.8 + s * 0.65, 0.68, -10.92, 0.29, 0.065, 0.07, gold)
  }

  // Open water-filled porcelain VIP toilet against the west wall (cistern, raised lid, rim & deep blue water bowl).
  b(-21.24, 0.5, -8.8, 0.34, 1.0, 0.82, ivory)
  b(-21.05, 0.84, -8.8, 0.06, 0.08, 0.2, gold)
  // Raised porcelain lid propped against cistern so the open water bowl is unmistakable.
  b(-21.02, 0.8, -8.8, 0.08, 0.56, 0.62, cream, 0, 0, -0.14)
  b(-20.78, 0.2, -8.8, 0.54, 0.4, 0.44, cream)
  b(-20.64, 0.42, -8.8, 0.92, 0.26, 0.72, ivory)
  // Rim walls surrounding the open glowing blue water basin at (-20.64, 0.54, -8.8).
  for (const s of sides) b(-20.64, 0.56, -8.8 + s * 0.29, 0.84, 0.08, 0.12, ivory)
  b(-20.24, 0.56, -8.8, 0.12, 0.08, 0.68, ivory)
  b(-21.02, 0.56, -8.8, 0.12, 0.08, 0.68, ivory)
  light(-20.64, 0.54, -8.8, 0.64, 0.03, 0.46, 0x42d4ff)
}

function restroomAnnexWall(
  wallName: string,
  b: Box,
  light: Box,
) {
  // Build restroom exterior walls in the same exteriorWalls groups as the main mansion so
  // camera cutaway透视 hides the camera-facing south wall identically to the main building.
  const wallBox = (cx: number, cz: number, w: number, d: number, windowed: boolean) => {
    b(cx, 1.425, cz, w, 2.85, d, stone)
    b(cx, 0.22, cz, w + 0.1, 0.44, d + 0.1, cream)
    b(cx, 2.75, cz, w + 0.16, 0.22, d + 0.16, ivory)
    b(cx, 2.62, cz, w + 0.18, 0.06, d + 0.18, gold)
    if (windowed) {
      const alongZ = d > w
      b(cx, 1.62, cz, alongZ ? d * 0 + 0.48 : 2.1, 1.35, alongZ ? 2.1 : 0.48, iron)
      light(cx, 1.62, cz, alongZ ? 0.52 : 1.82, 1.12, alongZ ? 1.82 : 0.52, amber)
      b(cx, 1.62, cz, alongZ ? 0.56 : 0.09, 1.24, alongZ ? 0.09 : 0.56, iron)
      b(cx, 0.92, cz, alongZ ? 0.62 : 2.34, 0.14, alongZ ? 2.34 : 0.62, ivory)
    }
  }
  if (wallName === 'south') {
    // REST_S: world (-19, -7.6) -> south local (x = -19, z = -7.6 - 1.75 = -9.35)
    wallBox(-19.0, -9.35, 6.0, 0.4, true)
  } else if (wallName === 'north') {
    // REST_N: world (-19, -12.4) -> north local (x = 19, z = -25.75 - (-12.4) = -13.35)
    wallBox(19.0, -13.35, 6.0, 0.4, false)
  } else if (wallName === 'west') {
    // REST_W: world (-21.8, -10.0) -> west local (x = -10 + 12 = 2.0, z = -15.75 - (-21.8) = 6.05)
    wallBox(2.0, 6.05, 5.2, 0.4, true)
  }
}

function launchPad(b: Box, light: Box) {
  b(25.3, -0.04, 14.3, 7, 0.1, 5.8, cream)
  b(25.3, 0.018, 14.3, 6.56, 0.016, 5.36, gold)
  b(25.3, 0.032, 14.3, 6.38, 0.012, 5.18, 0x45526b)
  for (const x of [22.08, 28.52])
    for (const z of [11.68, 16.92]) {
      b(x, 0.33, z, 0.15, 0.66, 0.15, iron)
      for (const y of [0.22, 0.43]) b(x, y, z, 0.16, 0.08, 0.16, gold)
      light(x, 0.68, z, 0.15, 0.09, 0.15, amber)
    }
  const colors = [gold, 0xff2559, 0x42eaff, 0xba74ff]
  for (const x of [24.8, 26.4]) {
    b(x, 0.18, 13.8, 1.1, 0.36, 2.6, iron)
    for (const s of sides) {
      b(x + s * 0.48, 0.59, 13.8, 0.11, 0.56, 2.6, slate)
      b(x + s * 0.48, 0.88, 13.8, 0.12, 0.065, 2.6, gold)
      for (let i = 0; i < 4; i++) {
        const u = x + s * 0.19,
          z = 12.9 + i * 0.6
        const c = colors[s > 0 ? 3 - i : i]
        b(u, 0.88, z, 0.33, 1.14, 0.33, c, 0, -0.13)
        light(u, 1.43, z - 0.072, 0.35, 0.09, 0.35, c, 0, -0.13)
        b(u, 1.455, z - 0.078, 0.24, 0.055, 0.24, iron, 0, -0.13)
      }
    }
  }
  b(23.5, 0.48, 14.5, 0.64, 0.96, 1.1, iron)
  b(23.5, 1.04, 14.5, 0.58, 0.26, 1.03, slate, 0, 0, 0.34)
  for (let i = -2; i <= 2; i++) {
    b(23.37, 1.16, 14.5 + i * 0.19, 0.18, 0.09, 0.1, i ? silver : wine, 0, 0, 0.34)
    light(23.63, 1.235, 14.5 + i * 0.19, 0.1, 0.06, 0.1, i ? amber : 0xff3066, 0, 0, 0.34)
  }
  b(23.5, 1.22, 14.5, 0.11, 0.16, 0.11, gold)
}

function garden(level: ManorLevel, b: Box, light: Box, canopy: Box) {
  b(0, -0.72, 0, 64, 1.28, 64, 0x1c3440)
  b(0, -0.14, 0, 64, 0.2, 64, 0x195541)
  for (const s of sides) {
    b(s * 31.95, -0.39, 0, 0.1, 0.09, 64, gold)
    b(0, -0.39, s * 31.95, 64, 0.09, 0.1, gold)
  }

  // Unified classical checkered stone-tile courtyard plaza from West Pergola west line (-20.6) to East Kiosk east line (+21.9).
  b(0.65, -0.058, 11.2, 42.8, 0.05, 18.6, 0x7d7669)
  const tileCols = 34,
    tileRows = 15
  const tileW = 42.5 / tileCols,
    tileD = 18.4 / tileRows
  for (let ix = 0; ix < tileCols; ix++) {
    const tx = -20.6 + (ix + 0.5) * tileW
    for (let iz = 0; iz < tileRows; iz++) {
      const tz = 2.0 + (iz + 0.5) * tileD
      const border = ix === 0 || ix === tileCols - 1 || iz === 0 || iz === tileRows - 1
      const c = border ? 0xb5aa96 : (ix + iz) % 2 ? 0xd8cdb9 : 0xc6baa6
      b(tx, -0.022, tz, tileW - 0.035, 0.044, tileD - 0.035, c)
    }
  }
  // Short stone connectors only outside the unified front plaza (east to SE Fireworks Pad & south through gates to driveway).
  const nodes = new Map(level.nodes.map((n) => [n.id, n.pos]))
  for (const [from, to] of [
    ['N_FIREWORKS_S', 'N_FIREWORKS'],
    ['N_SE_PATH', 'N_FIREWORKS_S'],
    ['N_WEST_DRIVE', 'N_GAS_TERRACE'],
    ['N_FOUNTAIN_S', 'N_GATE_CROSS'],
  ]) {
    const [x, , z] = nodes.get(from)!,
      [u, , v] = nodes.get(to)!
    if (from === 'N_SE_PATH') {
      // Connect east edge of courtyard (x=21.9) cleanly to SE fireworks pad.
      b(22.4, -0.026, 16.3, 2.2, 0.048, 2.5, 0xc9bea9)
      continue
    }
    if (from === 'N_WEST_DRIVE') {
      b(-16.5, -0.026, 21.3, 2.8, 0.048, 2.4, 0xc9bea9)
      continue
    }
    if (from === 'N_FOUNTAIN_S') {
      b(0, -0.026, 21.3, 5.2, 0.048, 2.4, 0xc9bea9)
      continue
    }
    const len = Math.hypot(u - x, v - z),
      angle = Math.atan2(u - x, v - z)
    b((u + x) / 2, -0.026, (v + z) / 2, 2.5, 0.048, len + 0.8, 0xc9bea9, angle)
  }
  // Crimson grand entrance carpet extending beneath the overhanging 2F terrace to N_FIREWORK_VIEW (z=6.6).
  b(0, 0.008, 4.55, 3.84, 0.018, 5.1, gold)
  b(0, 0.016, 4.55, 3.56, 0.014, 4.92, wine)

  // Central Ornamental Fountain inlaid cleanly onto the square courtyard pavers (no jagged star corners!).
  for (const r of [3.55, 4.45]) ring(b, 0, 0.012, 11, r, 0.1, 0.01, gold, 32)
  for (const [r, h, y, c] of [
    [2.02, 0.24, 0.12, stone],
    [1.88, 0.39, 0.36, cream],
    [1.95, 0.13, 0.58, ivory],
  ]) {
    ring(b, 0, y, 11, r, 0.26, h, c)
  }
  for (let j = 0; j < 8; j++) light(0, 0.31, 11, 3.4, 0.09, 1.38, 0x32c6f8, (j * Math.PI) / 8)
  for (const [w, y, h] of [
    [0.92, 0.5, 0.66],
    [0.42, 1, 0.88],
    [1.54, 1.44, 0.18],
    [0.3, 1.74, 0.63],
    [0.86, 2.1, 0.13],
    [0.24, 2.28, 0.32],
  ]) {
    for (let i = 0; i < 3; i++) b(0, y, 11, w, h, w, cream, (i * Math.PI) / 6)
  }
  ring(light, 0, 1.55, 11, 0.72, 0.14, 0.08, 0x73efff)

  // Exterior Garden Pump & Electrical Control Room (庄园水电控制室: X in [7.4, 12.6], Z in [8.2, 13.8]; roof lives in roofGroup!).
  b(10.0, -0.01, 11.0, 5.2, 0.06, 5.6, 0x525d6e) // interior utility concrete floor
  b(7.2, 0.01, 11.0, 0.6, 0.03, 2.4, gold) // open doorway threshold
  for (const a of level.blockers) {
    if (!a.id.startsWith('CTRL_')) continue
    const w = a.maxX - a.minX,
      d = a.maxZ - a.minZ,
      h = a.maxY!
    const x = a.minX + w / 2,
      z = a.minZ + d / 2
    b(x, h / 2, z, w, h, d, stone)
    b(x, 0.22, z, w + 0.08, 0.44, d + 0.08, cream)
    b(x, h + 0.06, z, w + 0.12, 0.12, d + 0.12, cream)
  }
  // Open West arched doorway lintel & corner limestone pilasters.
  b(7.6, 2.46, 11.0, 0.44, 0.3, 2.55, cream)
  for (const cx of [7.6, 12.4])
    for (const cz of [8.4, 13.6]) b(cx, 1.32, cz, 0.52, 2.64, 0.52, cream)
  light(10.0, 2.42, 11.0, 0.9, 0.1, 0.4, 0xffe49c)

  // Fountain Pump Valve assembly inside Control Room (9.0, 0, 9.1).
  b(9.0, 0.55, 8.95, 1.15, 1.1, 0.55, 0x26547c)
  b(9.0, 1.16, 8.95, 0.5, 0.22, 0.4, gold)
  b(9.0, 0.72, 9.3, 0.24, 0.24, 0.28, iron)
  ring(b, 9.0, 0.78, 9.48, 0.28, 0.075, 0.09, 0xff473d, 12)
  b(9.0, 0.78, 9.48, 0.54, 0.07, 0.07, gold)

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
    b(x, 0.16, z, w, 0.32, 1.5, stone)
    b(x, 0.33, z, w - 0.2, 0.17, 1.32, 0x54393a)
    for (let i = 0; i < w * 4 - 1; i++) {
      const u = x - w / 2 + 0.28 + i * 0.25,
        v = z + 0.42 * Math.sin(i * 4.2)
      b(u, 0.58, v, 0.41, 0.44, 0.4, i % 3 ? teal : 0x388950)
      b(
        u,
        0.84 + 0.09 * Math.sin(i),
        v,
        0.3,
        0.27,
        0.3,
        [0xff4665, 0xb81847, 0xff9b94, ivory][i % 4],
        i,
      )
    }
  }
  for (const s of sides) {
    for (const z of [4.8, 17.4]) for (const x of [4.5, 11.8, 21.4, 29.6]) lamp(x * s, z)
    for (const z of [-27, -18, -9, 0]) {
      if (s === -1 && z === -9) continue
      lamp(s * 20, z)
      hedge(s * 18.5, z, 1.3, 7.6)
    }
    for (const x of [9.6, 18.8, 26.2]) {
      roses(x * s, 3.55, 5.4)
      hedge(x * s, 2.55, 5.8, 0.78)
    }
    for (let i = 0; i < 8; i++) {
      const z = -28.6 + i * 6.4
      if (s === 1 && z >= 8) continue
      for (const x of [24.5, 29.8]) {
        const k = 1 + 0.22 * Math.cos(i * 3.73 + x)
        b(x * s, 0.83, z, 0.56, 1.8, 0.56, 0x594337)
        for (let j = 0; j < 6; j++) {
          const w = (3.4 - j * 0.51) * k
          b(x * s, (1.52 + j * 0.73) * k, z, w, k, w, [0x0c393a, 0x115342, 0x24654b][j % 3], 0.19 * i)
        }
      }
    }
    for (let i = 0; i < 5; i++) hedge((i * 4.25 + 1.95) * s, -29.5, 3.86, 1.7)
  }
  // South border rosebeds & hedges — with a clean 4.2m stone path break at x in [-18.6, -14.4] for West detour gate!
  for (const [x, w] of [
    [-9.2, 7.6],
    [-23.6, 7.6],
    [9.2, 7.6],
    [22.4, 8.0],
  ]) {
    roses(x, 17.9, w)
    hedge(x, 19.1, w + 0.6, 0.78)
  }
  // Decorative trimmed topiaries tucked cleanly outside all walkways.
  for (const [u, z] of [
    [-5.8, 6.2],
    [-11.8, 6.2],
    [-5.2, 14.0],
    [-11.8, 14.0],
    [10.0, 17.0],
  ]) {
    b(u, 0.44, z, 0.46, 0.88, 0.46, stone)
    for (let i = 0; i < 3; i++)
      b(u, 1.14 + i * 0.43, z, 1.38 - i * 0.34, 0.54, 1.38 - i * 0.34, 0x238553)
  }

  // West Smoking Pergola Pavilion & East Iron Sentry Kiosk (standing cleanly on the unified square pavers!).
  for (const s of sides) {
    for (const j of sides) {
      const x = -16.5 + s * 3.45,
        z = 11.5 + j * 2.9
      b(x, 1.66, z, 0.38, 3.34, 0.38, cream)
      b(x, 3.21, z, 0.78, 0.45, 0.78, stone)
      b(18.5 + 2.0 * s, 1.52, 11 + j * 1.9, 0.15, 3.04, 0.15, iron)
    }
    canopy(-16.5, 3.49, 11.5 + s * 2.9, 8.2, 0.26, 0.4, 0x8c634a)
    b(18.5, 2.98, 11 + s * 1.9, 4.35, 0.18, 0.22, gold)
    statue(b, 15.8, 0, 11 + s * 3.4)
    roses(18.5, 11 + s * 3.68, 5.4)
    for (let j = 0; j < 13; j++) b(20.5, 0.76, 9.1 + j * 0.31, 0.08, 1.52, 0.08, iron)
  }
  for (let j = 0; j < 11; j++) {
    const x = -20.25 + j * 0.75
    canopy(x, 3.74, 11.5, 0.2, 0.29, 7.0, 0xad8060)
    for (const s of sides) light(x, 3.3, 11.5 + s * 2.9, 0.16, 0.21, 0.17, amber)
  }
  for (let i = 0; i < 5; i++) b(18.5, 3.15 + i * 0.18, 11, 4.7 - i * 0.83, 0.2, 4.7 - i * 0.83, slate)
  // Roof-mounted beacon mast (starts above roof y=3.95 so the interior kiosk floor is 100% open!).
  b(18.5, 4.25, 11, 0.18, 0.56, 0.18, iron)

  // West Terrace gas cylinders & GAS_VALVE at (-19.0, 0, 11.0).
  for (let j = 0; j < 3; j++) {
    b(-19.2 + j * 0.3, 0.49, 10.0, 0.26, 1, 0.26, 0xe54a33)
    b(-19.2 + j * 0.3, 1.11, 10.0, 0.09, 0.32, 0.09, gold)
  }
  b(-19.0, 1.25, 10.54, 0.14, 0.13, 1.18, silver)
  b(-18.9, 1.25, 10.0, 0.83, 0.12, 0.13, silver)
  b(-19.0, 0.65, 11.0, 0.26, 1.25, 0.26, iron)
  ring(b, -19.0, 1.29, 11.0, 0.32, 0.085, 0.1, 0xff473d, 12)
  b(-19.0, 1.3, 11.0, 0.65, 0.08, 0.08, gold)

  // West Terrace Barbecue Grill (GRILL_IGNITE) tucked at (-14.4, 0, 13.8), clear of N_PAVILION (-14.2, 0, 11.5).
  for (const h of [0.31, 0.94]) b(-14.4, h, 13.8, 1.48, 0.22, 1.0, iron)
  for (const s of sides) b(-14.4 + s * 0.52, 0.62, 13.8, 0.14, 0.7, 0.68, iron)
  for (let j = 0; j < 8; j++)
    light(-15.0 + j * 0.17, 1.08, 13.8, 0.11, 0.1, 0.82, j % 2 ? 0xff5625 : amber)

  // Grand Driveway & Wrought-Iron Perimeter Fence with OPEN Central Gate AND OPEN West Garden Detour Archway!
  b(0, -0.09, 26, 64, 0.16, 12, 0x394253)
  for (const s of sides) {
    b(0, -0.015, 26 + s * 4.86, 64, 0.045, 2.25, 0xada89b)
    b(0, 0.011, 26 + s * 3.41, 64, 0.011, 0.11, cream)
    for (let i = 0; i < 9; i++) b(s * (4 + i * 3.18), 0.003, 26, 2, 0.018, 0.16, gold)
  }
  const postsX = [-30, -19, -14, -4, 4, 14, 22, 30]
  for (const x of postsX) {
    b(x, 1.71, 20.6, 1.18, 3.42, 1.16, stone)
    for (const y of [0.26, 3.32]) b(x, y, 20.6, 1.5, 0.44, 1.5, cream)
    light(x, 3.98, 20.6, 0.64, 0.9, 0.64, amber)
    b(x, 4.5, 20.6, 0.86, 0.16, 0.86, iron)
  }
  // Ornate iron arch beam over the open West Garden Detour Gate (x in [-19, -14], height 3.2m — completely walkable!).
  b(-16.5, 3.26, 20.6, 4.6, 0.22, 0.28, iron)
  b(-16.5, 3.44, 20.6, 4.8, 0.09, 0.32, gold)
  // Wrought-iron fence panels strictly between non-gate posts: [-29.4..-19.6], [-13.4..-4.6], [4.6..29.4].
  const fenceSpans: [number, number][] = [
    [-29.4, -19.6],
    [-13.4, -4.6],
    [4.6, 29.4],
  ]
  for (const [x0, x1] of fenceSpans) {
    const len = x1 - x0
    const count = Math.floor(len / 0.38)
    for (let j = 0; j <= count; j++) {
      const x = x0 + (j * len) / count,
        h = 2.36 + 0.28 * Math.cos(j * 0.23)
      b(x, h / 2, 20.6, 0.078, h, 0.08, iron)
      b(x, h, 20.6, 0.14, 0.22, 0.14, gold, 0, 0, 0.75)
    }
    for (const y of [0.38, 1.86]) b((x0 + x1) / 2, y, 20.6, len, 0.12, 0.12, iron)
  }
  for (let i = 0; i < 10; i++) b(0, 0.006, 22.76 + i * 0.72, 4.33, 0.02, 0.43, ivory)
  b(5, 1.56, 22.5, 0.19, 3.15, 0.19, iron)
  b(5, 2.86, 22.5, 0.72, 1.46, 0.53, iron)
  b(-6.5, 0.34, 23.17, 0.54, 0.72, 0.54, 0x202033)
  b(-6.5, 0.62, 23.17, 0.56, 0.18, 0.56, gold)
}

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
  const cylinder = new T.CylinderGeometry(1.31, 1.31, 0.42, 32)
  const proxy = new T.MeshBasicMaterial({ visible: false })
  const pickables = level.devices.map(({ id, pos, floor = 0 }) => {
    const halo = group(scene, pos[0], pos[1] + 0.11, pos[2])
    halo.scale.setScalar(floor === 0 ? 1.18 : 0.95)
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
  } else if (!candles) {
    // Rich champagne tower & chilled bucket for CART_W so the cart reads unmistakably as a champagne cart.
    b(0.36, 1.16, 0.04, 0.34, 0.38, 0.34, silver)
    b(0.36, 1.38, 0.04, 0.14, 0.3, 0.14, teal, 0, 0, -0.22)
    b(0.36, 1.54, 0.04, 0.08, 0.12, 0.08, gold, 0, 0, -0.22)
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.46 + i * 0.23
    b(x, 1.14, 0, 0.13, 0.34, 0.14, janitor ? [0xffc22e, 0x32b7da][i % 2] : candles ? wine : 0xe9c46a)
    b(x, 1.36, 0, 0.072, 0.14, 0.071, gold)
    b(x, 1.15, 0.01, 0.14, 0.09, 0.15, ivory)
    b(x, 1.12, -0.21, 0.05, 0.28, 0.05, ivory)
    b(x, 1.28, -0.21, 0.12, 0.16, 0.12, candles ? amber : 0xfff0b3)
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

function lampGlows(scene: T.Scene) {
  const lights: number[][] = []
  for (const s of sides) {
    for (const z of [4.8, 17.4])
      for (const x of [4.5, 11.8, 21.4, 29.6]) lights.push([s * x, 2.93, z, 4.5])
    for (const z of [-27, -18, -9, 0]) {
      if (s === -1 && z === -9) continue
      lights.push([s * 20, 2.93, z, 4.5])
    }
  }
  for (const x of [-30, -19, -14, -4, 4, 14, 22, 30]) lights.push([x, 3.98, 20.6, 5.4])
  const gardenCount = lights.length
  for (const s of sides)
    for (const y of [2, 6]) {
      for (let j = -14; j <= 14; j += 4) {
        if (s === 1) lights.push([j, y, -26.33, 6], [j, y, 2.34, 6])
      }
      for (let j = -24; j <= 0; j += 4) {
        if (s === -1 && y === 2 && (j === -12 || j === -8)) continue
        lights.push([16.33 * s, y, j, 6])
      }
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
    terraceGroup = group(scene),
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
    const mesh = solid.build()
    staticMeshes.push(mesh, lights.build(false, false))
    return mesh
  }
  for (const [name, wall] of Object.entries(exteriorWalls)) {
    scenery(wall, (b, l) => {
      facade(name === 'east' || name === 'west' ? 28 : 32, name === 'south', b, l, name === 'west')
      restroomAnnexWall(name, b, l)
    })
  }
  // Share the mutually exclusive exterior and interior glass batches.
  function frenchPanes(b: Box) {
    for (const s of sides)
      b(s * 1.85, 5.7, exteriorWalls.south.position.z - 0.65, 0.045, 2.9, 1.08, 0x8abace)
  }
  const dome = makeBatch(roofGroup, glass)
  scenery(roofGroup, (b, l) => roof(b, l, dome.box))
  frenchPanes(dome.box)
  staticMeshes.push(dome.build(false, false))

  // Wall-mounted electrical switchboards facing inward (+X for MAIN_BREAKER, -X for GARDEN_POWER).
  function cabinet(b: Box, x: number, z: number, facing: 1 | -1) {
    b(x, 0.9, z, 0.68, 1.8, 1.12, slate)
    b(x + facing * 0.36, 1.0, z, 0.1, 1.24, 0.86, silver)
    for (let i = 0; i < 4; i++) b(x + facing * 0.43, 0.7 + i * 0.17, z, 0.06, 0.08, 0.56, iron)
  }

  let hallConduitCount = 0
  const floor1Solid = scenery(floor1Group, (b, l) => {
    hall(level, b, l)
    restroomInterior(b, l)
    stageDesk(b, l)
    cabinet(b, -15.1, -17.0, 1)
    // Emit floor wiring last so normal view hides conduits cleanly while Reaper Vision reveals them (0 extra draw calls).
    hallConduits((...args) => {
      b(...args)
      hallConduitCount++
    })
  })
  scenery(floor2Group, gallery)
  const terraceSolid = makeBatch(terraceGroup)
  terrace(terraceSolid.box)
  staticMeshes.push(terraceSolid.build(false, true))
  const canopy = makeBatch(gardenGroup)
  let gardenConduitCount = 0
  const gardenSolid = scenery(gardenGroup, (b, l) => {
    garden(level, b, l, canopy.box)
    portico(b)
    launchPad(b, l)
    cabinet(b, 11.82, 11.0, -1)
    // Emit courtyard water/power conduits last so normal view hides them while Reaper Vision reveals them.
    gardenConduits((...args) => {
      b(...args)
      gardenConduitCount++
    })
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
  staticMeshes.push(rail.build(false, true), broken.build(false, true))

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

  // Pivot loose center terrace balustrade at floor level (y=4.2) so it rocks & tips outward cleanly when loosened.
  const terraceRailIntact = prop(terraceGroup, 0, 4.2, 6.45, (b) => {
    stoneRail(b, 0, 0, 4, false, 0)
    // Subtle loose brass anchor bolts at both joints inviting inspection.
    for (const s of sides) {
      b(s * 1.94, 0.16, 0.12, 0.14, 0.07, 0.09, iron)
      b(s * 1.94, 0.88, 0.12, 0.14, 0.07, 0.09, iron)
    }
  })
  const terraceRailBroken = prop(terraceGroup, 0, 0, 6.45, (b) => {
    for (const s of sides) {
      b(s * 1.73, 4.28, 0, 0.54, 0.16, 0.22, stone)
      b(s * 1.83, 4.56, 0, 0.18, 0.5, 0.18, ivory, 0, 0, s * 0.23)
      b(s * 1.61, 4.41, -0.07, 0.24, 0.19, 0.2, cream, 0, 0, -s * 0.41)
      b(s * 1.74, 4.95, 0, 0.67, 0.08, 0.24, gold, 0, 0, s * 0.67)
      b(s * 1.2, 4.29, -0.34, 0.25, 0.18, 0.21, cream, 0.58)
    }
  })
  // Tabletop lime-green cleaning agent bottle beside the champagne flutes on the north prep counter.
  const emeticBottle = prop(floor1Group, -10.12, 0.96, -24.42, (b) => {
    b(0, 0.2, 0, 0.22, 0.4, 0.22, 0x62eb2f)
    b(0, 0.21, 0.115, 0.18, 0.16, 0.02, ivory)
    b(0, 0.44, 0, 0.1, 0.12, 0.1, 0x268c3e)
    b(0, 0.52, 0, 0.07, 0.06, 0.07, gold)
  })
  const emeticDrip = bulb(floor1Group, -9.65, 1.32, -24.42, 0.065, 0.14, 0.065, 0xadff22)
  const prepSinkStream = prop(
    floor1Group,
    -11.8,
    0.96,
    -24.45,
    (b) => {
      b(0, 0.22, -0.23, 0.07, 0.42, 0.07, 0x7ef2ff)
      b(0, 0.04, 0.35, 0.86, 0.05, 0.28, 0x63e4ff)
      b(0, -0.42, 0.52, 0.56, 0.92, 0.07, 0x74ecff)
    },
    lit,
  )
  const restroomStream = prop(
    floor1Group,
    -18.8,
    0.96,
    -11.35,
    (b) => {
      b(0, 0.12, -0.14, 0.06, 0.24, 0.06, 0x80f3ff)
      b(0, 0.04, 0.34, 0.72, 0.05, 0.26, 0x5fe2ff)
      b(0, -0.44, 0.48, 0.52, 0.9, 0.06, 0x72ebff)
    },
    lit,
  )
  const stageStrobe = bulb(floor1Group, 5.8, 0.74, -19.77, 1.46, 0.11, 0.04, 0x3fffff)
  const fireworksBeacon = bulb(gardenGroup, 23.5, 1.36, 14.5, 0.18, 0.15, 0.18, 0x39f1a4)

  // Crystal chandelier hanging from central 2F ceiling pulley (0, 7.65, -11).
  const chandelier = group(floor1Group, 0, 7.0, -11)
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
  const cable = bulb(floor1Group, 0, 7.62, -11, 0.08, 0.9, 0.08, silver)
  // Ceiling-mounted safety lock pin at (-2.6, 7.62, -19.2).
  const pin = prop(floor2Group, -2.6, 7.62, -19.2, (b) => {
    b(0, 0, 0, 0.96, 0.18, 0.2, silver)
    b(-0.46, 0, 0, 0.28, 0.46, 0.34, 0xff3c35)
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
  // Grounded 2F cleaning cart + offset 1F Champagne & Candle Wine carts.
  const clean = prop(floor2Group, 12.4, 4.2, -11, (b) => cart(b, true, false))
  const west = prop(floor1Group, -6.8, 0, -7.8, (b) => cart(b, false, false))
  const east = prop(floor1Group, 9.2, 0, -10.2, (b) => cart(b, false, true))

  function puddle(parent: T.Group, zone: string, color: number, device?: string) {
    const a = level.zones.find((v) => v.id === zone)!
    const mat = new T.MeshStandardMaterial({
      color,
      transparent: true,
      opacity: 0.76,
      roughness: 0.08,
      metalness: 0.17,
      depthWrite: false,
    })
    const mesh = new T.Mesh(new T.CircleGeometry(1, 24), mat)
    mesh.rotation.x = -Math.PI / 2
    const center = device ? level.devices.find((d) => d.id === device)!.pos : null
    mesh.position.set(center?.[0] ?? a.x, 0.031, center?.[2] ?? a.z)
    parent.add(mesh)
    return {
      mat,
      base: color,
      set(f: number, electrified = false) {
        mesh.visible = f > 0
        mesh.scale.set(f * a.w * 0.56, f * a.d * 0.56, 1)
        mat.color.setHex(electrified ? 0x8ef7ff : color)
        mat.opacity = electrified ? 0.88 : 0.76
      },
    }
  }
  const spills = [
    puddle(floor1Group, 'Z_CART_W_SPILL', 0xefbc57),
    puddle(floor1Group, 'Z_CART_E_SPILL', 0x4ebefe),
    puddle(gardenGroup, 'Z_FOUNTAIN', 0x158bea),
  ]
  const prepSinkPuddle = puddle(floor1Group, 'Z_WINE_SLIP', 0x4bc8ff)
  const oil = puddle(gardenGroup, 'Z_GATE_ROAD', 0x1a0d35, 'GATE_OIL')
  const restroomPuddle = puddle(floor1Group, 'Z_RESTROOM', 0x42ccff)

  // Ice-carving circular blade & translucent amber safety hood integrated into the backstage bench.
  const blade = prop(floor1Group, -14.2, 0.96, -21, (b) => {
    for (let j = 0; j < 15; j++)
      b(0, 0, 0, 0.2, 0.98, 0.052, j % 2 ? silver : ivory, 0, 0, (j * Math.PI) / 15)
    b(0, 0, 0, 0.22, 0.22, 0.18, iron)
  })
  const hood = prop(floor1Group, -14.2, 1.06, -21, (b) => {
    b(0, 0.2, 0, 1.24, 0.48, 0.34, 0xff9633)
    for (const s of sides) b(0.44 * s, 0.16, 0, 0.12, 0.46, 0.38, iron, 0, 0, -0.3)
  })
  // Translucent illuminated ice swan centerpiece & ice block on the stainless carving bench.
  const swan = makeBatch(floor1Group, glass)
  swan.box(-14.62, 1.18, -22.25, 0.92, 0.44, 0.85, 0x52eaff)
  for (let j = 0; j < 5; j++) {
    swan.box(-14.66, 1.46 + j * 0.16, -22.45 + 0.1 * Math.sin(j), 0.24, 0.24, 0.26, 0x73ebff)
    swan.box(-14.58, 1.5 + j * 0.08, -22.12 + j * 0.1, 0.46, 0.24 + j * 0.12, 0.16, 0xcaffff)
  }
  swan.box(-14.66, 2.26, -22.36, 0.32, 0.22, 0.42, 0xa9faff)
  swan.box(-14.66, 1.22, -23.08, 0.84, 0.56, 0.52, 0x8ef2ff)
  frenchPanes(swan.box)
  const interiorGlass = swan.build(false)
  staticMeshes.push(interiorGlass)

  // Status LEDs & animated arcs for MAIN_BREAKER, GARDEN_POWER, plus live floor junction arcs!
  const makeArc = (parent: T.Group, x: number, y: number, z: number, rotY = 0, radius = 0.85) => {
    const obj = prop(
      parent,
      x,
      y,
      z,
      (b) => {
        for (let i = 0; i < 7; i++)
          b(
            (i - 3) * (radius / 3.2),
            0.22 * (i % 2),
            0,
            0.056,
            0.52,
            0.056,
            0x9ffaff,
            0,
            0,
            i % 2 ? 0.78 : -0.78,
          )
      },
      lit,
    )
    obj.rotation.y = rotY
    return obj
  }
  const boxes = [
    {
      id: 'MAIN_BREAKER',
      warning: bulb(floor1Group, -14.65, 1.5, -17.0, 0.08, 0.14, 0.48, 0x39f1a4),
      arc: makeArc(floor1Group, -14.52, 0.98, -17.0, Math.PI / 2),
    },
    {
      id: 'GARDEN_POWER',
      warning: bulb(gardenGroup, 11.38, 1.5, 11.0, 0.08, 0.14, 0.48, 0x39f1a4),
      arc: makeArc(gardenGroup, 11.24, 0.98, 11.0, Math.PI / 2),
    },
  ]
  const junctionArcs = [
    makeArc(floor1Group, -7.6, 0.48, -7.8, 0, 0.65),
    makeArc(floor1Group, 8.2, 0.48, -10.2, 0, 0.65),
  ]
  const fountainZap = prop(
    gardenGroup,
    0,
    0.26,
    11,
    (b) => {
      for (let i = 0; i < 12; i++) {
        const a = (i * tau) / 12
        b(3.15 * Math.sin(a), 0.12 * (i % 2), 3.15 * Math.cos(a), 0.08, 0.62, 0.08, 0x9ffaff, a, 0.55)
      }
    },
    lit,
  )

  const spray = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ color: 0x9df8ff }), 96)
  const mist = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ color: 0xb8ecff }), 48)
  spray.frustumCulled = mist.frustumCulled = false
  gardenGroup.add(spray)
  floor1Group.add(mist)
  const matrix = new T.Matrix4()
  function droplets(time: number, surge: boolean) {
    const spread = surge ? 2.85 : 1.72
    const height = surge ? 2.95 : 2.43
    for (let i = 0; i < 96; i++) {
      const angle = ((i % 12) * tau) / 12,
        f = (Math.floor(i / 12) / 8 + time * (surge ? 1.55 : 1.14)) % 1
      matrix
        .makeScale(surge ? 0.085 : 0.064, surge ? 0.16 : 0.12, surge ? 0.085 : 0.064)
        .setPosition(
          spread * f * Math.sin(angle),
          height + f * (2.46 - 4.7 * f),
          11 + spread * f * Math.cos(angle),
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
          .setPosition(
            9.2 + 1.66 * f * Math.sin(i),
            3.7 * (1 - f * f),
            -10.2 + 1.66 * f * Math.cos(i),
          ),
      )
    }
    mist.instanceMatrix.needsUpdate = true
  }

  const flames = prop(
    floor1Group,
    9.2,
    0.14,
    -10.2,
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
  const beacon = bulb(gardenGroup, 18.5, 4.62, 11, 0.42, 0.33, 0.67, 0xe52721)
  const wave = prop(gardenGroup, 18.5, 0.16, 11, (b) => ring(b, 0, 0, 0, 1, 0.033, 0.08, 0xff625a), lit)
  const barrier = prop(gardenGroup, 3.6, 1.14, 20.6, (b) => {
    for (let j = 0; j < 15; j++) b(-j * 0.48, 0, 0, 0.48, 0.21, 0.17, j % 2 ? ivory : wine)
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

  function sync(
    sim: ManorSimulation,
    time: number,
    shot: GameCameraRequest | null,
    elapsed: number,
    simple: boolean,
    vision = true,
  ) {
    glow.mesh.count = roofGroup.visible ? glow.mesh.instanceMatrix.count : glow.gardenCount
    interiorGlass.count =
      interiorGlass.instanceMatrix.count - (exteriorWalls.south.visible ? 0 : sides.length)
    // Conduits appear ONLY in Reaper Vision and stay cleanly hidden in normal view.
    floor1Solid.count = floor1Solid.instanceMatrix.count - (vision ? 0 : hallConduitCount)
    gardenSolid.count = gardenSolid.instanceMatrix.count - (vision ? 0 : gardenConduitCount)
    pergola.visible = shot?.deathType !== 'explode'
    const dev = (id: string) => sim.devices.get(id)!
    const live = (id: string) => dev(id).activeUntil >= Math.max(0, sim.last)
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
    const railAge = age('TERRACE_RAIL')
    const railTipping = sim.terraceRailBroken && railAge >= 0 && railAge < 0.24
    terraceRailIntact.visible = !sim.terraceRailBroken || railTipping
    terraceRailIntact.rotation.x = railTipping
      ? 0.45 * smooth(railAge, 0, 0.24) + (simple ? 0 : 0.04 * Math.sin(railAge * 85))
      : 0
    terraceRailBroken.visible = sim.terraceRailBroken && !railTipping
    // Tabletop cleaning bottle tips sideways onto the champagne flutes when EMETIC_VALVE triggers.
    const bottleTip = dev('EMETIC_VALVE').used ? smooth(age('EMETIC_VALVE'), 0, 0.35) : 0
    emeticBottle.position.set(-10.12 + 0.16 * bottleTip, 0.96 + 0.24 * bottleTip, -24.42)
    emeticBottle.rotation.z = -1.2 * bottleTip
    emeticDrip.visible = !!sim.champagneTainted && !sim.champagneTainted.served && bottleTip > 0.55
    emeticDrip.position.y = 1.32 - 0.17 * ((time * 3.2) % 1)
    const pulse = simple ? 1 : Math.sin(time * 9)
    stageStrobe.visible = live('STAGE_CONSOLE')
    stageStrobe.material.color.setHex(pulse > 0 ? 0x3fffff : amber)
    stageStrobe.scale.y = 0.12 + 0.06 * pulse
    fireworksBeacon.material.color.setHex(
      sim.activePhase?.id === 'FIREWORKS' ? (pulse > 0 ? gold : 0xff31bd) : 0x39f1a4,
    )
    const wet = sim.wetZones.has('Z_RESTROOM')
    const restroomLive = live('RESTROOM_TRAP')
    restroomPuddle.set(wet ? 0.88 : 0, false)
    restroomStream.visible = restroomLive
    restroomStream.scale.x = 1 + (simple ? 0 : 0.12 * Math.sin(time * 18))
    const drop = smooth(age('CHANDELIER_DROP'), 0.16, 0.66)
    chandelier.position.y = 7.0 - 6.28 * drop
    chandelier.rotation.z = drop * 0.14
    cable.visible = drop === 0
    pin.position.x = -2.6 - 0.88 * smooth(age('CHANDELIER_PIN'), 0, 0.27)
    pin.visible = age('CHANDELIER_PIN') < 0.27
    sconce.position.y = 4.2 - 3.77 * smooth(age('GLASS_SCONCE'), 0.18, 0.61)
    sconce.rotation.z = 1.41 * smooth(age('GLASS_SCONCE'), 0.54, 0.8)
    clean.position.x = 12.4 - 3.6 * smooth(age('CART_2F_CLEAN'), 0.14, 0.51)

    const mainLive = live('MAIN_BREAKER')
    const gardenLive = live('GARDEN_POWER')
    for (const { id, arc, warning } of boxes) {
      warning.material.color.setHex(sim.faults.has(id) ? 0xff3121 : 0x36ff99)
      arc.visible = live(id) && (simple || Math.sin(time * 14) > -0.54)
      arc.rotation.z = 0.22 * Math.sin(time * 12)
    }
    for (let i = 0; i < junctionArcs.length; i++) {
      junctionArcs[i].visible = mainLive && (simple || Math.sin(time * 16 + i * 2) > -0.45)
      junctionArcs[i].rotation.y = time * 4 + i
    }
    const fountainOverflow = sim.wetZones.has('Z_FOUNTAIN')
    fountainZap.visible = fountainOverflow && gardenLive && (simple || Math.sin(time * 18) > -0.4)
    fountainZap.rotation.y = time * 3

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
      const elec = zone === 'Z_FOUNTAIN' ? gardenLive : mainLive
      spills[i].set(event ? smooth(sim.last - sim.events[event - 1].tick, 0, 26) : 0, elec)
    }
    droplets(time, fountainOverflow)
    blade.rotation.z = time * 16
    hood.position.y = 1.06 + 1.56 * smooth(age('SAW_GUARD'), 0, 0.37)
    hood.visible = age('SAW_GUARD') < 0.37
    const prepSinkLive = live('WINE_SPILL')
    prepSinkStream.visible = prepSinkLive
    prepSinkStream.scale.x = 1 + (simple ? 0 : 0.12 * Math.sin(time * 17))
    prepSinkPuddle.set(prepSinkLive ? smooth(age('WINE_SPILL'), 0, 0.33) : 0)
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
    oil.set(dev('GATE_OIL').used ? 0.77 : 0)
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
    terraceGroup,
    gardenGroup,
    balconyRailIntact,
    balconyRailBroken,
    terraceRailIntact,
    terraceRailBroken,
    chandelier,
    halos,
    sync,
    conduitsVisible: () =>
      floor1Solid.count === floor1Solid.instanceMatrix.count &&
      gardenSolid.count === gardenSolid.instanceMatrix.count,
  }
}
