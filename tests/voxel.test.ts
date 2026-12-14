import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import R from '@dimforge/rapier3d-compat'
import * as T from 'three'
import { parseVox, surface, semantic } from '../src/voxel.ts'
import { prototype, figure, Fall, rig, type Figure } from '../src/rig.ts'
import { animateDeath } from '../src/blockDeath.ts'
import { preset } from '../src/effects.ts'
import { crowd } from '../src/crowd.ts'
import { Clock, Simulation } from '../src/sim.ts'

const load = (name: string) => parseVox(Uint8Array.from(readFileSync('src/' + name + '.vox')).buffer)
const worker = prototype(load('foreman'))
const walker = prototype(load('passer'))
test('AT-09 VOX sample retains equal RGB with different indices, materials and part id', () => {
  const [c] = load('materials')
  const expected = [14, 240, 245, 248, 251, 254]
  assert.equal(new Set(expected.slice(0, 3).map((i) => c.palette[i])).size, 1)
  const { geo, mats } = surface(c, [0, 0, 0], 7)
  assert.equal(geo.userData.part, 7)
  assert.deepEqual(
    [...new Set(geo.getAttribute('paletteIndex').array)].sort((a, b) => a - b),
    expected,
  )
  assert.deepEqual(expected.map(semantic), ['cloth', 'light', 'metal', 'glass', 'wet', 'bone'])
  assert.equal(mats.length, 6)
  const byIndex = new Map(
    geo.groups.map((g) => [
      geo.attributes.paletteIndex.getX(geo.index!.getX(g.start)),
      mats[g.materialIndex!] as T.MeshStandardMaterial,
    ]),
  )
  assert.equal(byIndex.get(14)!.metalness, 0)
  assert.ok(byIndex.get(245)!.metalness > 0.5)
  assert.ok(byIndex.get(240)!.emissive.r > 0.5)
  assert.ok(byIndex.get(248)!.opacity < 1)
  assert.equal(geo.index!.count, 26 * 6)
})
function state(a: Figure) {
  a.group.updateMatrixWorld(true)
  return a.nodes.flatMap((n) => n.matrixWorld.toArray())
}
test('AT-09 nine pivot poses hand off without a jump and return after ten resets', async () => {
  await R.init()
  const a = figure(worker)
  assert.equal(a.nodes.length, 9)
  for (const [i, node] of a.nodes.entries()) {
    assert.equal(node.parent, a.nodes[rig[i][1]] ?? a.group)
    assert.equal(node.geometry.userData.part, i)
  }
  a.pose(-5, 0, 0.85, Math.PI / 2, 0, true)
  const initial = state(a)
  for (let trial = 0; trial < 10; trial++) {
    a.pose(0.55, 0.11, 0.85, Math.PI / 2, 1.35, true)
    const before = state(a)
    const f = new Fall(0.55, 1.3, 2)
    f.take(a, 2.5)
    assert.deepEqual(
      [f.world.bodies.len(), f.world.colliders.len(), f.world.impulseJoints.len()],
      [9, 14, 8],
    )
    f.advance(0)
    assert.ok(state(a).every((v, i) => Math.abs(v - before[i]) < 1e-5))
    f.advance(0.78)
    assert.equal(f.tick, 93)
    assert.ok(state(a).every(Number.isFinite))
    assert.ok(a.nodes[0].getWorldPosition(new T.Vector3()).y < 0)
    f.free()
    a.pose(-5, 0, 0.85, Math.PI / 2, 0, true)
    assert.ok(state(a).every((v, i) => Math.abs(v - initial[i]) < 1e-6))
  }
})
test('AT-11 preset route at 2x follows the clock even after a slow frame', () => {
  const group = crowd(new T.Scene(), worker, walker)
  const sim = new Simulation(),
    clock = new Clock()
  clock.cinematic = false
  clock.speed = 2
  clock.resume(0)
  let updates = 0
  for (const now of [8, 20, 650, 980, 1000]) {
    clock.advance(now, sim, (t) => {
      group.update(t, true)
      updates++
    })
    group.upload()
  }
  assert.equal(updates, 120)
  assert.equal(clock.backlog, 0)
  assert.ok(group.stats().branchActors > 1)
  assert.equal(
    group.root.children.reduce((sum, b) => sum + (b as T.InstancedMesh).count, 0),
    13 * 9,
  )
})

test('M2 four death sequences, fixed physics, pulse envelope, sleep and cleanup', async () => {
  await R.init()
  const scene = new T.Scene()
  const actor = figure(worker)
  scene.add(actor.group)
  actor.pose(-10.5, 0, 5, 0, 0, false)
  const before = state(actor)
  const mats = actor.nodes.map((n) => n.material)
  for (const type of ['bisect', 'decapitate', 'pipe_crush', 'electrocute', 'crush'] as const) {
    const pulses: boolean[] = []
    let smoke = 0
    let dust = 0
    const animation = animateDeath(
      scene,
      actor,
      type,
      {
        burst() {},
        spray(_p, _dir, strong) {
          pulses.push(strong)
        },
        smoke() {
          smoke++
        },
        dustCloud() {
          dust++
        },
      },
      preset(),
    )
    for (let frame = 1; frame <= 300; frame++) {
      animation.advance(1 / 60)
      assert.ok(state(actor).every(Number.isFinite))
      if (frame === 10) {
        const snap = animation.stats()
        if (type === 'bisect') assert.deepEqual([snap.links, snap.joints, snap.broken], [6, 14, false])
        if (type === 'decapitate') assert.equal(snap.bodies, 1)
        if (type === 'pipe_crush') {
          assert.equal(dust, 1, 'pipe_crush must trigger impact dust cloud')
          assert.ok(snap.lowerScale < 0.2, 'pelvis & legs must be crushed flat under pipes')
          assert.equal(snap.upperScale, 1, 'chest-up torso must remain intact')
        }
        if (type === 'electrocute') assert.notEqual(actor.nodes[0].material, mats[0])
        if (type === 'crush') assert.ok(Math.abs(snap.scaleY - 0.1) < 0.001)
      }
      if (frame === 90) {
        const snap = animation.stats()
        if (type === 'bisect') assert.deepEqual([snap.broken, snap.joints], [true, 11])
        if (type === 'decapitate') assert.ok(snap.headGap > 1)
        if (type === 'electrocute') assert.ok(smoke > 0 && snap.bodies === 9)
      }
    }
    if (type === 'decapitate') {
      assert.equal(pulses.length, 216)
      assert.equal(pulses.filter(Boolean).length, 135)
    }
    assert.equal(animation.stats().active, 0)
    animation.free()
    assert.equal(actor.nodes[1].parent, actor.nodes[0])
    assert.deepEqual(state(actor), before)
    assert.equal(scene.children.length, 1)
    assert.equal(actor.group.getObjectsByProperty('isInstancedMesh', true).length, 0)
    actor.nodes.forEach((n, i) => assert.equal(n.material, mats[i]))
  }
})
