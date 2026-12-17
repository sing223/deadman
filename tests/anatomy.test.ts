import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import R from '@dimforge/rapier3d-compat'
import { hasLineOfSight, type Vec3 } from '../src/nav.ts'
import { parseVox, semantic } from '../src/voxel.ts'
import { attachAccessories, figure, prototype, rig, type Figure } from '../src/rig.ts'
import { electricLayer } from '../src/blockAnatomy.ts'
import { animateDeath, type DeathEffects } from '../src/blockDeath.ts'
import { preset } from '../src/effects.ts'
import type { Activity } from '../src/simInterface.ts'

await R.init()
const load = (kind: string) => parseVox(Uint8Array.from(readFileSync('src/' + kind + '.vox')).buffer)
const mayor = prototype(load('mayor'))
const fx: DeathEffects = { burst() {}, spray() {}, smoke() {} }
const position = (node: T.Object3D) => node.getWorldPosition(new T.Vector3())
function snapshot(fig: Figure) {
  fig.group.updateMatrixWorld(true)
  return fig.nodes.flatMap((n) => n.matrixWorld.toArray())
}

test('LOS clips a 3D eye segment against the balcony and leaves the atrium open', () => {
  const slab = { id: 'balcony', minX: 1, maxX: 8, minZ: -4, maxZ: 4, minY: 3.9, maxY: 4.3 }
  const balcony: Vec3 = [2, 4.2, 0]
  const atrium: Vec3 = [-4, 0, 0]
  assert.equal(hasLineOfSight(balcony, [2, 0, 0], [slab]), false)
  assert.equal(hasLineOfSight([2, 0, 0], balcony, [slab]), false)
  assert.equal(hasLineOfSight(balcony, atrium, [slab]), true)
  assert.equal(hasLineOfSight(atrium, balcony, [slab]), true)
  assert.equal(hasLineOfSight(atrium, balcony, [slab], 7), false)
  assert.equal(hasLineOfSight([0, 0, 0], [4, 0, 0], [slab]), true)
  assert.equal(hasLineOfSight([2, 2.45, 0], [2, 2.55, 0], [slab]), false)
  const wall = { id: 'wall', minX: 1, maxX: 2, minZ: -1, maxZ: 1 }
  assert.equal(hasLineOfSight([0, 0, 0], [4, 0, 0], [wall]), false)
  assert.equal(hasLineOfSight([0, 0, 0], [4, 0, 0], [{ ...wall, maxY: 1.39 }]), true)
  assert.equal(hasLineOfSight([0, 0, 0], [8, 4.2, 0], [{ ...wall, maxY: 2.1 }]), false)
})

test('Gala VOX files share the nine pivots, bare heads and semantic colors', () => {
  for (const kind of ['mayor', 'tycoon', 'cleaner', 'waiter']) {
    const chunks = load(kind)
    assert.equal(chunks.length, 9)
    const fig = figure(prototype(chunks))
    assert.equal(fig.accessories.length, 0)
    fig.nodes.forEach((n, i) => {
      assert.equal(n.parent, fig.nodes[rig[i][1]] ?? fig.group)
      assert.equal(n.geometry.userData.part, i)
      assert.ok(n.geometry.index!.count > 0)
    })
    const colors = (i: number) => chunks[i].data.filter((_, j) => j % 4 === 3)
    for (const id of [251, 254]) assert.ok(colors(1).includes(id))
    assert.deepEqual([251, 254].map(semantic), ['wet', 'bone'])
    assert.ok(chunks.some((_, i) => colors(i).some((c) => semantic(c) === 'metal')))
    assert.ok(!colors(2).some((c) => ['metal', 'glass', 'light'].includes(semantic(c))))
    fig.nodes[2].geometry.computeBoundingBox()
    assert.equal(fig.nodes[2].geometry.boundingBox!.max.y, 0.5)
  }
})

