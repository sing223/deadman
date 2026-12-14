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

// Additional 9-part NPC archetypes sharing exact rig.ts joint pivots:
// office (上班族), delivery (外卖员), police (警察), woman (女人)
function voxelParts() {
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

  return { parts, part, box }
}

function npcArchetype(kind) {
  const { parts, part, box } = voxelParts()
  const pal = {
    ...palette,
    15: '2c3545', // charcoal suit
    16: 'e8edf5', // crisp white shirt
    17: 'c62d3a', // red tie / coral accent
    18: 'f4b81a', // delivery yellow
    19: '27508a', // police uniform blue
    20: '182844', // police dark navy
    21: 'e05f78', // woman rose cardigan
    22: 'f5d5dc', // light pink blouse
    23: '3b2928', // chestnut hair
    24: '2b3a4f', // skirt navy
    25: 'e07b28', // delivery box accent orange
  }

  // 0: pelvis
  part()
  if (kind === 'woman') {
    box(-5, 10, -3, 10, 3, 6, 24)
    box(-5, 12, -3, 10, 1, 6, 17) // waist belt
    box(5, 10, -1, 2, 3, 3, 9) // small purse
  } else if (kind === 'police') {
    box(-5, 10, -3, 10, 3, 6, 20)
    box(-5, 12, -3, 10, 1, 6, 1) // duty belt
    box(-1, 12, 3, 2, 1, 1, 245) // metallic buckle
    box(-6, 10, -2, 2, 3, 3, 1) // radio pouch
    box(4, 10, -1, 2, 2, 2, 246) // cuffs/metal clip
  } else if (kind === 'office') {
    box(-5, 10, -3, 10, 3, 6, 15)
    box(-5, 12, -3, 10, 1, 6, 6)
    box(-1, 12, 3, 2, 1, 1, 245)
  } else {
    // delivery
    box(-5, 10, -3, 10, 3, 6, 13)
    box(-5, 12, -3, 10, 1, 6, 1)
  }
  box(-1, 10, -1, 2, 3, 2, 254) // spine core

  // 1: torso
  part()
  if (kind === 'office') {
    box(-5, 13, -3, 10, 7, 6, 15) // charcoal blazer
    box(-2, 14, 3, 4, 6, 1, 16) // white shirt V
    box(-1, 13, 3, 2, 6, 1, 17) // red necktie
    box(-4, 20, -2, 8, 1, 4, 16) // shirt collar
    box(-2, 20, -2, 4, 2, 4, 5) // neck
    // Messenger briefcase strap & bag
    box(-6, 11, -3, 2, 5, 5, 6)
    box(-5, 14, -4, 1, 6, 1, 6)
  } else if (kind === 'delivery') {
    box(-5, 13, -3, 10, 7, 6, 18) // bright yellow jacket
    box(-1, 13, 3, 2, 7, 1, 13) // center zip
    box(-5, 14, -3, 10, 1, 7, 13) // dark stripe
    box(-4, 20, -2, 8, 1, 4, 13)
    box(-2, 20, -2, 4, 2, 4, 5)
    // Iconic insulated delivery food box on back!
    box(-5, 13, -10, 10, 9, 7, 18)
    box(-5, 21, -10, 10, 1, 7, 25)
    box(-4, 15, -11, 8, 4, 1, 16) // logo plate
    box(-3, 16, -11, 6, 2, 1, 25)
  } else if (kind === 'police') {
    box(-5, 13, -3, 10, 7, 6, 19) // police blue shirt
    box(-1, 13, 3, 2, 7, 1, 20) // navy tie
    box(-4, 20, -2, 8, 1, 4, 20) // collar
    box(-2, 20, -2, 4, 2, 4, 5)
    box(2, 17, 3, 2, 2, 1, 245) // metallic gold badge!
    box(-4, 17, 3, 2, 1, 1, 246) // name tag
    for (const x of [-5, 3]) box(x, 19, -2, 2, 1, 4, 20) // epaulets
  } else {
    // woman
    box(-5, 13, -3, 10, 7, 6, 21) // rose cardigan
    box(-2, 13, 3, 4, 7, 1, 22) // light blouse center
    box(-4, 20, -2, 8, 1, 4, 22)
    box(-2, 20, -2, 4, 2, 4, 4)
  }
  box(-2, 13, -1, 4, 7, 2, 251) // internal anatomy core
  box(-1, 13, -1, 2, 8, 1, 254)

  // 2: head
  part()
  box(-5, 22, -4, 10, 8, 9, 4) // face/head
  box(-4, 21, -3, 8, 1, 7, 5) // chin
  for (const side of [-1, 1]) {
    box(side > 0 ? 5 : -6, 24, 0, 1, 2, 2, 5) // ears
    box(side > 0 ? 2 : -3, 24, 4, 1, 2, 1, 1) // eyes
    box(side > 0 ? 1 : -4, 26, 4, 3, 1, 1, kind === 'woman' ? 23 : 6) // eyebrows
  }
  box(-1, 23, 5, 2, 1, 1, kind === 'woman' ? 17 : 5) // nose/lip tint
  if (kind === 'office') {
    // Neat parted hair + glasses
    box(-5, 27, -5, 10, 4, 10, 1)
    box(-5, 23, -5, 10, 5, 4, 1)
    box(-5, 29, 2, 6, 2, 3, 1)
    for (const side of [-1, 1]) {
      box(side > 0 ? 1 : -4, 24, 5, 3, 2, 1, 248) // glass lenses
    }
    box(-1, 25, 5, 2, 1, 1, 1) // glasses bridge
  } else if (kind === 'delivery') {
    // Rounded yellow scooter helmet + translucent visor
    box(-6, 26, -5, 12, 6, 11, 18)
    box(-5, 31, -4, 10, 2, 9, 25)
    box(-5, 24, -5, 10, 4, 3, 18)
    box(-5, 25, 5, 10, 3, 1, 248) // glass visor!
    box(-6, 28, 4, 12, 1, 2, 13)
  } else if (kind === 'police') {
    // Short hair + peaked police cap with gold emblem
    box(-5, 23, -5, 10, 5, 4, 6)
    box(-6, 28, -5, 12, 4, 11, 20)
    box(-6, 28, 5, 12, 1, 3, 1) // shiny black peak
    box(-6, 29, -5, 12, 1, 11, 19) // band
    box(-1, 30, 6, 2, 2, 1, 245) // metallic cap badge!
  } else {
    // woman: full chestnut hair + flowing back/side locks + ponytail
    box(-6, 26, -5, 12, 5, 10, 23)
    box(-6, 20, -6, 12, 8, 4, 23) // long back hair
    for (const side of [-1, 1]) box(side > 0 ? 5 : -6, 21, -2, 1, 7, 5, 23) // side locks
    box(-2, 21, -8, 4, 6, 2, 23) // ponytail
    box(-2, 26, -7, 4, 1, 2, 17) // red hairband
  }

  // 3..6: leftArm, leftHand, rightArm, rightHand
  const sleeveC = kind === 'office' ? 15 : kind === 'delivery' ? 18 : kind === 'police' ? 19 : 21
  const cuffC = kind === 'office' ? 16 : kind === 'delivery' ? 13 : kind === 'police' ? 20 : 22
  for (const x of [-8, 5]) {
    part()
    box(x, 15, -2, 3, 5, 4, sleeveC)
    box(x, 15, -2, 3, 1, 4, cuffC)
    part()
    box(x, 12, -2, 3, 3, 4, kind === 'office' ? 15 : 4)
    box(x, 10, -1, 3, 2, 3, 4)
    box(x, 11, 2, 2, 1, 1, 5)
  }

  // 7..8: leftLeg, rightLeg
  const legC = kind === 'office' ? 15 : kind === 'delivery' ? 13 : kind === 'police' ? 20 : 4
  const shoeC = kind === 'woman' ? 16 : 1
  for (const x of [-5, 1]) {
    part()
    if (kind === 'woman') {
      box(x, 6, -2, 4, 4, 4, 24) // skirt hem
      box(x, 2, -2, 4, 4, 4, 4)
    } else {
      box(x, 2, -2, 4, 8, 4, legC)
    }
    box(x, 0, -2, 4, 2, 6, shoeC)
    box(x, 0, -2, 4, 1, 6, kind === 'woman' ? 21 : 6)
  }

  return encode(parts, pal)
}

