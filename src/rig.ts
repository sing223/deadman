import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import { surface, unit } from './voxel.ts'
import type { Activity } from './simInterface.ts'
import type { Chunk } from 'three/examples/jsm/loaders/VOXLoader.js'

// Joint in model coordinates, then collider center relative to joint and full extent.
type Part = [string, number, number[], number[], number[]]
export const rig: Part[] = [
  ['pelvis', -1, [0, 11, 0], [0, 0.5, 0], [10, 3, 6]],
  ['torso', 0, [0, 13, 0], [0, 3.5, 0], [10, 7, 6]],
  ['head', 1, [0, 21, 0], [0, 5.5, 0], [10, 11, 10]],
  ['leftArm', 1, [-6.5, 19, 0], [0, -1.5, 0], [3, 5, 4]],
  ['leftHand', 3, [-6.5, 15, 0], [0, -2.5, 0], [3, 5, 4]],
  ['rightArm', 1, [6.5, 19, 0], [0, -1.5, 0], [3, 5, 4]],
  ['rightHand', 5, [6.5, 15, 0], [0, -2.5, 0], [3, 5, 4]],
  ['leftLeg', 0, [-3, 10, 0], [0, -5, 0], [4, 10, 4]],
  ['rightLeg', 0, [3, 10, 0], [0, -5, 0], [4, 10, 4]],
]
const point = (v: number[]) => new T.Vector3().fromArray(v).multiplyScalar(unit)
const sourceChunks = new WeakMap<T.BufferGeometry, Chunk>()
export function prototype(parts: Chunk[]) {
  if (parts.length !== rig.length) throw Error('体素部位数量不符')
  return rig.map(([, , pivot], i) => {
    const model = surface(parts[i], pivot, i)
    if (i === 1 || i === 2) sourceChunks.set(model.geo, parts[i])
    return model
  })
}
export type AccessoryMount = {
  id: string
  parentPart: number
  mesh: T.Object3D
  localPos: T.Vector3
  localQuat: T.Quaternion
  halfExtent: [number, number, number]
  detached: boolean
}
export function figure(model: ReturnType<typeof prototype>) {
  const group = new T.Group(),
    nodes: T.Mesh[] = []
  for (const [i, [name, parent, pivot]] of rig.entries()) {
    const { geo, mats } = model[i]
    const part = new T.Mesh(geo, mats)
    part.name = name
    part.position.copy(point(pivot))
    if (parent >= 0) part.position.sub(point(rig[parent][2]))
    part.castShadow = part.receiveShadow = true
    ;(nodes[parent] ?? group).add(part)
    nodes.push(part)
  }
  const accessories: AccessoryMount[] = []
  let prop: AccessoryMount | undefined
  function pose(
    px: number,
    y: number,
    pz: number,
    angle: number,
    phase: number,
    moving: boolean,
    activity: Activity = moving ? 'walk' : 'idle',
  ) {
    group.position.set(px, y, pz)
    group.rotation.set(0, angle, 0)
    const held = activity === 'toast' ? 'champagne' : activity === 'mop' ? 'mop' : undefined
    if (prop && prop.id !== held && !prop.detached) {
      prop.mesh.removeFromParent()
      accessories.splice(accessories.indexOf(prop), 1)
      prop = undefined
    }
    moving = activity === 'walk'
    const swing = moving ? Math.sin(phase) : 0
    nodes[0].position.set(0, 0.55 + 0.024 * Math.abs(swing), 0)
    nodes[0].rotation.set(0, 0.08 * swing, 0)
    nodes[1].rotation.set(moving ? 0.065 : 0, -0.17 * swing, 0, 'XYZ')
    nodes[2].rotation.set(-0.045, 0.09 * swing, 0)
    for (const i of [0, 1]) {
      const sign = i === 0 ? 1 : -1
      nodes[3 + i * 2].rotation.set(sign * swing * 0.43, 0, -sign * 0.09)
      nodes[4 + i * 2].rotation.set(-0.18 - Math.max(0, -sign * swing) * 0.34, 0, 0)
      nodes[7 + i].rotation.x = -sign * swing * 0.47
    }
    if (activity === 'walk' || activity === 'idle') return
    const beat = Math.sin(phase)
    const [hips, chest, head, left, foreL, right, foreR, legL, legR] = nodes
    if (activity === 'run' || activity === 'panic') {
      const panic = activity === 'panic'
      const stride = Math.sin(phase * (panic ? 2.15 : 1.6))
      hips.position.y += 0.068 * Math.abs(stride)
      hips.rotation.y = 0.16 * stride
      chest.rotation.set(panic ? 0.3 : 0.22, -0.36 * stride, 0.06 * beat)
      head.rotation.set(-0.19, panic ? 0.72 * Math.sin(phase * 3) : 0.18 * stride, 0)
      legL.rotation.x = -0.91 * stride
      legR.rotation.x = 0.91 * stride
      left.rotation.set(0.88 * stride, 0, -0.19)
      right.rotation.set(-0.88 * stride, 0, 0.19)
      foreL.rotation.x = -1.12 + 0.23 * stride
      foreR.rotation.x = -1.12 - 0.23 * stride
      if (panic) {
        left.rotation.set(-1.78 + 0.55 * stride, 0, -0.9)
        right.rotation.set(-1.49 + 0.75 * Math.cos(phase * 2.8), 0, 1.12)
        foreL.rotation.z = 0.42 * beat
        foreR.rotation.z = -0.57 * stride
      }
    } else if (activity === 'interact') {
      chest.rotation.set(0.23, 0.13 * beat, 0)
      head.rotation.x = 0.22
      left.rotation.x = -1.18 + 0.14 * beat
      right.rotation.x = -1.18 - 0.14 * beat
      foreL.rotation.x = -0.73 - 0.56 * beat
      foreR.rotation.x = -0.73 + 0.56 * beat
    } else if (activity === 'mop') {
      const sweep = Math.cos(phase)
      chest.rotation.set(0.32 + 0.08 * beat, 0.45 * sweep, 0, 'YXZ')
      head.rotation.set(0.17, -0.22 * sweep, 0)
      left.rotation.set(-0.99 - 0.58 * beat, 0.3, 0.19)
      right.rotation.set(-0.99 - 0.58 * beat, -0.3, -0.19)
      foreL.rotation.x = foreR.rotation.x = -0.7 + 0.54 * beat
      legL.rotation.x = -0.21
      legR.rotation.x = 0.21
      prop ??= mount(actor, 'mop', 4, [
        [0, 0, 0, 10.5, 0.8, 0.8, ink],
        [0, -9, 0, 0.65, 18, 0.65, silver],
        [0, -17.6, 0, 9, 0.8, 1.6, silk],
        [0, -18.4, 0, 10, 0.8, 1.6, 0xe7f5fa],
      ])
      if (!prop.detached) poseMop(actor, prop)
    } else if (activity === 'wave') {
      head.rotation.set(-0.08 + 0.1 * beat, 0.14, -0.08)
      right.rotation.set(-0.48, 0, 2.36)
      foreR.rotation.set(-0.38, 0, 0.79 + 0.64 * Math.sin(phase * 3))
    } else if (activity === 'toast') {
      if (!prop) {
        prop = mount(actor, 'champagne', 6, [
          [0, -4, -1.6, 0.34, 3, 0.34, silver],
          [0, -2.5, -1.6, 1.5, 0.23, 1.5, silver],
          [0, -6.2, -1.6, 1.5, 1.7, 1.5, 0xffcb58],
          [0, -7.2, -1.6, 1.6, 0.35, 1.6, 0xfff5df],
        ])
      }
      chest.rotation.set(-0.06, 0.16 * beat, 0.04 * beat)
      head.rotation.x = -0.11 + 0.06 * beat
      right.rotation.set(-1.21 - 0.15 * beat, 0, 0.32)
      foreR.rotation.set(-1.64, 0, -0.14)
    } else if (activity === 'smoke') {
      const puff = T.MathUtils.smoothstep(beat, -0.55, 0.8)
      head.rotation.set(-0.04 - 0.15 * puff, 0.18 * puff, 0.05)
      right.rotation.set(-0.24 - 1.96 * puff, -0.32 * puff, 0.19 - 0.4 * puff)
      foreR.rotation.set(-0.6 + 0.35 * puff, 0, -0.34 * puff)
    } else if (activity === 'sick') {
      chest.rotation.x = 0.42 + 0.045 * beat
      head.rotation.x = 0.24 + 0.04 * beat
      left.rotation.set(-0.78 - 0.03 * beat, 0, 0)
      right.rotation.copy(left.rotation)
      foreL.rotation.z = 0.98
      foreR.rotation.z = -0.98
    } else if (activity === 'soiled') {
      chest.rotation.set(0.13, -0.22 + 0.04 * beat, 0)
      head.rotation.set(0.36, 0.14, -0.08)
      left.rotation.set(-0.51, 0, -0.43)
      foreL.rotation.set(-0.34, 0, 1)
      right.rotation.set(-0.94 + 0.13 * beat, 0, 0)
      foreR.rotation.set(-0.8 + 0.32 * beat, 0, -1.03)
    } else if (activity === 'look_up') {
      chest.rotation.set(-0.08, 0, 0.03 * beat)
      head.rotation.set(-0.46 + 0.05 * beat, 0.12 * Math.cos(phase), 0)
    } else if (activity === 'lean') {
      hips.position.z = 0.1
      chest.rotation.set(0.34, 0.04 * beat, 0)
      head.rotation.set(-0.32 + 0.04 * beat, 0.22 + 0.06 * Math.cos(phase), 0)
      left.rotation.set(-1.12, 0, 0.14)
      right.rotation.set(-1.12, 0, -0.14)
      foreL.rotation.set(-0.44, 0, 0)
      foreR.rotation.set(-0.44, 0, 0)
    }
  }
  const actor = { group, nodes, pose, accessories }
  return actor
}
export type Figure = ReturnType<typeof figure>

