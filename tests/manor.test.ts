import test from 'node:test'
import assert from 'node:assert/strict'
import { BlockClock, BlockSimulation } from '../src/blockSim.ts'
import { timed, onEnter, onEvent } from '../src/blockPlans.ts'
import { createManorLevel, ManorSimulation, validateManorLevel } from '../src/manorSim.ts'
import { openings, routeAPlans, routeBPlans, routeCPlans, routeEPlans } from '../src/manorPlans.ts'
import { hasLineOfSight } from '../src/nav.ts'
import type { GameSimulation, GameEvent } from '../src/simInterface.ts'
import { deathOrder, runManor } from './manorRecord.ts'

function until(sim: ManorSimulation, tick: number) {
  while (!sim.rank && sim.next <= tick) sim.step()
}

function event(sim: ManorSimulation, kind: string, source: string) {
  const e = sim.events.find((e) => e.kind === kind && e.source === source)
  assert.ok(e, kind + ' ' + source)
  return e
}

function ancestors(sim: ManorSimulation, e: GameEvent) {
  const ids = new Set(e.parents)
  for (const id of ids) for (const parent of sim.events[id - 1].parents) ids.add(parent)
  return [...ids].map((id) => sim.events[id - 1])
}

test('Manor level validation, independent instances and 3D LOS through the atrium only', () => {
  const level = createManorLevel()
  assert.equal(level.actors.length, 18)
  assert.deepEqual(
    level.actors.filter((a) => a.target).map((a) => a.id),
    ['T1', 'T2'],
  )
  assert.equal(hasLineOfSight([9.2, 4.2, -11], [9.2, 0, -11], level.blockers), false)
  assert.equal(hasLineOfSight([9.2, 4.2, -11], [5.8, 0, -11], level.blockers), true)
  assert.equal(hasLineOfSight([-14, 0, -15.5], [-13, 0, -11], level.blockers), false)
  level.zones.find((z) => z.id === 'Z_2F_BALCONY')!.minY = 7
  assert.throws(() => validateManorLevel(level), /Z_2F_BALCONY/)
  const bad = createManorLevel()
  bad.nodes[0].pos = [0, 4.2, -10]
  assert.throws(() => validateManorLevel(bad), /nodes/)
  const missing = createManorLevel()
  missing.actors[0].schedule[0].node = 'missing'
  assert.throws(() => validateManorLevel(missing), /schedule/)
})

test('Shared 60 Hz clock drives both levels, including pause and a vertical stair velocity', () => {
  const levels: GameSimulation[] = [new BlockSimulation(), new ManorSimulation()]
  for (const sim of levels) {
    const clock = new BlockClock()
    clock.resume(0)
    clock.advance(1000, sim)
    assert.equal(sim.next, 60)
    clock.pause()
    clock.advance(4000, sim)
    assert.equal(sim.next, 60)
  }
  const sim = levels[1]
  const mayor = sim.actors.get('T1')!
  let climbed = false
  while (sim.next < 2050) {
    sim.step()
    if (mayor.vel[1] > 0 && mayor.pos[1] > 2.1) climbed = true
  }
  assert.ok(climbed)
  assert.equal(mayor.activity, 'toast')
  assert.deepEqual(mayor.pos, [9.2, 4.2, -11])
})