for (const kind of ['office', 'delivery', 'police', 'woman']) {
  writeFileSync('src/' + kind + '.vox', npcArchetype(kind))
}

function galaArchetype(kind) {
  const { parts, part, box } = voxelParts()
  const mayor = kind === 'mayor'
  const tycoon = kind === 'tycoon'
  const cleaner = kind === 'cleaner'
  const waiter = kind === 'waiter'
  const pal = {
    ...palette,
    15: '102648', // midnight blue
    16: 'fffaf0',
    17: 'ba1333',
    18: '23232c', // charcoal
    19: '485062',
    20: '711834',
    21: '91b5d1', // slate blue
    22: '314559',
    23: '10121a',
    24: '9597a1',
    25: '503332',
  }
  const suit = mayor ? 15 : tycoon ? 18 : cleaner ? 22 : 23
  const sleeve = waiter ? 16 : cleaner ? 21 : suit
  const hair = mayor ? 24 : tycoon ? 23 : cleaner ? 25 : 6

  part()
  box(-5, 10, -3, 10, 3, 6, suit)
  box(-5, 12, -3, 10, 1, 6, 23)
  box(-1, 12, 3, 2, 1, 1, cleaner ? 246 : 245)
  box(-1, 10, -1, 2, 3, 2, 254)

  part()
  box(-5, 13, -3, 10, 7, 6, cleaner ? 21 : suit)
  box(-4, 20, -2, 8, 1, 4, cleaner ? 22 : 16)
  box(-2, 20, -2, 4, 1, 4, 5)
  if (cleaner) {
    for (const x of [-4, 3]) box(x, 17, 3, 1, 3, 1, 22)
    box(-4, 13, 3, 8, 5, 1, 22)
    box(-3, 14, 4, 6, 2, 1, 2)
    box(1, 16, 4, 2, 1, 1, 16)
    for (const x of [-4, 3]) box(x, 17, 4, 1, 1, 1, 246)
  } else {
    for (let i = 0; i < 3; i++) {
      box(-3 + i, 19 - i, 3, 6 - 2 * i, 1, 1, 16)
      for (const x of [-4 + i, 3 - i]) box(x, 19 - i, 3, 1, 1, 1, tycoon ? 20 : 2)
    }
    for (const y of [13, 15]) box(0, y, 3, 1, 1, 1, 245)
    if (mayor) {
      for (let i = 0; i < 7; i++) box(-5 + i, 19 - i, 3, 3, 1, 2, 17)
      box(2, 18, 3, 2, 1, 1, 16)
      box(2, 14, 5, 1, 1, 1, 245)
    } else if (tycoon) {
      for (const x of [-4, -2, 1, 3]) {
        box(x, 13, -3, 1, 7, 1, 19)
        box(x, 13, 2, 1, 7, 1, 19)
      }
      box(-2, 13, 3, 4, 4, 1, 20)
      for (const [x, y] of [
        [0, 16],
        [1, 15],
        [2, 15],
        [3, 16],
      ])
        box(x, y, 3, 1, 1, 2, 245)
    } else {
      // Flat red neckband under the detachable bow.
      box(-2, 19, 3, 4, 1, 1, 17)
    }
  }
  box(-2, 13, -1, 4, 7, 2, 251)
  box(-1, 13, -1, 2, 8, 1, 254)

  // Hair ends at 31, eyes at 25. Leave the face and crown clear for mounts.
  part()
  box(-4, 21, -3, 8, 1, 7, 5)
  box(-5, 22, -4, 10, 8, 9, 4)
  box(-5, 23, -5, 10, 6, 4, hair)
  box(-5, 28, -5, 10, 3, 10, hair)
  for (const side of [-1, 1]) {
    box(side > 0 ? 5 : -6, 24, 0, 1, 2, 2, 5)
    box(side > 0 ? 4 : -5, 25, -1, 1, 3, 4, hair)
    box(side > 0 ? 2 : -3, 24, 4, 1, 2, 1, 1)
    box(side > 0 ? 1 : -4, 26, 4, 3, 1, 1, mayor ? 19 : hair)
  }
  box(-1, 23, 5, 2, 1, 1, 5)
  box(-1, 22, 4, 2, 1, 1, 6)
  if (mayor) box(-3, 29, -5, 6, 2, 10, 19)
  if (tycoon) for (const x of [-3, 0, 3]) box(x, 30, -5, 1, 1, 9, 19)
  if (waiter) {
    box(-5, 27, 3, 6, 2, 2, hair)
    box(1, 29, 1, 1, 2, 4, 25)
  }
  box(-3, 25, -3, 6, 4, 6, 254)
  box(-2, 26, -2, 4, 2, 4, 251)

  for (const x of [-8, 5]) {
    part()
    box(x, 15, -2, 3, 5, 4, sleeve)
    if (tycoon) box(x + 1, 15, 1, 1, 5, 1, 19)
    part()
    box(x, 12, -2, 3, 3, 4, sleeve)
    box(x, 12, -2, 3, 1, 4, cleaner ? 22 : tycoon && x < 0 ? 245 : 16)
    if (mayor || tycoon) box(x + 1, 12, 2, 1, 1, 1, 245)
    box(x, 10, -1, 3, 2, 3, 4)
    box(x, 11, 2, 2, 1, 1, 5)
  }
  for (const x of [-5, 1]) {
    part()
    box(x, 2, -2, 4, 8, 4, suit)
    if (tycoon) box(x + 1, 2, 1, 1, 8, 1, 19)
    box(x, 0, -2, 4, 2, 6, 23)
    box(x, 0, -2, 4, 1, 6, 1)
  }
  return encode(parts, pal)
}

for (const kind of ['mayor', 'tycoon', 'cleaner', 'waiter']) {
  writeFileSync('src/' + kind + '.vox', galaArchetype(kind))
}