// The arms mirror each other in chest space. Center the crossbar between the palms and
// tilt the 90 cm shaft until its pad touches the actor's floor, even on the upper level.
function poseMop(fig: Figure, mop: AccessoryMount) {
  const [hips, chest, , arm, hand] = fig.nodes
  const grip = mop.localPos
    .set(0, -0.2, 0.03)
    .applyQuaternion(hand.quaternion)
    .add(hand.position)
    .applyQuaternion(arm.quaternion)
    .add(arm.position)
  grip.x = 0
  const lean = chest.rotation.x
  const height = hips.position.y + chest.position.y + grip.y * Math.cos(lean) - grip.z * Math.sin(lean)
  const tilt = -Math.acos(T.MathUtils.clamp((height - 0.056) / 0.9, -1, 1)) - lean
  const handToChest = arm.quaternion.clone().multiply(hand.quaternion)
  mop.localQuat.setFromAxisAngle(new T.Vector3(1, 0, 0), tilt).premultiply(handToChest.invert())
  grip
    .sub(arm.position)
    .applyQuaternion(arm.quaternion.clone().invert())
    .sub(hand.position)
    .applyQuaternion(hand.quaternion.clone().invert())
    .add(new T.Vector3(0, -0.46, 0).applyQuaternion(mop.localQuat))
  mop.mesh.position.copy(grip)
  mop.mesh.quaternion.copy(mop.localQuat)
}

