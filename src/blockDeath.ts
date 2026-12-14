import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import { rig, type Figure } from './rig.ts'
import { cutFaces, electricLayer, gutLink } from './blockAnatomy.ts'
import type { DeathType } from './blockSim.ts'
import type { Quality } from './effects.ts'

const point = (v: number[]) => new T.Vector3().fromArray(v).multiplyScalar(0.05)
const origin = { x: 0, y: 0, z: 0 }
const step = 1 / 120

export interface DeathEffects {
  burst(x: number, z: number, type: DeathType, q: Quality): void
  spray(position: T.Vector3, direction: T.Vector3, strong: boolean): void
  smoke(position: T.Vector3): void
  dustCloud?(x: number, z: number, q: Quality): void
}

// All coordinates handed to Rapier are world-space. Each victim has its own local
// presentation clock, including when the final gameplay tick has already frozen.
export function animateDeath(
  scene: T.Scene,
  fig: Figure,
  type: DeathType,
  fx: DeathEffects,
  q: Quality,
) {
  const { nodes, group } = fig
  const saved = nodes.map((n) => ({ p: n.position.clone(), r: n.quaternion.clone() }))
  const start = group.position.clone()
  const pose = group.quaternion.clone()
  const flatten = new T.Matrix4()
  const world = new R.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = step
  world.createCollider(R.ColliderDesc.cuboid(20, 0.2, 20).setTranslation(0, -0.18, 0))
  if (type === 'bisect')
    world.createCollider(R.ColliderDesc.cuboid(1.13, 0.29, 0.78).setTranslation(-10.5, 0.29, 3.99))
  if (type === 'decapitate')
    world.createCollider(R.ColliderDesc.cuboid(0.175, 1.25, 2.85).setTranslation(-1.5, 1.25, -6.65))
  const bodies: R.RigidBody[] = []
  const links: { mesh: T.InstancedMesh; body: R.RigidBody }[] = []
  const joints: R.ImpulseJoint[] = []
  let detach: (() => void) | undefined
  let electric: ReturnType<typeof electricLayer> | undefined
  let detachedTorso = false
  let ticks = 0,
    debt = 0,
    broken = false
  const p = new T.Vector3(),
    normal = new T.Vector3(),
    rot = new T.Quaternion()
  const joint = (a: R.RigidBody, b: R.RigidBody, from: T.Vector3, to = origin) => {
    const j = world.createImpulseJoint(R.JointData.spherical(from, to), a, b, true)
    j.setContactsEnabled(false)
    return j
  }

  function bind(i: number) {
    const [, parent, pivot, center, extent] = rig[i]
    const node = nodes[i]
    node.getWorldPosition(p)
    node.getWorldQuaternion(rot)
    const head = type === 'decapitate' && i === 2
    const half = point(extent).multiplyScalar(0.5)
    const offset = point(center)
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(rot)
        .setLinearDamping(0.26)
        .setAngularDamping(0.9),
    )
    world.createCollider(
      R.ColliderDesc.cuboid(half.x, half.y, half.z)
        .setTranslation(offset.x, offset.y, offset.z)
        .setCollisionGroups(0x0001ffff)
        .setRestitution(head ? 0.42 : 0.12)
        .setFriction(head ? 0.32 : 0.72),
      body,
    )
    if (head) {
      body.setLinvel({ x: 2.45, y: 3.25, z: 0.85 }, true)
      body.setAngvel({ x: 7, y: 6, z: -10 }, true)
    } else if (type === 'bisect') {
      const upper = i >= 1 && i <= 6
      body.setLinvel(upper ? { x: -2.25, y: 2.5, z: 1.67 } : { x: 1.28, y: 0.7, z: 0.74 }, true)
      body.setAngvel(upper ? { x: 2, y: 0.8, z: 3.6 } : { x: -1, y: 0.5, z: -2.2 }, true)
    } else {
      body.setLinvel({ x: -0.52, y: 0.12, z: type === 'electrocute' && i <= 6 ? 1.12 : 0.61 }, true)
      body.setAngvel({ x: 2.3, y: 0.4, z: 1.4 }, true)
    }
    if (parent >= 0 && !head && !(type === 'bisect' && i === 1))
      joint(bodies[parent], body, point(pivot).sub(point(rig[parent][2])))
    bodies[i] = body
  }

  function chain() {
    // A folded U with coincident joint anchors, six 18 cm links.
    const vertices = [
      [-0.09, 0.65, 0.18],
      [-0.09, 0.65, 0.36],
      [-0.09, 0.65, 0.54],
      [0.09, 0.65, 0.54],
      [0.09, 0.65, 0.36],
      [0.09, 0.65, 0.18],
      [0.09, 0.65, 0],
    ]
    const axis = new T.Vector3(1, 0, 0)
    const left = new T.Vector3(-0.09, 0, 0),
      right = new T.Vector3(0.09, 0, 0)
    for (let i = 0; i < 6; i++) {
      const a = new T.Vector3(...vertices[i]),
        b = new T.Vector3(...vertices[i + 1])
      p.lerpVectors(a, b, 0.5).add(start)
      rot.setFromUnitVectors(axis, b.sub(a).normalize())
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(rot).setAngularDamping(1.3),
      )
      // Links contact the floor, without repelling the folded body at spawn.
      world.createCollider(
        R.ColliderDesc.cuboid(0.09, 0.048, 0.048).setCollisionGroups(0x00020004).setDensity(0.7),
        body,
      )
      joints.push(
        i
          ? joint(links[i - 1].body, body, right, left)
          : joint(bodies[1], body, nodes[1].worldToLocal(a.add(start)), left),
      )
      links.push({ body, mesh: gutLink(scene, i) })
    }
    joints.push(
      joint(
        bodies[0],
        links[5].body,
        nodes[0].worldToLocal(new T.Vector3(...vertices[6]).add(start)),
        right,
      ),
    )
  }

  function simulate() {
    const t = ticks * step
    if (ticks === 0) {
      detach = cutFaces(fig, type)
      fx.burst(start.x, start.z, type, q)
      if (type === 'pipe_crush') {
        fx.dustCloud?.(start.x, start.z, q)
        group.add(nodes[1])
        detachedTorso = true
      }
      if (type === 'electrocute') electric = electricLayer(fig)
      if (type === 'decapitate') bind(2)
      if (type === 'bisect') {
        nodes.forEach((_, i) => bind(i))
        chain()
      }
    }
    if (type === 'pipe_crush') {
      // Heavy steel pipes pin & pulverize everything from the lower chest down (pelvis + legs)
      // while the intact upper chest, head and arms protrude forward onto the concrete.
      const k = T.MathUtils.smoothstep(t, 0, 0.1)
      const struggle = t < 0.9 ? (1 - t / 0.9) * Math.sin(t * 24) : 0
      const slump = T.MathUtils.smoothstep(t, 0.72, 1.35)
      group.rotation.y = 0.18
      // Lower body (pelvis + both legs): flattened flat under the pipes (local Z -> world Y)
      nodes[0].position.set(0, 0.55 * (1 - k) + 0.045 * k, -0.08 * k)
      nodes[0].rotation.set((k * Math.PI) / 2, 0, 0)
      nodes[0].scale.set(1 + 0.45 * k, 1 + 0.12 * k, 1 - 0.86 * k)
      nodes[7].rotation.set(0.14 * k, 0, -0.22 * k)
      nodes[8].rotation.set(-0.08 * k, 0, 0.26 * k)
      // Upper body (chest + head + arms): completely intact scale (1,1,1), sticking out toward +Z
      nodes[1].scale.setScalar(1)
      nodes[1].position.set(0, 0.65 * (1 - k) + (0.18 - 0.04 * slump) * k, 0.16 * k)
      nodes[1].rotation.set(
        k * (Math.PI / 2 - 0.16 + 0.15 * slump + 0.07 * struggle),
        0.08 * struggle,
        0.06 * struggle,
      )
      // Head lifts weakly during struggle then slumps to the side on the pavement
      nodes[2].rotation.set(
        k * (-0.34 + 0.42 * slump - 0.18 * Math.abs(struggle)),
        k * (0.35 * slump + 0.22 * struggle),
        k * (0.28 * slump),
      )
      // Arms reach forward clawing the concrete, then go limp
      nodes[3].rotation.set(k * (-2.35 + 0.35 * slump + 0.22 * struggle), 0, k * (-0.38 - 0.25 * slump))
      nodes[5].rotation.set(k * (-2.25 + 0.42 * slump - 0.22 * struggle), 0, k * (0.36 + 0.28 * slump))
      nodes[4].rotation.set(k * (-0.55 + 0.38 * slump), 0, 0)
      nodes[6].rotation.set(k * (-0.62 + 0.42 * slump), 0, 0)
      if (q.particles && t < 1.35 && ticks % (q.simple ? 8 : 3) === 0) {
        p.set(0, 0.04, 0)
        nodes[1].localToWorld(p)
        normal.set(ticks % 2 ? 0.85 : -0.85, 0.28, 0.45).normalize()
        fx.spray(p, normal, t < 0.45)
      }
    }
    if (type === 'crush') {
      const k = T.MathUtils.smoothstep(t, 0, 0.12)
      // Tip onto the back before compressing in world Y. Keep the full silhouette.
      group.scale.set(1 + k * 0.38, 1 - k * 0.9, 1 + k * 0.16)
      group.position.set(start.x + 0.27 * k, 0.085 * k, start.z + 0.62 * k)
      group.matrixAutoUpdate = false
      group.rotation.y = 0
      group.updateMatrix()
      group.matrix.multiply(flatten.makeRotationX((-k * Math.PI) / 2))
    }
    if (type === 'decapitate') {
      if (ticks < 60) {
        nodes[1].rotation.z = 0.18 * Math.sin(12 * t)
        nodes[1].rotation.x = 0.35 * t
      } else if (ticks === 60)
        nodes.forEach((_, i) => {
          if (i !== 2) bind(i)
        })
      if (q.particles && t < 3.6 && ticks % (q.simple ? 6 : 2) === 0) {
        p.set(0, 0.48, 0)
        nodes[1].localToWorld(p)
        normal.set(0, 1, 0).transformDirection(nodes[1].matrixWorld)
        fx.spray(p, normal, ticks % 48 < 30)
      }
    }
    if (type === 'electrocute') {
      if (ticks < 150) {
        const spasm = (q.simple ? 0.035 : 0.11) * Math.sin(t * 47)
        nodes[1].rotation.x = -0.18 + spasm
        nodes[2].rotation.x = -0.24 - spasm * 1.5
        nodes[3].rotation.z = -1.1 + spasm * 2
        nodes[5].rotation.z = 1.1 - spasm * 2
        nodes[4].rotation.x = nodes[6].rotation.x = -1.08 + spasm
      } else if (ticks === 150) nodes.forEach((_, i) => bind(i))
      if (q.particles && t > 0.84 && t < 4.5 && ticks % 6 === 0) fx.smoke(nodes[1].getWorldPosition(p))
    }
    if (links.length) {
      if (
        !broken &&
        (ticks >= 33 ||
          nodes[1].getWorldPosition(p).distanceTo(nodes[0].getWorldPosition(normal)) > 0.87)
      ) {
        world.removeImpulseJoint(joints[3], true)
        broken = true
      }
      if (ticks === 61) for (const i of [0, 6]) world.removeImpulseJoint(joints[i], true)
    }
    if (bodies.length) {
      world.step()
      bodies.forEach((body, i) => {
        const n = nodes[i]
        n.position.copy(body.translation())
        n.parent!.worldToLocal(n.position)
        n.quaternion.copy(body.rotation()).premultiply(n.parent!.getWorldQuaternion(rot).invert())
      })
      for (const { mesh, body } of links) {
        mesh.position.copy(body.translation())
        mesh.quaternion.copy(body.rotation())
      }
    }
    ticks++
    if (ticks === 540) world.forEachRigidBody((b) => b.sleep())
  }

  return {
    advance(dt: number) {
      if (ticks >= 540) return
      debt += dt
      while (debt >= step && ticks < 540) {
        simulate()
        debt -= step
      }
      electric?.update(ticks * step, q.simple)
    },
    stats() {
      let active = 0
      world.forEachRigidBody((b) => {
        if (!b.isSleeping()) active++
      })
      return {
        type,
        age: ticks * step,
        active,
        bodies: world.bodies.len(),
        colliders: world.colliders.len(),
        joints: world.impulseJoints.len(),
        links: links.length,
        broken,
        scaleY: group.scale.y,
        lowerScale: nodes[0].scale.z,
        upperScale: nodes[1].scale.y,
        headGap: nodes[2].getWorldPosition(p).distanceTo(nodes[1].getWorldPosition(normal)),
      }
    },
    free() {
      detach?.()
      electric?.free()
      for (const { mesh } of links) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      world.free()
      if (detachedTorso) {
        nodes[0].add(nodes[1])
        detachedTorso = false
      }
      group.matrixAutoUpdate = true
      group.scale.setScalar(1)
      group.position.copy(start)
      group.quaternion.copy(pose)
      nodes.forEach((n, i) => {
        n.scale.setScalar(1)
        n.position.copy(saved[i].p)
        n.quaternion.copy(saved[i].r)
      })
    },
  }
}