test('Manor order edits are atomic, detect cycles, keep absolute due ticks and respect drag order', () => {
  const s = runManor(
    [
      timed('CHANDELIER_PIN', 102),
      onEvent('SAW_GUARD', 'CHANDELIER_PIN', 'activated'),
      onEvent('GATE_OIL', 'CHANDELIER_PIN', 'activated', 60),
      timed('MAIN_BREAKER', 180),
      timed('CART_E', 240),
    ],
    121,
  )
  assert.equal(event(s, 'activated', 'CHANDELIER_PIN').tick, 120)
  assert.deepEqual(
    s.queue.map((o) => o.due),
    [121, 180, 180, 240],
  )
  const before = JSON.stringify([s.inputs, s.events, s.queue, s.orderLog])
  assert.throws(() => s.submit([onEvent('CART_W', 'CART_W', 'activated')]), /自触发/)
  assert.throws(
    () => s.submit([onEvent('CART_W', 'CART_E', 'activated'), onEvent('CART_E', 'CART_W', 'activated')]),
    /循环/,
  )
  assert.throws(() => s.submit([timed('CART_W', 6), timed('CART_E', 7)]), /延时/)
  assert.throws(() => s.submit([s.draft()[0], s.draft()[0]]), /预约/)
  assert.throws(() => s.submit([onEnter('GAS_VALVE', 'T1', 'unknown')]), /区域/)
  assert.equal(JSON.stringify([s.inputs, s.events, s.queue, s.orderLog]), before)
  s.submit(s.draft().slice(0, 3).reverse())
  until(s, 300)
  assert.equal(event(s, 'start', 'SAW_GUARD').tick, 121)
  assert.deepEqual(
    s.events.filter((e) => e.tick === 180 && e.kind === 'start').map((e) => e.source),
    ['MAIN_BREAKER', 'GATE_OIL'],
  )
  assert.deepEqual(event(s, 'start', 'GATE_OIL').parents, [event(s, 'activated', 'CHANDELIER_PIN').id])
  assert.equal(s.devices.get('CART_E')!.used, false)
  s.submit([onEvent('CART_E', 'CHANDELIER_PIN', 'activated')])
  s.step()
  assert.match(event(s, 'reject', 'CART_E').message, /已消耗/)
  const expired = runManor([timed('GATE_OVERRIDE', 78), onEnter('CART_W', 'T1', 'Z_STAGE')], 200)
  assert.match(event(expired, 'reject', 'CART_W').message, /已死亡/)
})

test('P2 electrician repairs both circuits serially, releases slots and cuts a live circuit early', () => {
  const s = runManor([timed('MAIN_BREAKER', 0), timed('GARDEN_POWER', 0)], 160)
  const worker = s.actors.get('E1')!
  assert.equal(worker.priority, 'P2')
  assert.equal(worker.activity, 'interact')
  assert.equal(worker.job?.node, 'N_MAIN_BREAKER')
  assert.equal(s.slots.get(worker.heldSlot!), 'E1')
  assert.equal(s.faults.size, 2)
  until(s, 320)
  assert.equal(s.devices.get('MAIN_BREAKER')!.activeUntil, -1)
  assert.deepEqual([...s.faults], ['GARDEN_POWER'])
  assert.equal(worker.job?.node, 'N_GARDEN_POWER')
  until(s, 1500)
  assert.equal(s.faults.size, 0)
  assert.equal(worker.heldSlot, null)
  assert.equal(s.events.filter((e) => e.kind === 'job_done' && e.source === 'E1').length, 2)
})

test('P2 cleaner mops all three puddles, sprinkler event survives consumption, a late shock misses', () => {
  const s = runManor(
    [
      timed('FOUNTAIN_VALVE', 0),
      timed('CART_W', 0),
      timed('CART_E', 0),
      onEvent('SAW_GUARD', 'CART_E', 'sprinkler'),
    ],
    250,
  )
  assert.equal(s.wetZones.size, 3)
  assert.equal(s.actors.get('C1')!.activity, 'mop')
  assert.equal(event(s, 'start', 'SAW_GUARD').tick, event(s, 'sprinkler', 'CART_E').tick + 1)
  assert.equal(s.actors.get('G1')!.job?.node, 'N_CART_E')
  until(s, 1850)
  assert.equal(s.wetZones.size, 0)
  assert.deepEqual(
    s.events.filter((e) => e.kind === 'dry').map((e) => e.zone),
    ['Z_CART_W_SPILL', 'Z_FOUNTAIN', 'Z_CART_E_SPILL'],
  )
  const late = runManor([timed('FOUNTAIN_VALVE', 0), timed('GARDEN_POWER', 510)], 540)
  assert.ok(event(late, 'dry', 'C1').tick < event(late, 'activated', 'GARDEN_POWER').tick)
  assert.ok(late.insideZone('T1', 'Z_FOUNTAIN'))
  assert.equal(late.dead.size, 0)
})