test('All thirteen activities are distinct, finite and reversible to the original gait', () => {
  const actor = figure(mayor)
  const clean = figure(mayor)
  const activities: Activity[] = [
    'idle',
    'walk',
    'run',
    'panic',
    'mop',
    'interact',
    'wave',
    'toast',
    'smoke',
    'sick',
    'soiled',
    'look_up',
    'lean',
  ]
  for (const phase of [0, 1.1, Math.PI / 2, Math.PI * 1.5]) {
    clean.pose(1, 4.2, 2, 0.3, phase, true)
    const gait = snapshot(clean)
    const poses = new Set<string>()
    for (const activity of activities) {
      actor.pose(1, 4.2, 2, 0.3, phase, false, activity)
      const matrices = snapshot(actor)
      assert.ok(matrices.every(Number.isFinite), activity)
      poses.add(JSON.stringify(matrices))
      if (activity === 'toast') assert.equal(actor.accessories[0].mesh.parent, actor.nodes[6])
      actor.pose(1, 4.2, 2, 0.3, phase, true)
      assert.deepEqual(snapshot(actor), gait, activity)
      assert.equal(actor.accessories.length, 0)
    }
    assert.equal(poses.size, activities.length)
  }
})

test('Live poses clutch the abdomen, brush the lapel and gaze skyward', () => {
  const actor = figure(mayor)
  const [, chest, head] = actor.nodes
  const palm = (index: number) =>
    chest.worldToLocal(actor.nodes[index].localToWorld(new T.Vector3(0, -0.2, 0.03)))
  const gaze = () => head.getWorldDirection(new T.Vector3()).y
  const [peak, trough] = [Math.PI / 2, Math.PI * 1.5].map((phase) => {
    actor.pose(0, 0, 0, 0, phase, false, 'sick')
    const bend = chest.rotation.x
    assert.ok(bend > 0.35 && gaze() < -0.5)
    for (const { x, y, z } of [palm(4), palm(6)]) {
      assert.ok(Math.abs(x) < 0.2 && y > 0 && y < 0.15 && z > 0.15)
    }

    actor.pose(0, 0, 0, 0, phase, false, 'soiled')
    const hem = palm(4)
    const brush = palm(6)
    assert.ok(gaze() < -0.35 && hem.x < -0.25 && hem.y < 0.1)
    assert.ok(brush.z > 0.15 && brush.x > 0 && brush.x < 0.25)

    actor.pose(0, 0, 0, 0, phase, false, 'look_up')
    const skyward = gaze()
    assert.ok(chest.rotation.x < 0 && skyward > 0.45)

    actor.pose(0, 0, 0, 0, phase, false, 'lean')
    assert.ok(chest.rotation.x > 0.25 && actor.nodes[0].position.z > 0.05)
    return { bend, brush, skyward }
  })
  assert.ok(Math.abs(peak.bend - trough.bend) > 0.05)
  assert.ok(Math.abs(peak.brush.y - trough.brush.y) > 0.1)
  assert.ok(Math.abs(peak.skyward - trough.skyward) > 0.05)
})

test('The mop follows both hands on 2F and recovers its tilted mount after detachment', () => {
  const actor = figure(prototype(load('cleaner')))
  const scene = new T.Scene()
  scene.add(actor.group)
  attachAccessories(actor, 'cleaner')
  for (const phase of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    actor.pose(0, 4.2, 0, 0.6, phase, false, 'mop')
    const mop = actor.accessories.find((a) => a.id === 'mop')!
    actor.group.updateMatrixWorld(true)
    assert.ok(Math.abs(new T.Box3().setFromObject(mop.mesh, true).min.y - 4.2) < 0.002)
    for (const index of [4, 6]) {
      const palm = actor.nodes[index].localToWorld(new T.Vector3(0, -0.2, 0.03))
      const grip = mop.mesh.worldToLocal(palm)
      assert.ok(Math.abs(grip.x) < 0.265 && Math.abs(grip.y - 0.46) < 1e-6 && Math.abs(grip.z) < 1e-6)
    }
  }
  const mop = actor.accessories.find((a) => a.id === 'mop')!
  const local = mop.mesh.matrix.clone()
  const death = animateDeath(scene, actor, 'explode', fx, preset())
  death.advance(0.1)
  assert.equal(death.stats().accessoryBodies, 2)
  death.free()
  assert.deepEqual(mop.mesh.matrix, local)
  assert.equal(scene.children.length, 1)
})