// Strip baked M2 gear only on the dressed figure. Cache the replacement like the base prototype.
const bareParts = new WeakMap<T.BufferGeometry, ReturnType<typeof surface>>()
function removeBakedGear(fig: Figure, kind: string) {
  const index = kind === 'police' ? 1 : 2
  const node = fig.nodes[index]
  const source = sourceChunks.get(node.geometry)
  if (!source) return
  let bare = bareParts.get(node.geometry)
  if (!bare) {
    const data = source.data
    const helmet = kind === 'foreman' || kind === 'electrician'
    if (helmet && !data.some((v, i) => i % 4 === 3 && v === 240)) return
    const filtered = data.filter((_, i) => {
      const offset = i - (i % 4)
      const y = data[offset + 2],
        z = 15 - data[offset + 1]
      if (helmet) return y < 28
      if (kind === 'office') return z !== 5 || y < 24 || y > 25
      return z !== 3 || data[offset + 3] !== 245
    })
    if (filtered.length === data.length) return
    bare = surface({ ...source, data: filtered }, rig[index][2], index)
    bareParts.set(node.geometry, bare)
  }
  node.geometry = bare.geo
  node.material = bare.mats
}

const accessoryBox = new T.BoxGeometry()
const finishes = new Map<number, T.MeshStandardMaterial>()
const gold = 0xeeba47,
  ink = 0x111827,
  silk = 0x192e54,
  silver = 0xb4cadd,
  ember = 0xff521c