test('P2 security responds from both floors, leaves duty stations, investigates and resumes', () => {
  const s = runManor([timed('GARDEN_ALARM', 0)], 12)
  for (const id of ['G1', 'G2']) {
    const guard = s.actors.get(id)!
    assert.equal(guard.priority, 'P2')
    assert.equal(guard.job?.node, 'N_GARDEN_ALARM')
    assert.equal(s.slots.get(guard.heldSlot!), id)
  }
  until(s, 1000)
  assert.equal(s.actors.get('G2')!.activity, 'interact')
  until(s, 1650)
  assert.equal(s.actors.get('G1')!.activity, 'interact')
  until(s, 1800)
  for (const id of ['G1', 'G2']) {
    assert.equal(s.actors.get(id)!.priority, 'P4')
    assert.equal(s.actors.get(id)!.heldSlot, null)
  }
})

test('P2 crash dispatch changes an active path via A*, and causality follows the physical detour', () => {
  const s = runManor([timed('GATE_OIL', 78)], 80)
  const mayor = s.actors.get('T1')!
  assert.ok(mayor.path.includes('N_FOUNTAIN_S'))
  until(s, 100)
  assert.ok(s.publicObstacles.has('CRASH_BLOCK'))
  assert.ok(mayor.path.includes('N_GAS_TERRACE'))
  assert.equal(s.actors.get('D1')!.job?.node, 'N_CRASH')
  assert.equal(s.actors.get('D1')!.priority, 'P2')
  until(s, 550)
  assert.equal(s.actors.get('D1')!.activity, 'interact')
  until(s, 850)
  assert.equal(s.actors.get('D1')!.heldSlot, null)
  const enter = s.events.find(
    (e) => e.kind === 'enter' && e.source === 'T1' && e.zone === 'Z_GAS_TERRACE',
  )!
  assert.ok(ancestors(s, enter).includes(event(s, 'crash_block', 'GATE_OIL')))
  assert.equal(
    runManor([], 851).events.some((e) => e.source === 'T1' && e.zone === 'Z_GAS_TERRACE'),
    false,
  )
})

test('A late gate closure turns back a pedestrian already past the midpoint of the closed edge', () => {
  const s = runManor([timed('GATE_OIL', 300)], 319)
  const mayor = s.actors.get('T1')!
  assert.ok(mayor.pos[2] < 21 && mayor.pos[2] > 16)
  assert.equal(mayor.path[mayor.pathCursor], 'N_GATE_CROSS')
  assert.ok(mayor.vel[2] > 0)
  assert.ok(mayor.path.includes('N_GAS_TERRACE'))
})

test('Panic wins a race with manual cart preparation and only one spill is dispatched', () => {
  const s = runManor([routeBPlans[0], timed('CART_W', 774)], 810)
  assert.equal(s.events.filter((e) => e.kind === 'cart_tip').length, 1)
  assert.equal(s.events.filter((e) => e.kind === 'wet').length, 1)
  assert.equal(s.events.filter((e) => e.kind === 'job' && e.source === 'C1').length, 1)
  assert.ok(event(s, 'cart_tip', 'CART_W').tick < event(s, 'miss', 'CART_W').tick)
})