test('Dressing is opt-in, idempotent and leaves the shared M2 prototype intact', () => {
  for (const kind of [
    'foreman',
    'electrician',
    'office',
    'woman',
    'police',
    'passer',
    'guard',
    'driver',
    'guest_hat',
    'guest_glasses',
    'mayor',
    'tycoon',
    'cleaner',
    'waiter',
  ]) {
    const base = ['guard', 'driver', 'guest_hat', 'guest_glasses'].includes(kind)
      ? mayor
      : prototype(load(kind === 'electrician' ? 'foreman' : kind))
    const original = figure(base)
    const actor = figure(base)
    attachAccessories(actor, kind)
    const count = actor.accessories.length
    assert.ok(count > 0, kind)
    attachAccessories(actor, kind)
    assert.equal(actor.accessories.length, count)
    for (const { mesh, halfExtent, parentPart } of actor.accessories) {
      assert.ok(halfExtent.every((v) => v > 0))
      assert.equal(mesh.parent, actor.nodes[parentPart])
    }
    assert.equal(original.group.getObjectsByProperty('isMesh', true).length, 9)
    if (kind === 'office' || kind === 'foreman')
      assert.notEqual(original.nodes[2].geometry, actor.nodes[2].geometry)
  }
})

test('Accessories simulate independently during spasm and restore their exact local transforms', () => {
  const scene = new T.Scene()
  const actor = figure(mayor)
  scene.add(actor.group)
  attachAccessories(actor, 'mayor')
  actor.pose(1, 4.2, 2, 1.3, 0.9, true)
  const before = snapshot(actor)
  const mounts = actor.accessories.map(({ mesh }) => ({
    parent: mesh.parent,
    local: mesh.matrix.clone(),
    world: position(mesh),
  }))
  assert.equal(mounts.length, 2)
  for (let run = 0; run < 2; run++) {
    const death = animateDeath(scene, actor, 'electrocute', fx, preset(), {
      vel: [4, 0, 0],
      impulse: [1, 0, 0],
    })
    death.advance(0.1)
    assert.equal(death.stats().accessoryBodies, 2)
    assert.equal(death.stats().bodies, 2)
    assert.equal(scene.children.length, 3)
    actor.accessories.forEach(({ mesh, detached }, i) => {
      assert.ok(detached)
      assert.equal(mesh.parent, scene)
      assert.ok(mesh.position.y > mounts[i].world.y)
      assert.ok(mesh.position.x > mounts[i].world.x + 0.2)
    })
    death.free()
    assert.deepEqual(snapshot(actor), before)
    actor.accessories.forEach(({ mesh, detached }, i) => {
      assert.equal(detached, false)
      assert.equal(mesh.parent, mounts[i].parent)
      assert.deepEqual(mesh.matrix, mounts[i].local)
    })
    assert.equal(scene.children.length, 1)
    assert.equal(actor.group.getObjectsByProperty('isInstancedMesh', true).length, 0)
  }
})