function finish(color: number) {
  let mat = finishes.get(color)
  if (!mat) {
    mat = new T.MeshStandardMaterial({
      color,
      metalness: color === gold || color === silver ? 0.72 : 0,
      roughness: color === silk ? 0.33 : 0.49,
      emissive: color === ember || color === 0xfff5b8 ? color : 0,
      emissiveIntensity: 1.8,
    })
    finishes.set(color, mat)
  }
  return mat
}

// Box centers and dimensions use the same 5 cm grid as the model, relative to the joint.
type Detail = [number, number, number, number, number, number, number]
function mount(fig: Figure, id: string, parentPart: number, pieces: Detail[]): AccessoryMount {
  const mesh = new T.Group()
  mesh.name = id
  for (const [x, y, z, w, h, d, color] of pieces) {
    const part = new T.Mesh(accessoryBox, finish(color))
    part.position.set(x, y, z).multiplyScalar(unit)
    part.scale.set(w, h, d).multiplyScalar(unit)
    part.castShadow = true
    mesh.add(part)
  }
  // Keep Rapier's cuboid centered even for asymmetric shapes like a peaked cap.
  const bounds = new T.Box3().setFromObject(mesh)
  const localPos = bounds.getCenter(new T.Vector3())
  const halfExtent = bounds.getSize(new T.Vector3()).multiplyScalar(0.5).toArray()
  for (const child of mesh.children) child.position.sub(localPos)
  mesh.position.copy(localPos)
  fig.nodes[parentPart].add(mesh)
  const acc = {
    id,
    parentPart,
    mesh,
    localPos,
    localQuat: mesh.quaternion.clone(),
    halfExtent,
    detached: false,
  }
  fig.accessories.push(acc)
  return acc
}

