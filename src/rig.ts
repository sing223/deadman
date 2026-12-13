import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import { surface, unit } from './voxel.ts'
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
export function prototype(parts: Chunk[]) {
  if (parts.length !== rig.length) throw Error('体素部位数量不符')
  return rig.map(([, , pivot], i) => surface(parts[i], pivot, i))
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
  function pose(px: number, y: number, pz: number, angle: number, phase: number, moving: boolean) {
    group.position.set(px, y, pz)
    group.rotation.set(0, angle, 0)
    const swing = moving ? Math.sin(phase) : 0
    nodes[0].position.y = 0.55 + 0.024 * Math.abs(swing)
    nodes[0].rotation.y = 0.08 * swing
    nodes[1].rotation.set(moving ? 0.065 : 0, -0.17 * swing, 0)
    nodes[2].rotation.set(-0.045, 0.09 * swing, 0)
    for (const i of [0, 1]) {
      const sign = i === 0 ? 1 : -1
      nodes[3 + i * 2].rotation.set(sign * swing * 0.43, 0, -sign * 0.09)
      nodes[4 + i * 2].rotation.x = -0.18 - Math.max(0, -sign * swing) * 0.34
      nodes[7 + i].rotation.x = -sign * swing * 0.47
    }
  }
  return { group, nodes, pose }
}
export type Figure = ReturnType<typeof figure>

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
