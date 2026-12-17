import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import { rig, type AccessoryMount, type Figure } from './rig.ts'
import { cutFaces, electricLayer, gutLink } from './blockAnatomy.ts'
import type { DeathOptions, DeathType } from './simInterface.ts'
import type { Quality } from './effects.ts'

const point = (v: number[]) => new T.Vector3().fromArray(v).multiplyScalar(0.05)
const origin = { x: 0, y: 0, z: 0 }
const step = 1 / 120

export interface DeathEffects {
  burst(x: number, z: number, type: DeathType, q: Quality): void
  spray(position: T.Vector3, direction: T.Vector3, strong: boolean): void
  smoke(position: T.Vector3): void
  dustCloud?(x: number, z: number, q: Quality): void
  shatterWood?(pos: T.Vector3, dir: T.Vector3, q: Quality): void
  skullSmash?(pos: T.Vector3, q: Quality): void
  explosionBurst?(pos: T.Vector3, q: Quality): void
  waterSplash?(pos: T.Vector3, q: Quality, strong?: boolean): void
}

// All coordinates handed to Rapier are world-space. Each victim has its own local
// presentation clock, including when the final gameplay tick has already frozen.
export function animateDeath(
  scene: T.Scene,
  fig: Figure,
  type: DeathType,
  fx: DeathEffects,
  q: Quality,
  opts?: DeathOptions,
) {
  const { nodes, group } = fig
  const saved = nodes.map((n) => ({
    p: n.position.clone(),
    r: n.quaternion.clone(),
    s: n.scale.clone(),
  }))
  const savedHeadGeo = nodes[2].geometry
  const groupScale = group.scale.clone()
  const autoUpdate = group.matrixAutoUpdate
  const savedMatrix = group.matrix.clone()
  const start = group.position.clone()
  const pose = group.quaternion.clone()
  const inherited = new T.Vector3(...(opts?.vel ?? []))
  const impulse = opts?.impulse
    ? new T.Vector3(...opts.impulse)
    : type === 'fall_smash'
      ? new T.Vector3(-4.2, 1.4, 0)
      : new T.Vector3()
  const source = opts?.sourcePos ? new T.Vector3(...opts.sourcePos) : start
  function launchVelocity(fallback: R.Vector, strength = 1) {
    return opts?.vel || opts?.impulse ? inherited.clone().addScaledVector(impulse, strength) : fallback
  }
  const flatten = new T.Matrix4()
  const world = new R.World({ x: 0, y: -9.81, z: 0 })
  world.timestep = step
  if (opts?.colliders?.length) {
    for (const { x, y, z, hx, hy, hz } of opts.colliders)
      world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z))
  } else {
    world.createCollider(R.ColliderDesc.cuboid(20, 0.2, 20).setTranslation(0, -0.18, 0))
    if (type === 'bisect')
      world.createCollider(R.ColliderDesc.cuboid(1.13, 0.29, 0.78).setTranslation(-10.5, 0.29, 3.99))
    if (type === 'decapitate')
      world.createCollider(R.ColliderDesc.cuboid(0.175, 1.25, 2.85).setTranslation(-1.5, 1.25, -6.65))
  }
  const bodies: R.RigidBody[] = []
  const loose: { acc: AccessoryMount; body: R.RigidBody; scale: T.Vector3 }[] = []
  let headSmashed = false
  const links: { mesh: T.InstancedMesh; body: R.RigidBody }[] = []
  const joints: R.ImpulseJoint[] = []
  let detach: (() => void) | undefined
  let electric: ReturnType<typeof electricLayer> | undefined
  let detachedTorso = false
  let freed = false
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

  function releaseAccessories() {
    for (const [i, acc] of fig.accessories.entries()) {
      if (acc.detached) continue
      acc.mesh.getWorldPosition(p)
      acc.mesh.getWorldQuaternion(rot)
      const scale = acc.mesh.scale.clone()
      scene.attach(acc.mesh)
      acc.detached = true
      const angle = i * 2.4 + 0.7
      const velocity = inherited.clone().add(impulse)
      velocity.x += 1.8 * Math.cos(angle)
      velocity.z += 1.8 * Math.sin(angle)
      velocity.y += 2.9 + 0.7 * Math.sin(angle)
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation(rot)
          .setLinvel(velocity.x, velocity.y, velocity.z)
          .setAngvel({ x: 7 * Math.cos(angle), y: 5, z: 8 * Math.sin(angle) })
          .setLinearDamping(0.15)
          .setAngularDamping(0.35)
          .setCcdEnabled(true),
      )
      // Contact the scenery without pushing on the head or hands at release.
      world.createCollider(
        R.ColliderDesc.cuboid(...acc.halfExtent)
          .setDensity(0.18)
          .setRestitution(0.45)
          .setFriction(0.4)
          .setCollisionGroups(0x00080004),
        body,
      )
      loose.push({ acc, body, scale })
    }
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
    if (type === 'explode') {
      // A repeatable fan also separates parts directly above the blast center.
      const angle = i * 2.4
      const radial = offset.applyQuaternion(rot).add(p).sub(source)
      const scatter = new T.Vector3(Math.cos(angle), 0, Math.sin(angle))
      radial.addScaledVector(
        scatter,
        radial.lengthSq() === 0 ? 1 : Math.min(0.29, radial.length() * 0.65),
      )
      const v = radial.normalize().multiplyScalar(7 + 2.5 * Math.sin(angle))
      v.y += 4 + 1.5 * Math.cos(angle)
      body.setLinvel(v.add(inherited).add(impulse), true)
      body.setAngvel({ x: 10 * Math.cos(angle), y: 10 * Math.sin(angle), z: i % 2 ? -9 : 9 }, true)
    } else if (type === 'fall_smash') {
      // A common angular velocity with v = launch + ω × r keeps the joints together at takeoff.
      const spin = new T.Vector3(impulse.z, 0, -impulse.x).normalize().multiplyScalar(3.25)
      const radius = offset.applyQuaternion(rot).add(p).sub(start)
      radius.y -= 0.78
      const v = new T.Vector3().crossVectors(spin, radius).add(impulse).add(inherited)
      body.setLinvel(v, true)
      body.setAngvel(spin, true)
    } else if (head) {
      body.setLinvel(launchVelocity({ x: 2.45, y: 3.25, z: 0.85 }, 1.35), true)
      body.setAngvel({ x: 7, y: 6, z: -10 }, true)
    } else if (type === 'bisect') {
      const upper = i >= 1 && i <= 6
      const v = upper ? { x: -2.25, y: 2.5, z: 1.67 } : { x: 1.28, y: 0.7, z: 0.74 }
      body.setLinvel(launchVelocity(v, upper ? 1 : 0.55), true)
      body.setAngvel(upper ? { x: 2, y: 0.8, z: 3.6 } : { x: -1, y: 0.5, z: -2.2 }, true)
    } else {
      const z = type === 'electrocute' && i <= 6 ? 1.12 : 0.61
      body.setLinvel(launchVelocity({ x: -0.52, y: 0.12, z }), true)
      body.setAngvel({ x: 2.3, y: 0.4, z: 1.4 }, true)
    }
    if (parent >= 0 && type !== 'explode' && !head && !(type === 'bisect' && i === 1))
      joint(bodies[parent], body, point(pivot).sub(point(rig[parent][2])))
    bodies[i] = body
  }

  function checkHeadImpact() {
    const head = bodies[2]
    // The rigid body origin is the neck pivot. Its center of mass is the center of the skull.
    const center = head.worldCom()
    if (center.y > (opts?.floorY ?? 0) + 0.34) return
    const hp = new T.Vector3().copy(center)
    headSmashed = true
    nodes[2].geometry = new T.BufferGeometry()
    detach = cutFaces(fig, 'fall_smash')
    // Match the shorter replacement so the stump can settle against the floor.
    head.collider(0).setHalfExtents({ x: 0.21, y: 0.155, z: 0.19 })
    head.collider(0).setTranslationWrtParent({ x: 0, y: 0.15, z: 0 })
    const v = head.linvel()
    head.setLinvel({ x: v.x * 0.23, y: Math.min(1.1, Math.abs(v.y) * 0.15), z: v.z * 0.23 }, true)
    head.setAngvel(origin, true)
    opts?.onHeadImpact?.([hp.x, hp.y, hp.z])
    if (fx.skullSmash) fx.skullSmash(hp, q)
    else fx.burst(hp.x, hp.z, 'fall_smash', q)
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
      releaseAccessories()
      if (type === 'fall_smash') {
        opts?.onRailingBreak?.()
        fx.shatterWood?.(start.clone().setY(start.y + 0.95), impulse.clone().normalize(), q)
      } else if (type === 'drown') {
        fx.waterSplash?.(start.clone().setY(0.15), q, true)
      } else {
        detach = cutFaces(fig, type)
        if (type === 'explode' && fx.explosionBurst) fx.explosionBurst(start.clone(), q)
        else fx.burst(start.x, start.z, type, q)
      }
      if (type === 'pipe_crush') {
        fx.dustCloud?.(start.x, start.z, q)
        group.add(nodes[1])
        detachedTorso = true
      }
      if (type === 'electrocute') electric = electricLayer(fig)
      if (type === 'decapitate') bind(2)
      if (type === 'bisect' || type === 'explode' || type === 'fall_smash') {
        nodes.forEach((_, i) => bind(i))
        if (type === 'bisect') chain()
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
    if (type === 'drown') {
      // Three-beat restroom slip-and-drown: slip across wet marble -> forehead slams top rim -> head plunges DOWN into open bowl.
      const toBowl = source.clone().sub(start)
      toBowl.y = 0
      const dist = Math.max(0.2, toBowl.length())
      const nx = toBowl.x / dist,
        nz = toBowl.z / dist
      const aimYaw = Math.atan2(nx, nz)
      const restX = source.x - nx * 0.58
      const restZ = source.z - nz * 0.58
      const slide = T.MathUtils.smoothstep(t, 0, 0.48)
      const knock = T.MathUtils.smoothstep(t, 0.44, 0.66)
      const dunk = T.MathUtils.smoothstep(t, 0.68, 1.05)
      const arc = Math.sin(slide * Math.PI)
      const struggle =
        t > 0.72 && t < 1.95 ? (1 - (t - 0.72) / 1.23) * Math.sin((t - 0.72) * 18) : 0
      group.position.set(
        T.MathUtils.lerp(start.x, restX, slide),
        0,
        T.MathUtils.lerp(start.z, restZ, slide),
      )
      group.rotation.set(0, aimYaw, 0)
      // Pelvis lifts slightly onto the knees in front of the porcelain bowl so torso drapes OVER the y=0.60 rim.
      nodes[0].position.set(0, 0.55 + 0.03 * dunk - 0.06 * arc, 0.055 * dunk)
      nodes[0].rotation.set(0.26 * dunk - 0.35 * arc, 0, 0.14 * arc)
      // Torso reels backward while slipping, slams forward onto rim, then rests across top rim with neck over water center.
      nodes[1].rotation.set(
        -0.42 * arc + 0.88 * knock + 0.38 * dunk + 0.07 * struggle,
        0.16 * arc,
        0.12 * arc + 0.05 * struggle,
      )
      // Head pitches straight down into the open blue water basin (y_skull ~= 0.47 inside y=0.54 bowl water).
      nodes[2].rotation.set(0.35 * knock + 1.05 * dunk - 0.25 * arc, 0, 0.08 * struggle)
      // Arms flail during slip, then drape limply across either side of the porcelain rim.
      nodes[3].rotation.set(-1.35 * arc - 0.38 * dunk + 0.16 * struggle, 0, -0.45 * arc - 0.52 * dunk)
      nodes[5].rotation.set(-1.55 * arc - 0.38 * dunk - 0.16 * struggle, 0, 0.45 * arc + 0.52 * dunk)
      nodes[4].rotation.set(-0.42 * dunk, 0, 0)
      nodes[6].rotation.set(-0.42 * dunk, 0, 0)
      // Legs kick up during slip, then trail on the wet marble floor twitching behind the toilet.
      nodes[7].rotation.set(-0.92 * arc + 0.44 * dunk + 0.26 * struggle, 0, -0.14 * dunk)
      nodes[8].rotation.set(-0.58 * arc + 0.44 * dunk - 0.26 * struggle, 0, 0.14 * dunk)
      if (ticks === 56) fx.waterSplash?.(source.clone(), q, true)
      if (q.particles && t > 0.72 && t < 2.05 && ticks % (q.simple ? 10 : 4) === 0) {
        fx.waterSplash?.(source.clone().setY(source.y + 0.06), q, false)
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
    if (bodies.length || loose.length) {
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
      for (const { acc, body } of loose) {
        acc.mesh.position.copy(body.translation())
        acc.mesh.quaternion.copy(body.rotation())
      }
      if (type === 'fall_smash' && ticks > 12 && !headSmashed) checkHeadImpact()
    }
    ticks++
    if (ticks === 540) world.forEachRigidBody((b) => b.sleep())
  }

  return {
    advance(dt: number) {
      if (freed || ticks >= 540) return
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
        accessoryBodies: loose.length,
        headSmashed,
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
      if (freed) return
      freed = true
      detach?.()
      electric?.free()
      if (headSmashed) {
        nodes[2].geometry.dispose()
        nodes[2].geometry = savedHeadGeo
      }
      for (const { acc, scale } of loose) {
        nodes[acc.parentPart].add(acc.mesh)
        acc.mesh.position.copy(acc.localPos)
        acc.mesh.quaternion.copy(acc.localQuat)
        acc.mesh.scale.copy(scale)
        acc.detached = false
      }
      for (const { mesh } of links) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      world.free()
      if (detachedTorso) {
        nodes[0].add(nodes[1])
        nodes[0].children.unshift(nodes[0].children.pop()!)
        detachedTorso = false
      }
      group.matrixAutoUpdate = autoUpdate
      group.matrix.copy(savedMatrix)
      group.scale.copy(groupScale)
      group.position.copy(start)
      group.quaternion.copy(pose)
      nodes.forEach((n, i) => {
        n.scale.copy(saved[i].s)
        n.position.copy(saved[i].p)
        n.quaternion.copy(saved[i].r)
      })
      group.updateMatrixWorld(true)
    },
  }
}