export function attachAccessories(fig: Figure, archetype: string) {
  if (fig.accessories.some((a) => a.id !== 'champagne' && a.id !== 'mop')) return
  if (['foreman', 'electrician', 'office', 'police'].includes(archetype)) removeBakedGear(fig, archetype)
  const head = fig.nodes[2].geometry
  if (!head.boundingBox) head.computeBoundingBox()
  const crown = head.boundingBox!.max.y / unit
  const hat = (id: string, pieces: Detail[]) => {
    for (const p of pieces) p[1] += crown
    mount(fig, id, 2, pieces)
  }
  function glasses(id: string, rim: number, dark = false) {
    const pieces: Detail[] = [[0, 4.4, 5.3, 1.8, 0.35, 0.4, rim]]
    for (const side of [-1, 1]) {
      const x = side * 2.5
      if (id === 'party_mask') {
        pieces.push(
          [x, 5.4, 5.4, 4.3, 0.65, 0.6, rim],
          [x, 2.65, 5.4, 3.6, 0.65, 0.6, rim],
          [side * 4.75, 5.9, 5.4, 1, 1.25, 0.6, gold],
          [side * 1.1, 5.35, 5.8, 0.65, 0.65, 0.25, gold],
        )
      }
      pieces.push(
        [side * 5.15, 4.5, 3.05, 0.3, 0.35, 4.6, rim],
        [side * 4.65, 4.5, 5.25, 1.25, 0.35, 0.4, rim],
      )
      if (dark)
        pieces.push([x, 4, 5.3, 3.6, 2.1, 0.45, ink], [x - 0.6, 4.5, 5.55, 1.45, 0.25, 0.1, 0x516582])
      else {
        for (const s of [-1, 1]) {
          pieces.push(
            [x, 4 + s * 1.04, 5.3, 3.6, 0.32, 0.4, rim],
            [x + s * 1.64, 4, 5.3, 0.32, 1.76, 0.4, rim],
          )
        }
      }
    }
    mount(fig, id, 2, pieces)
  }
  switch (archetype) {
    case 'mayor':
    case 'guest_hat':
      hat('top_hat', [
        [0, 0.4, 0, 13, 0.8, 12, ink],
        [0, 3.8, 0, 9, 6, 9, silk],
        [0, 7.2, 0, 10, 0.8, 10, silk],
        [0, 1.6, 0, 9.3, 1.4, 9.3, 0x63183a],
        [2.7, 1.6, 4.8, 1.2, 1.1, 0.4, gold],
      ])
      if (archetype === 'mayor') glasses('gold_glasses', gold)
      break
    case 'tycoon':
      glasses('sunglasses', ink, true)
      mount(fig, 'cigar', 2, [
        [1.2, 1.5, 7, 0.85, 0.85, 4, 0x663322],
        [1.2, 1.5, 7.9, 0.94, 0.94, 0.55, gold],
        [1.2, 1.5, 9.35, 0.88, 0.88, 0.7, ember],
      ])
      break
    case 'foreman':
    case 'electrician':
      hat('helmet', [
        [0, 0.5, 1, 14, 1, 13, 0xb31d33],
        [0, 2, 0, 12, 2, 11, 0xef3541],
        [0, 3.5, 0, 10, 1, 9, 0xff5941],
        [0, 4.25, 0, 2, 0.5, 9, 0xef3541],
        [0, 2, 6, 4, 2, 1, ink],
        [0, 2, 6.8, 2, 1.6, 0.6, 0xfff5b8],
      ])
      break
    case 'cleaner':
    case 'driver':
    case 'guard':
      hat('cap', [
        [0, 0.9, 0, 11, 1.8, 10, archetype === 'cleaner' ? 0x91b5d1 : silk],
        [0, 0.3, 6.5, 11, 0.6, 3, ink],
        [0, 1.1, 5.2, 2, 1, 0.4, archetype === 'cleaner' ? silver : gold],
      ])
      if (archetype === 'guard') glasses('shades', ink, true)
      break
    case 'waiter':
      mount(fig, 'bowtie', 1, [
        [-1.6, 6.5, 4.4, 2, 2, 0.8, 0xb91631],
        [1.6, 6.5, 4.4, 2, 2, 0.8, 0xb91631],
        [0, 6.5, 4.6, 1.3, 1.4, 1.1, 0xed3046],
      ])
      mount(fig, 'tray', 4, [
        [0, -4, 6.5, 9, 0.55, 9, silver],
        [0, -3.65, 6.5, 8, 0.2, 8, 0x647894],
        [0, -4, 2, 1.4, 0.6, 2, ink],
      ])
      break
    case 'police':
      glasses('shades', ink, true)
      mount(fig, 'badge', 1, [
        [3, 5, 3.4, 2, 2, 0.8, gold],
        [3, 3.8, 3.4, 1, 0.5, 0.8, gold],
        [3, 5, 3.9, 1, 1, 0.2, silk],
      ])
      break
    case 'office':
    case 'guest_glasses':
      glasses('glasses', ink)
      if (archetype === 'office')
        mount(fig, 'briefcase', 6, [
          [0, -8.5, 0, 2.4, 5, 8, 0x582f26],
          [0, -5.5, 0, 1, 1.6, 3, ink],
          [1.3, -7, 0, 0.3, 1, 1, gold],
        ])
      break
    case 'woman':
      hat('tiara', [
        [0, 0.35, 3.7, 10, 0.7, 1, gold],
        [0, 1.6, 3.7, 2, 2, 1, 0x79dffa],
        [-3, 1.1, 3.7, 1, 1, 1, gold],
        [3, 1.1, 3.7, 1, 1, 1, gold],
      ])
      mount(fig, 'clutch', 4, [
        [-2, -4, 0, 1.4, 3.5, 6, 0x912344],
        [-2.8, -3, 0, 0.3, 0.75, 2, gold],
      ])
      break
    case 'passer':
      glasses('party_mask', 0x992870)
      break
  }
}

