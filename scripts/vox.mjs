// Original 5 cm grid. Author in right/up/front coordinates, store VOX as X/-Z/Y.
import { writeFileSync } from 'node:fs'
function word(n) {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function chunk(id, data, children = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from(id), word(data.length), word(children.length), data, children])
}
function encode(parts, colors) {
  const rgba = Buffer.alloc(1024)
  for (const [i, code] of Object.entries(colors)) {
    rgba.writeUInt32BE(parseInt(code + 'ff', 16), (Number(i) - 1) * 4)
  }
  const children = [chunk('PACK', word(parts.length))]
  for (const p of parts) {
    const data = Buffer.from([...p.values()].flat())
    children.push(
      chunk('SIZE', Buffer.concat([word(32), word(32), word(40)])),
      chunk('XYZI', Buffer.concat([word(p.size), data])),
    )
  }
  children.push(chunk('RGBA', rgba))
  return Buffer.concat([
    Buffer.from('VOX '),
    word(150),
    chunk('MAIN', Buffer.alloc(0), Buffer.concat(children)),
  ])
}
const palette = {
  1: '191e2b',
  2: '32405a',
  3: '6f809c',
  4: 'ffbd88',
  5: 'cd805a',
  6: '402a29',
  7: 'f8f4dc',
  8: 'ffd453',
  9: 'b9672c',
  10: 'ed3842',
  11: '9d2133',
  12: 'ff6748',
  13: '1d293c',
  14: 'ffd453',
  240: 'ffd453',
  245: 'ffd453',
  246: 'adbfd3',
  248: '9bdaf6',
  251: 'ae3b3c',
  254: 'fff2d9',
}
function character(worker) {
  const parts = []
  let voxels
  function part() {
    voxels = new Map()
    parts.push(voxels)
  }
  function box(x, y, z, w, h, d, c) {
    for (let i = x; i < x + w; i++)
      for (let j = y; j < y + h; j++)
        for (let k = z; k < z + d; k++) {
          voxels.set([i, j, k].join(), [16 + i, 15 - k, j, c])
        }
  }
  // Pelvis, belt, buckle and tool pouch
  part()
  box(-5, 10, -3, 10, 3, 6, 2)
  box(-5, 12, -3, 10, 1, 6, 1)
  box(-1, 12, 3, 2, 1, 1, 245)
  box(-6, 10, -2, 2, 3, 3, 9)
  box(-6, 12, -2, 2, 1, 3, 6)
  box(-1, 10, -1, 2, 3, 2, 254)
  part()
  box(-5, 13, -3, 10, 7, 6, 10)
  box(-4, 20, -2, 8, 1, 4, 11)
  box(-2, 20, -2, 4, 2, 4, 5)
  box(-1, 13, 3, 2, 7, 1, 1)
  box(-2, 19, 3, 4, 1, 1, 7)
  for (const x of [-4, 3]) {
    box(x, 13, 3, 1, 7, 1, worker ? 8 : 2)
    box(x, 13, -4, 1, 7, 1, worker ? 8 : 2)
  }
  box(-5, 14, -4, 10, 1, 8, worker ? 7 : 11)
  box(-1, 14, 3, 2, 1, 1, 1)
  box(1, 16, 3, 2, 2, 1, 11)
  box(1, 17, 3, 2, 1, 1, 7)
  if (!worker) {
    box(-4, 12, -6, 8, 7, 3, 13)
    box(-3, 13, -7, 6, 3, 1, 2)
    box(-2, 18, -6, 4, 1, 1, 8)
  }
  box(-2, 13, -1, 4, 7, 2, 251)
  box(-1, 13, -1, 2, 8, 1, 254)
  part()
  box(-5, 22, -4, 10, 8, 9, 4)
  box(-4, 21, -3, 8, 1, 7, 5)
  box(-5, 23, -5, 10, 7, 4, 6)
  box(-5, 27, -1, 10, 3, 6, 6)
  for (const side of [-1, 1]) {
    const x = side > 0 ? 4 : -5
    box(x, 24, -1, 1, 4, 3, 6)
    box(side > 0 ? 5 : -6, 24, 0, 1, 2, 2, 5)
    box(side > 0 ? 2 : -3, 24, 4, 1, 2, 1, 1)
    box(side > 0 ? 1 : -4, 26, 4, 3, 1, 1, 6)
  }
  box(-1, 23, 5, 2, 1, 1, 5)
  if (worker) {
    box(-4, 21, 2, 8, 2, 3, 6)
    box(-2, 22, 4, 4, 1, 1, 5)
    box(-6, 28, -5, 12, 3, 11, 10)
    box(-5, 31, -4, 10, 1, 9, 12)
    box(-1, 31, -4, 2, 2, 9, 10)
    box(-7, 28, -5, 14, 1, 13, 11)
    box(-6, 29, 5, 12, 1, 2, 10)
    box(-2, 29, 6, 4, 2, 1, 1)
    box(-1, 29, 6, 2, 2, 1, 240)
    for (const x of [-6, 5]) box(x, 29, -3, 1, 1, 6, 8)
  } else {
    box(-6, 28, -5, 12, 3, 11, 13)
    box(-5, 31, -4, 10, 1, 9, 2)
    box(-6, 28, 5, 12, 1, 3, 10)
    box(-2, 29, 5, 4, 1, 1, 7)
  }
  for (const x of [-8, 5]) {
    part()
    box(x, 16, -2, 3, 4, 4, 10)
    box(x, 15, -2, 3, 1, 4, 11)
    box(x, 16, -2, 3, 1, 4, worker ? 8 : 7)
    part()
    box(x, 12, -2, 3, 3, 4, worker ? 2 : 4)
    box(x, 12, -2, 3, 1, 4, worker ? 1 : 5)
    box(x, 10, -1, 3, 2, 3, worker ? 9 : 4)
    box(x, 11, 2, 2, 1, 1, worker ? 9 : 5)
  }
  for (const x of [-5, 1]) {
    part()
    box(x, 2, -2, 4, 8, 4, 2)
    box(x, 4, -2, 4, 2, 5, 13)
    box(x, 0, -2, 4, 3, 6, worker ? 6 : 1)
    box(x, 0, -2, 4, 1, 6, worker ? 1 : 7)
    box(x, 2, 2, 4, 1, 1, worker ? 9 : 10)
  }
  return encode(parts, worker ? palette : { ...palette, 10: '14b5c8', 11: '157789', 12: '5adce0' })
}
for (const name of ['foreman', 'passer'])
  writeFileSync('src/' + name + '.vox', character(name === 'foreman'))
const sample = new Map([14, 240, 245, 248, 251, 254].map((c, i) => [i, [i, 0, 0, c]]))
writeFileSync('src/materials.vox', encode([sample], palette))