test('X-ray alternates at 12 Hz, with a single smooth envelope in simple mode', () => {
  const actor = figure(mayor)
  const originals = actor.nodes.map((n) => n.material)
  const electric = electricLayer(actor)
  const skin = actor.nodes[0].material as T.MeshStandardMaterial
  const shader = { ...T.ShaderLib.standard, uniforms: {} } as Parameters<typeof skin.onBeforeCompile>[0]
  skin.onBeforeCompile(shader, {} as T.WebGLRenderer)
  assert.match(shader.fragmentShader, /uniform float strobeSilhouette/)
  const silhouette = shader.uniforms.strobeSilhouette
  const bones = actor.nodes.map(
    (n) => n.children.find((c) => c instanceof T.InstancedMesh) as T.InstancedMesh,
  )
  const arc = actor.group.children.find((c) => c instanceof T.InstancedMesh) as T.InstancedMesh
  for (let i = 0; i < 24; i++) {
    const on = i % 2 === 0
    electric.update((i + 2.5) / 24, false)
    assert.equal(silhouette.value, Number(on))
    for (const m of bones) assert.equal((m.material as T.Material).opacity, Number(on))
    const intensity = (arc.material as T.Material).opacity
    assert.ok(on ? intensity === 1 : intensity > 0 && intensity < 0.3)
  }
  electric.update(1.26, false)
  assert.equal(silhouette.value, 0)
  assert.ok(!arc.visible)
  for (const t of [0, 0.05, 0.1, 0.14, 0.18, 0.32, 0.81, 1.01, 1.26, 1.3]) {
    electric.update(t, true)
    assert.equal(silhouette.value, 0)
    const env = T.MathUtils.smoothstep(t, 0, 0.24) * (1 - T.MathUtils.smoothstep(t, 0.78, 1.28))
    assert.equal((bones[0].material as T.Material).opacity, env)
  }
  electric.free()
  actor.nodes.forEach((n, i) => assert.equal(n.material, originals[i]))
  assert.equal(actor.group.getObjectsByProperty('isInstancedMesh', true).length, 0)
})

test('Custom velocity adds to the directed impulse and supplied colliders replace the M2 wall and floor', () => {
  const actor = figure(mayor)
  const scene = new T.Scene()
  scene.add(actor.group)
  actor.pose(0, 4.2, 0, 0, 0, false)
  const death = animateDeath(scene, actor, 'decapitate', fx, preset(), {
    vel: [0, 0, 3],
    impulse: [-4, 0, 0],
    colliders: [{ x: 0, y: 4, z: 0, hx: 8, hy: 0.2, hz: 8 }],
  })
  death.advance(0.15)
  assert.equal(death.stats().colliders, 2)
  const center = actor.nodes[2].localToWorld(new T.Vector3(0, 0.275, 0))
  assert.ok(center.x < -0.7 && center.z > 0.35)
  death.free()
})

test('Explosion severs every joint and scatters all nine parts from an offset source', () => {
  const scene = new T.Scene()
  const actor = figure(mayor)
  scene.add(actor.group)
  actor.pose(0, 0, 0, 0, 0, false)
  const before = snapshot(actor)
  const source = new T.Vector3(-1, 1, 0)
  const distance = actor.nodes.map((n) => position(n).distanceTo(source))
  let bursts = 0
  const death = animateDeath(
    scene,
    actor,
    'explode',
    {
      ...fx,
      burst() {
        assert.fail()
      },
      explosionBurst() {
        bursts++
      },
    },
    preset(),
    { sourcePos: source.toArray() },
  )
  death.advance(0.18)
  assert.equal(bursts, 1)
  assert.equal(death.stats().bodies, 9)
  assert.equal(death.stats().joints, 0)
  actor.nodes.forEach((n, i) => assert.ok(position(n).distanceTo(source) > distance[i] + 0.4, n.name))
  for (const i of [0, 1, 2, 3, 5, 7, 8]) {
    assert.equal(
      actor.nodes[i].children.filter((c) => c instanceof T.InstancedMesh).length,
      i === 1 ? 2 : 1,
    )
  }
  death.free()
  assert.deepEqual(snapshot(actor), before)
  assert.equal(actor.group.getObjectsByProperty('isInstancedMesh', true).length, 0)
  assert.equal(scene.children.length, 1)
})

