import * as T from 'three'
import { VOXLoader, type Chunk } from 'three/examples/jsm/loaders/VOXLoader.js'

export const unit = 0.05
export function semantic(i: number) {
  return i < 240
    ? 'cloth'
    : i < 245
      ? 'light'
      : i < 248
        ? 'metal'
        : i < 251
          ? 'glass'
          : i < 254
            ? 'wet'
            : 'bone'
}
const materials = {
  cloth: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  light: new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xffac25, emissiveIntensity: 1.1 }),
  metal: new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.25 }),
  glass: new T.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.52,
    roughness: 0.12,
  }),
  wet: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.23 }),
  bone: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }),
}
export const parseVox = (bytes: ArrayBuffer) => new VOXLoader().parse(bytes).chunks
export function decode(url: string) {
  return parseVox(Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)).buffer)
}
// Merge only adjacent, exposed faces of equal palette index in the same part.
export function surface(chunk: Chunk, pivot: number[], part: number) {
  const { data, palette, size } = chunk
  const dim = [size.x, size.z, size.y]
  const cells = new Uint8Array(dim[0] * dim[1] * dim[2])
  const address = (p: number[]) => p[0] + dim[0] * (p[1] + dim[1] * p[2])
  for (let i = 0; i < data.length; i += 4)
    cells[address([data[i], data[i + 2], size.y - 1 - data[i + 1]])] = data[i + 3]
  const xyz: number[] = [],
    normal: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const faces = new Map<keyof typeof materials, number[]>()
  const p = [0, 0, 0],
    origin = [16, 0, 16]
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3,
      w = dim[u],
      h = dim[v]
    const mask = new Uint8Array(w * h)
    for (const side of [-1, 1])
      for (let plane = 0; plane < dim[axis]; plane++) {
        for (let i = 0; i < w * h; i++) {
          p[u] = i % w
          p[v] = Math.floor(i / w)
          p[axis] = plane
          const color = cells[address(p)]
          p[axis] += side
          mask[i] = color && (p[axis] < 0 || p[axis] >= dim[axis] || !cells[address(p)]) ? color : 0
        }
        for (let i = 0; i < w * h; i++) {
          const c = mask[i]
          if (!c) continue
          let a = 1,
            b = 1
          while ((i % w) + a < w && mask[i + a] === c) a++
          rows: while (i + b * w < w * h) {
            for (let k = 0; k < a; k++) if (mask[i + b * w + k] !== c) break rows
            b++
          }
          for (let j = 0; j < b; j++) mask.fill(0, i + j * w, i + j * w + a)
          const start = indices.length,
            hex = palette[c]
          const rgb = new T.Color().setRGB(
            (hex & 255) / 255,
            ((hex >> 8) & 255) / 255,
            ((hex >> 16) & 255) / 255,
            T.SRGBColorSpace,
          )
          for (const [du, dv] of [
            [0, 0],
            [a, 0],
            [a, b],
            [0, b],
          ]) {
            p[axis] = plane + Number(side > 0)
            p[u] = (i % w) + du
            p[v] = Math.floor(i / w) + dv
            for (let j = 0; j < 3; j++) {
              xyz.push((p[j] - origin[j] - pivot[j]) * unit)
              normal.push(j === axis ? side : 0)
            }
            colors.push(rgb.r, rgb.g, rgb.b)
            indices.push(c)
          }
          const type = semantic(c)
          if (!faces.has(type)) faces.set(type, [])
          for (const n of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])
            faces.get(type)!.push(start + n)
        }
      }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('paletteIndex', new T.Uint8BufferAttribute(indices, 1))
  geo.userData.part = part
  const mats: T.Material[] = [],
    triangles: number[] = []
  for (const [type, f] of faces) {
    geo.addGroup(triangles.length, f.length, mats.length)
    mats.push(materials[type])
    triangles.push(...f)
  }
  geo.setIndex(triangles)
  return { geo, mats }
}