test('Rolling head clears a sight blocker, W1 tips the west cart, panic interrupts C1 and redirects T1', () => {
  const s = runManor(routeBPlans, 723)
  const head = s.rollingHeads[0]
  const waiter = s.actors.get('W1')!
  assert.deepEqual(head.pos, [-9.5, 0, -11])
  assert.equal(hasLineOfSight(waiter.pos, s.actors.get('T2')!.death!.pos, s.graph.blockers), false)
  assert.equal(waiter.priority, 'P4')
  until(s, 779)
  assert.equal(waiter.priority, 'P1')
  assert.ok(hasLineOfSight(waiter.pos, head.pos, s.graph.blockers, 6))
  assert.deepEqual(event(s, 'witness', 'W1').parents, [head.eventId])
  assert.equal(s.devices.get('CART_W')!.used, false)
  until(s, 783)
  assert.deepEqual(event(s, 'cart_tip', 'CART_W').parents, [event(s, 'witness', 'W1').id])
  assert.ok(s.wetZones.has('Z_CART_W_SPILL'))
  assert.equal(s.actors.get('C1')!.priority, 'P2')
  until(s, 842)
  assert.deepEqual(head.pos, [-6.5, 0, -7.2])
  until(s, 880)
  assert.equal(s.actors.get('C1')!.priority, 'P1')
  assert.equal(s.actors.get('C1')!.heldSlot, null)
  assert.ok(s.actors.get('T1')!.path.includes('N_CART_W'))
  assert.deepEqual(event(s, 'panic_spread', 'T1').parents, [event(s, 'witness', 'W1').id])
  until(s, 1100)
  const chain = ancestors(s, event(s, 'death', 'T1'))
  for (const kind of ['rolling_head', 'witness', 'panic_spread', 'cart_tip', 'wet'])
    assert.ok(chain.some((e) => e.kind === kind))
})

test('Balcony impact preserves launch pose, panics the east lounge and spreads through W2 to T2', () => {
  const s = runManor(routeAPlans, 2051)
  const mayor = s.actors.get('T1')!
  assert.equal(s.railingBroken, true)
  assert.equal(mayor.death!.type, 'fall_smash')
  assert.deepEqual(mayor.death!.pos, [9.2, 4.2, -11])
  assert.deepEqual(mayor.death!.impulse, [-4.4, 1.4, 0])
  assert.equal(s.actors.get('W2')!.priority, 'P1')
  assert.equal(s.actors.get('T2')!.priority, 'P4')
  assert.equal(s.devices.get('CART_E')!.used, false)
  until(s, 2052)
  assert.deepEqual(event(s, 'cart_tip', 'CART_E').parents, [event(s, 'witness', 'W2').id])
  assert.equal(s.wetZones.has('Z_CART_E_SPILL'), false)
  until(s, 2210)
  assert.ok(s.wetZones.has('Z_CART_E_SPILL'))
  assert.deepEqual(event(s, 'panic_spread', 'T2').parents, [event(s, 'witness', 'W2').id])
  assert.ok(s.actors.get('T2')!.path.includes('N_CART_E'))
  until(s, 2400)
  const chain = ancestors(s, event(s, 'death', 'T2'))
  for (const kind of ['witness', 'panic_spread', 'cart_tip', 'fire', 'sprinkler', 'wet'])
    assert.ok(chain.some((e) => e.kind === kind))
  assert.ok(event(s, 'activated', 'MAIN_BREAKER').tick < event(s, 'death', 'T2').tick)
})

test('Height-gated entry ignores the first floor beneath the balcony, even for a matching XZ position', () => {
  const s = new ManorSimulation()
  const a = s.actors.get('P2')!
  s.submit([onEnter('CART_2F_CLEAN', 'P2', 'Z_2F_BALCONY')])
  a.pos = [9.2, 0, -11]
  s.step()
  assert.equal(s.insideZone('P2', 'Z_2F_BALCONY'), false)
  assert.equal(s.queue[0].status, 'waiting')
  a.pos = [9.2, 4.2, -11]
  s.step()
  assert.equal(s.queue[0].due, 2)
})