test('Balcony launch clears the edge head first, fires each impact once and restores the figure', () => {
  const scene = new T.Scene()
  const actor = figure(mayor)
  scene.add(actor.group)
  actor.pose(0.35, 4.2, 0, 0, 0, false)
  attachAccessories(actor, 'mayor')
  const head = actor.nodes[2],
    geo = head.geometry
  const before = snapshot(actor)
  const events: string[] = []
  const death = animateDeath(
    scene,
    actor,
    'fall_smash',
    {
      ...fx,
      burst() {
        assert.fail()
      },
      shatterWood() {
        events.push('wood')
      },
      skullSmash() {
        events.push('smash')
      },
    },
    preset(),
    {
      colliders: [
        { x: 0, y: -0.15, z: 0, hx: 32, hy: 0.15, hz: 32 },
        { x: 5, y: 4.05, z: 0, hx: 5, hy: 0.15, hz: 8 },
      ],
      floorY: 0,
      impulse: [-4.2, 1.4, 0],
      onRailingBreak() {
        events.push('rail')
      },
      onHeadImpact([x, y]) {
        events.push('head')
        assert.ok(x < -2 && y <= 0.34 && y > 0)
        assert.ok(position(actor.nodes[0]).y > y + 0.4)
      },
    },
  )
  death.advance(0.2)
  assert.deepEqual(events, ['rail', 'wood'])
  assert.equal(death.stats().accessoryBodies, 2)
  assert.equal(death.stats().colliders, 13)
  assert.equal(death.stats().joints, 8)
  assert.equal(death.stats().headSmashed, false)
  assert.equal(head.geometry, geo)
  assert.ok(position(head).x < 0)
  death.advance(4.5)
  assert.deepEqual(events, ['rail', 'wood', 'head', 'smash'])
  assert.equal(death.stats().headSmashed, true)
  assert.notEqual(head.geometry, geo)
  assert.ok(head.visible && head.children.some((c) => c instanceof T.InstancedMesh))
  assert.equal(death.stats().active, 0)
  death.free()
  assert.equal(head.geometry, geo)
  assert.deepEqual(snapshot(actor), before)
  assert.ok(actor.accessories.every((a) => !a.detached && a.mesh.parent === actor.nodes[a.parentPart]))
  assert.equal(actor.group.getObjectsByProperty('isInstancedMesh', true).length, 0)
  assert.equal(scene.children.length, 1)
})

test('New deaths fall back to burst at the explosion or landing, including a raised landing floor', () => {
  const actor = figure(mayor)
  const scene = new T.Scene()
  scene.add(actor.group)
  const bursts: string[] = []
  for (const type of ['explode', 'fall_smash'] as const) {
    actor.pose(0, 4.2, 0, 0, 0, false)
    const death = animateDeath(
      scene,
      actor,
      type,
      {
        ...fx,
        burst(x, _z, kind) {
          assert.ok(kind === 'explode' ? x === 0 : x < -2)
          bursts.push(kind)
        },
      },
      preset(),
      { floorY: 0.5, colliders: [{ x: 0, y: 0.3, z: 0, hx: 32, hy: 0.2, hz: 32 }] },
    )
    death.advance(3)
    death.free()
  }
  assert.deepEqual(bursts, ['explode', 'fall_smash'])
})

test('Restroom drown slides into the toilet bowl, splashes water and restores cleanly', () => {
  const actor = figure(mayor)
  attachAccessories(actor, 'mayor')
  const scene = new T.Scene()
  scene.add(actor.group)
  actor.pose(-18.8, 0, -9.8, 0, 0, false)
  const before = snapshot(actor)
  const bowl: Vec3 = [-20.64, 0.56, -8.8]
  let splashes = 0
  const death = animateDeath(
    scene,
    actor,
    'drown',
    {
      ...fx,
      waterSplash() {
        splashes++
      },
    },
    preset(),
    { sourcePos: bowl },
  )
  death.advance(1.8)
  assert.ok(splashes >= 3)
  assert.ok(death.stats().accessoryBodies >= 2)
  assert.ok(position(actor.nodes[2]).distanceTo(new T.Vector3(...bowl)) < 0.75)
  death.free()
  assert.deepEqual(snapshot(actor), before)
  assert.ok(actor.accessories.every((a) => !a.detached && a.mesh.parent === actor.nodes[a.parentPart]))
})