// Keep scene nodes in their original hierarchy. Read physics poses parent first.
export class Fall {
  world = new R.World({ x: 0, y: -9.81, z: 0 })
  private bindings: { node: T.Mesh; body: R.RigidBody; position: T.Vector3; rotation: T.Quaternion }[] =
    []
  tick = 0
  constructor(x: number, z: number, size: number) {
    this.world.timestep = 1 / 120
    this.world.createCollider(R.ColliderDesc.cuboid(8, 0.15, 8).setTranslation(0, -2.45, 0))
    // Below the paving surface, contain the fall inside the shaft.
    const edge = size / 2 + 0.25
    for (const sign of [-1, 1]) {
      this.world.createCollider(
        R.ColliderDesc.cuboid(0.25, 1.1, 2).setTranslation(x + sign * edge, -1.12, z),
      )
      this.world.createCollider(
        R.ColliderDesc.cuboid(2, 1.1, 0.25).setTranslation(x, -1.12, z + sign * edge),
      )
    }
  }
  take(actor: Figure, speed: number) {
    actor.group.updateMatrixWorld(true)
    const bodies: R.RigidBody[] = []
    actor.nodes.forEach((node, i) => {
      const [, parent, pivot, center, extent] = rig[i]
      const pos = node.getWorldPosition(new T.Vector3())
      const rot = node.getWorldQuaternion(new T.Quaternion())
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation(rot)
          .setLinvel(speed * 0.35, 0.24, 0)
          .setAngvel({ x: 0.84, y: 0.28, z: -speed * 0.53 })
          .setAngularDamping(0.6),
      )
      const offset = point(center),
        half = point(extent).multiplyScalar(0.5)
      this.world.createCollider(
        R.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(offset.x, offset.y, offset.z),
        body,
      )
      if (parent >= 0) {
        const anchor = point(pivot).sub(point(rig[parent][2]))
        const joint = this.world.createImpulseJoint(
          R.JointData.spherical(anchor, { x: 0, y: 0, z: 0 }),
          bodies[parent],
          body,
          true,
        )
        joint.setContactsEnabled(false)
      }
      bodies.push(body)
      this.bindings.push({
        node,
        body,
        position: node.position.clone(),
        rotation: node.quaternion.clone(),
      })
    })
  }
  advance(t: number) {
    while (this.tick < Math.floor(t * 120)) {
      this.world.step()
      this.tick++
    }
    const parentRotation = new T.Quaternion()
    for (const { node, body } of this.bindings) {
      const parent = node.parent!
      node.position.copy(body.translation())
      parent.worldToLocal(node.position)
      node.quaternion
        .copy(body.rotation())
        .premultiply(parent.getWorldQuaternion(parentRotation).invert())
    }
  }
  free() {
    // Animation only writes the moving axes. Restore the full local pose before handing back.
    for (const { node, position, rotation } of this.bindings) {
      node.position.copy(position)
      node.quaternion.copy(rotation)
    }
    this.world.free()
    this.bindings = []
  }
}