test('Negative controls for the pin, saw guard and gas ignition, plus positive grill and motorcade hits', () => {
  const pin = runManor([timed('CHANDELIER_DROP', 0)], 60)
  assert.equal(pin.devices.get('CHANDELIER_DROP')!.used, false)
  assert.match(event(pin, 'reject', 'CHANDELIER_DROP').message, /保险销/)
  const saw = runManor([timed('WINE_SPILL', 780)], 1300)
  assert.equal(saw.dead.size, 0)
  assert.equal(saw.events.filter((e) => e.kind === 'bump').length, 1)
  assert.equal(runManor([timed('GAS_VALVE', 0)], 800).dead.size, 0)
  const grill = runManor([timed('GAS_VALVE', 0), timed('GRILL_IGNITE', 18)], 60)
  assert.equal(grill.actors.get('G2')!.death?.type, 'explode')
  assert.equal(event(runManor([timed('GATE_OVERRIDE', 78)], 200), 'death', 'T1').deathType, 'crush')
})

test('Both guard lures prevent casualties, unrelated clicks do not earn S and two casualties earn B', () => {
  const unlured = (plans: typeof routeEPlans) => plans.filter((p) => p.device !== 'GARDEN_ALARM')
  for (const [plans, guard] of [
    [routeCPlans, 'G2'],
    [routeEPlans, 'G1'],
  ] as const) {
    const s = runManor(unlured(plans))
    assert.equal(s.rank, 'A')
    assert.equal(s.casualties, 1)
    assert.ok(s.dead.has(guard))
  }
  const independent = runManor([
    timed('CHANDELIER_PIN', 0),
    timed('GATE_OVERRIDE', 78),
    ...routeBPlans.slice(0, 1),
  ])
  assert.equal(independent.casualties, 0)
  assert.equal(independent.rank, 'A')
  const messy = runManor([timed('GAS_VALVE', 0), timed('GRILL_IGNITE', 18), ...unlured(routeEPlans)])
  assert.equal(messy.casualties, 2)
  assert.equal(messy.rank, 'B')
})

const expected = [
  [
    [2050, 'T1', 'fall_smash'],
    [2381, 'T2', 'electrocute'],
  ],
  [
    [722, 'T2', 'decapitate'],
    [1070, 'T1', 'electrocute'],
  ],
  [
    [3844, 'T1', 'explode'],
    [3844, 'T2', 'explode'],
  ],
  [
    [480, 'T1', 'electrocute'],
    [963, 'T2', 'bisect'],
  ],
  [
    [1306, 'T1', 'crush'],
    [1306, 'T2', 'crush'],
  ],
]
for (const [i, { title, plans }] of openings.entries()) {
  test('Manor S / 0 · ' + title, () => {
    const s = runManor(plans)
    assert.equal(s.rank, 'S')
    assert.equal(s.casualties, 0)
    assert.deepEqual(deathOrder(s), expected[i])
    assert.equal(s.targetsDead, 2)
    assert.equal(s.last, expected[i][1][0])
    for (const [index, e] of s.events.entries()) {
      assert.equal(e.id, index + 1)
      assert.ok(e.parents.every((id) => id > 0 && id < e.id && s.events[id - 1].tick <= e.tick))
    }
    if (i === 2 || i === 4) {
      assert.equal(s.cameraRequests.length, 1)
      assert.equal(s.cameraRequests[0].multi, true)
      assert.deepEqual(s.cameraRequests[0].victims, ['T1', 'T2'])
      assert.equal(event(s, 'death', 'T1').accident, event(s, 'death', 'T2').accident)
    }
    if (i === 2) {
      assert.ok(ancestors(s, event(s, 'death', 'T1')).includes(event(s, 'reroute', 'T1')))
      assert.ok(ancestors(s, event(s, 'death', 'T2')).includes(event(s, 'cigar', 'T2')))
      for (const id of ['T1', 'T2'])
        assert.deepEqual(s.actors.get(id)!.death!.sourcePos, [-16.5, 0, 11.5])
    }
    const snapshot = JSON.stringify([s.next, s.rank, s.events, s.cameraRequests])
    s.step()
    assert.equal(JSON.stringify([s.next, s.rank, s.events, s.cameraRequests]), snapshot)
    if (i === 0 || i === 2) {
      const replay = runManor(s.inputs[0].plans)
      assert.equal(
        JSON.stringify([replay.next, replay.rank, replay.events, replay.cameraRequests]),
        snapshot,
      )
    }
  })
}
