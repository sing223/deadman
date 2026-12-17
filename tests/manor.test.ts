import test from 'node:test'
import assert from 'node:assert/strict'
import { BlockClock, BlockSimulation } from '../src/blockSim.ts'
import { timed, onEnter, onEvent } from '../src/blockPlans.ts'
import { createManorLevel, ManorSimulation, validateManorLevel } from '../src/manorSim.ts'
import {
  openings,
  routeAPlans,
  routeBPlans,
  routeCPlans,
  routeEPlans,
  routeFPlans,
  routeGPlans,
  routeHPlans,
} from '../src/manorPlans.ts'
import { dist3, hasLineOfSight } from '../src/nav.ts'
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
  while (sim.next < 2450) {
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
  until(s, 360)
  assert.equal(s.devices.get('MAIN_BREAKER')!.activeUntil, -1)
  assert.deepEqual([...s.faults], ['GARDEN_POWER'])
  assert.equal(worker.job?.node, 'N_GARDEN_POWER')
  until(s, 1850)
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
  until(s, 2000)
  assert.equal(s.actors.get('G1')!.activity, 'interact')
  until(s, 2400)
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
  const s = runManor([routeBPlans[0], timed('CART_W', 912)], 960)
  assert.equal(s.events.filter((e) => e.kind === 'cart_tip').length, 1)
  assert.equal(s.events.filter((e) => e.kind === 'wet').length, 1)
  assert.equal(s.events.filter((e) => e.kind === 'job' && e.source === 'C1').length, 1)
  assert.ok(event(s, 'cart_tip', 'CART_W').tick < event(s, 'miss', 'CART_W').tick)
})

test('Rolling head clears a sight blocker, W1 tips the west cart, panic interrupts C1 and redirects T1', () => {
  const s = runManor(routeBPlans, 888)
  const head = s.rollingHeads[0]
  const waiter = s.actors.get('W1')!
  assert.deepEqual(head.pos, [-9.5, 0, -11])
  assert.equal(hasLineOfSight(waiter.pos, s.actors.get('T2')!.death!.pos, s.graph.blockers), false)
  assert.equal(waiter.priority, 'P4')
  until(s, 904)
  assert.equal(waiter.priority, 'P1')
  assert.equal(s.devices.get('CART_W')!.used, false)
  until(s, 920)
  assert.ok(s.wetZones.has('Z_CART_W_SPILL'))
  assert.equal(s.actors.get('C1')!.priority, 'P2')
  until(s, 1007)
  assert.deepEqual(head.pos, [-9.2, 0, -7.2])
  assert.equal(s.actors.get('C1')!.priority, 'P1')
  assert.equal(s.actors.get('C1')!.heldSlot, null)
  assert.ok(s.actors.get('T1')!.path.includes('N_CART_W'))
  until(s, 1120)
  const chain = ancestors(s, event(s, 'death', 'T1'))
  for (const kind of ['rolling_head', 'witness', 'panic_spread', 'cart_tip', 'wet'])
    assert.ok(chain.some((e) => e.kind === kind))
})

test('Balcony impact preserves launch pose, panics the east lounge and spreads through W2 to T2', () => {
  const s = runManor(routeAPlans, 2501)
  const mayor = s.actors.get('T1')!
  assert.equal(s.railingBroken, true)
  assert.equal(mayor.death!.type, 'fall_smash')
  assert.deepEqual(mayor.death!.pos, [9.2, 4.2, -11])
  assert.deepEqual(mayor.death!.impulse, [-4.4, 1.4, 0])
  assert.equal(s.actors.get('W2')!.priority, 'P1')
  assert.equal(s.actors.get('T2')!.priority, 'P4')
  assert.equal(s.devices.get('CART_E')!.used, false)
  until(s, 2506)
  assert.deepEqual(event(s, 'cart_tip', 'CART_E').parents, [event(s, 'witness', 'W2').id])
  assert.equal(s.wetZones.has('Z_CART_E_SPILL'), false)
  until(s, 2670)
  assert.ok(s.wetZones.has('Z_CART_E_SPILL'))
  assert.deepEqual(event(s, 'panic_spread', 'T2').parents, [event(s, 'witness', 'W2').id])
  assert.ok(s.actors.get('T2')!.path.includes('N_CART_E'))
  until(s, 2860)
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

test('Fireworks draw both targets to the portico, distract guards and expire after 1500 ticks', () => {
  const s = runManor([timed('FIREWORKS_CONSOLE', 0)], 12)
  assert.equal(s.activePhase, null)
  s.step()
  const phase = event(s, 'phase_start', 'FIREWORKS')
  assert.deepEqual(phase.parents, [event(s, 'activated', 'FIREWORKS_CONSOLE').id])
  for (const id of ['G1', 'G2', 'P5', 'P6', 'P7', 'P9']) {
    assert.equal(s.getEffectiveLosRange(id, 6), 6 * 0.45)
    assert.equal(s.getEffectiveLosRange(id, 4.5), 4.5 * 0.45)
  }
  assert.equal(s.getEffectiveLosRange('C1', 6), 6 * 0.65)
  until(s, 710)
  for (const [id, zone, activity] of [
    ['T2', 'Z_2F_TERRACE', 'lean'],
    ['T1', 'Z_TERRACE_DROP', 'look_up'],
  ] as const) {
    const a = s.actors.get(id)!
    assert.equal(a.activity, activity)
    assert.ok(s.insideZone(id, zone))
    assert.equal(s.getEffectiveSpeed(a, a.def.speed), a.def.speed * 1.15)
    assert.ok(
      s.events.some(
        (e) => e.kind === 'enter' && e.source === id && e.zone === zone && e.parents.includes(phase.id),
      ),
    )
  }
  // T1 must face the SE fireworks pad (+X, +Z), not away into the doorway.
  const mayorYaw = s.actors.get('T1')!.yaw
  assert.ok(Math.sin(mayorYaw) > 0.7 && Math.cos(mayorYaw) > 0.1, `T1 yaw ${mayorYaw}`)
  until(s, 1512)
  assert.equal(event(s, 'phase_end', 'FIREWORKS').tick, phase.tick + 1500)
  assert.equal(s.activePhase, null)
  assert.equal(s.getEffectiveLosRange('G1', 6), 6)
  assert.equal(s.actors.get('T1')!.path.at(-1), 'N_DROP_OFF')
})

test('The terrace rail collapse causes a same-tick impact below and leads one double camera', () => {
  const s = runManor(routeFPlans)
  const launch = event(s, 'effect', 'TERRACE_RAIL')
  const impact = s.events[event(s, 'death', 'T1').accident! - 1]
  assert.ok(s.terraceRailBroken)
  assert.equal(s.railingBroken, false)
  assert.deepEqual(s.actors.get('T2')!.death!.impulse, [0, 1.3, 4.4])
  assert.equal(launch.zone, 'Z_2F_TERRACE')
  assert.equal(impact.zone, 'Z_TERRACE_DROP')
  assert.equal(impact.tick, launch.tick)
  assert.deepEqual(impact.parents, [event(s, 'activated', 'TERRACE_RAIL').id, launch.id])
  assert.equal(s.cameraRequests.length, 1)
  assert.partialDeepStrictEqual(s.cameraRequests[0], {
    victims: ['T2', 'T1'],
    multi: true,
    deathType: 'fall_smash',
    accident: launch.id,
    tick: launch.tick,
  })

  const empty = new ManorSimulation()
  empty.submit([onEnter('TERRACE_RAIL', 'T1', 'Z_TERRACE_DROP')])
  while (!empty.terraceRailBroken && empty.next < 900) empty.step()
  assert.ok(empty.terraceRailBroken && empty.insideZone('T1', 'Z_TERRACE_DROP'))
  assert.equal(empty.dead.size, 0)
})

test('A lone terrace fall is visible from the front plaza', () => {
  const level = createManorLevel()
  delete level.phases!.find((p) => p.id === 'FIREWORKS')!.actors.T1
  const s = new ManorSimulation(level)
  s.submit(routeFPlans)
  until(s, 713)
  assert.deepEqual([...s.dead], ['T2'])
  assert.deepEqual(event(s, 'witness', 'P7').parents, [event(s, 'death', 'T2').id])
})

test('W1 collects champagne, serves the mayor in range and releases the job before his sick detour', () => {
  const s = runManor(routeGPlans, 13)
  const waiter = s.actors.get('W1')!
  const mayor = s.actors.get('T1')!
  const valve = event(s, 'activated', 'EMETIC_VALVE')
  assert.deepEqual(s.champagneTainted, { eventId: valve.id, pickedUp: false, served: false })
  assert.equal(waiter.job?.node, 'N_PREP_CHAMPAGNE')
  assert.equal(waiter.job?.dwellLeft, 30)
  until(s, 718)
  assert.ok(s.champagneTainted.pickedUp && !s.champagneTainted.served)
  assert.deepEqual(waiter.pos, s.graph.nodes.get('N_PREP_CHAMPAGNE')!.pos)
  until(s, 1452)
  const [pickup, serve] = s.events.filter((e) => e.kind === 'champagne_serve')
  assert.equal(serve.source, 'W1')
  assert.deepEqual(serve.affected, ['T1'])
  assert.deepEqual(serve.parents, [pickup.id])
  assert.ok(dist3(waiter.pos, mayor.pos) <= 2.4)
  assert.ok(s.champagneTainted.served)
  assert.equal(waiter.job, undefined)
  assert.equal(waiter.heldSlot, null)
  assert.equal(waiter.priority, 'P4')
  const sick = event(s, 'sick', 'T1')
  assert.deepEqual(sick.parents, [serve.id])
  assert.equal(mayor.condition?.node, 'N_RESTROOM')
  assert.equal(mayor.condition?.dwellLeft, 480)
  assert.equal(mayor.priority, 'P2B')
  until(s, 2090)
  assert.equal(mayor.activity, 'sick')
  assert.ok(s.insideZone('T1', 'Z_RESTROOM'))
  until(s, 2120)
  const chain = ancestors(s, event(s, 'death', 'T1'))
  for (const cause of [valve, pickup, serve, sick, event(s, 'wet', 'RESTROOM_TRAP')])
    assert.ok(chain.includes(cause))
})

test('Restroom isolation lasts through the entire witness window and the trap can catch late arrivals', () => {
  // Leave T2 alive so perception keeps running after the drowning.
  const isolated = runManor(routeGPlans.slice(0, 2), 2600)
  assert.deepEqual(deathOrder(isolated), [[2100, 'T1', 'drown']])
  assert.deepEqual(isolated.actors.get('T1')!.death!.sourcePos, [-20.64, 0.56, -8.8])
  assert.ok(isolated.events.every((e) => e.kind !== 'witness' && e.kind !== 'panic_spread'))
  assert.equal(isolated.wetZones.has('Z_RESTROOM'), false)
  const early = runManor([timed('EMETIC_VALVE', 0), timed('RESTROOM_TRAP', 1920)], 2050)
  assert.ok(early.wetZones.has('Z_RESTROOM'))
  assert.deepEqual(deathOrder(early), [[2028, 'T1', 'drown']])
  const missed = runManor([timed('EMETIC_VALVE', 0), timed('RESTROOM_TRAP', 0)], 2650)
  assert.equal(missed.dead.size, 0)
  assert.equal(missed.actors.get('T1')!.priority, 'P4')
  assert.deepEqual(event(missed, 'condition_done', 'T1').parents, [event(missed, 'sick', 'T1').id])
})

test('An unpowered west cart splash soils nearby routine guests and leaves panicking guests alone', () => {
  const splash = timed('CART_W', 3714)
  const s = runManor([splash], 3727)
  for (const id of ['T1', 'P1']) {
    const a = s.actors.get(id)!
    assert.equal(a.condition?.kind, 'soiled')
    assert.equal(a.condition?.dwellLeft, 360)
    assert.equal(a.path.at(-1), 'N_RESTROOM')
    assert.deepEqual(event(s, 'soiled', id).parents, [event(s, 'cart_tip', 'CART_W').id])
  }
  assert.equal(s.actors.get('P2')!.condition, undefined)
  until(s, 4700)
  assert.equal(s.actors.get('P1')!.priority, 'P4')
  for (const control of [runManor([timed('MAIN_BREAKER', 3690), splash], 3727), runManor(routeBPlans)])
    assert.equal(
      control.events.some((e) => e.kind === 'soiled'),
      false,
    )
})

test('A stage glitch adds exactly 360 ticks once to both present and entering targets', () => {
  const s = runManor([timed('STAGE_CONSOLE', 1302)], 1309)
  const normal = runManor([], 1309)
  const glitch = event(s, 'stage_glitch', 'STAGE_CONSOLE')
  assert.equal(glitch.zone, 'Z_STAGE')
  assert.deepEqual(glitch.parents, [event(s, 'activated', 'STAGE_CONSOLE').id])
  for (const [id, tick] of [
    ['T1', 1308],
    ['T2', 1466],
  ] as const) {
    until(s, tick)
    until(normal, tick)
    const a = s.actors.get(id)!
    assert.equal(a.dwellLeft, normal.actors.get(id)!.dwellLeft + 360)
    assert.equal(a.intentLabel, '灯光故障重拍')
    assert.ok(s.insideZone(id, 'Z_STAGE'))
  }
  const departures = (sim: ManorSimulation) => {
    const times = new Map<string, number>()
    while (sim.next < 2100 && times.size < 2) {
      sim.step()
      for (const id of ['T1', 'T2']) {
        if (!times.has(id) && !sim.insideZone(id, 'Z_STAGE')) times.set(id, sim.last)
      }
    }
    assert.equal(times.size, 2)
    return times
  }
  const delayed = departures(s)
  for (const [id, tick] of departures(normal)) assert.equal(delayed.get(id), tick + 360)
})

test('Fireworks interrupt a retake without carrying the unspent delay into the restored schedule', () => {
  const s = runManor([timed('STAGE_CONSOLE', 1302), timed('FIREWORKS_CONSOLE', 1320)], 1308)
  const mayor = s.actors.get('T1')!
  const routineDwell = mayor.dwellLeft
  until(s, 1332)
  assert.equal(mayor.path.at(-1), 'N_FIREWORK_VIEW')
  until(s, 2832)
  assert.equal(mayor.intentLabel, '红毯致辞')
  assert.equal(mayor.dwellLeft, routineDwell)
})

test('A second alarm replaces both guard jobs with permanent escort schedules and enables a crash hit', () => {
  const alarms = routeHPlans.slice(0, 2)
  const s = runManor(alarms, 726)
  assert.equal(s.alarmCount, 1)
  assert.deepEqual(s.phaseHistory, [])
  s.step()
  assert.equal(s.alarmCount, 2)
  const phase = event(s, 'phase_start', 'VIP_EVAC')
  assert.deepEqual(phase.parents, [s.devices.get('GARDEN_ALARM')!.lastActivatedEventId])
  assert.equal(s.activePhase?.endsAt, Infinity)
  assert.equal(s.getEffectiveLosRange('T1', 6), 6 * 1.15)
  for (const [id, node] of [
    ['G1', 'N_FOUNTAIN_S'],
    ['G2', 'N_CONTROL_DOOR'],
  ]) {
    const guard = s.actors.get(id)!
    assert.equal(guard.priority, 'P2')
    assert.equal(guard.job, undefined)
    assert.equal(guard.heldSlot, null)
    assert.equal(guard.path.at(-1), node)
  }
  for (const id of ['T1', 'T2']) {
    const a = s.actors.get(id)!
    assert.equal(s.getEffectiveSpeed(a, a.def.speed), a.def.speed * 1.25)
    assert.equal(a.path.at(-1), 'N_DROP_OFF')
  }
  const crash = runManor([timed('GARDEN_ALARM', 0), timed('GARDEN_ALARM', 678), timed('GATE_OIL', 1440)])
  assert.deepEqual(deathOrder(crash), [
    [1458, 'T1', 'crush'],
    [1458, 'T2', 'crush'],
  ])
  const entry = crash.events.find(
    (e) => e.kind === 'enter' && e.zone === 'Z_GATE_ROAD' && e.source === 'T2',
  )
  assert.equal(entry?.tick, event(crash, 'crash_block', 'GATE_OIL').tick)
  assert.ok(
    ancestors(crash, event(crash, 'death', 'T2')).includes(event(crash, 'crash_block', 'GATE_OIL')),
  )
  assert.equal(runManor([timed('GATE_OIL', 78)], 200).dead.size, 0)
})

test('Opportunity clues prefer the current phase, restore defaults and hide consumed opportunities', () => {
  const s = new ManorSimulation()
  assert.ok(s.level.clues!.length >= 10)
  for (const c of s.level.clues!) {
    if (!c.phase) assert.equal(s.getOpportunityClue(c.targetType, c.targetId), c.text)
  }
  const original = s.getOpportunityClue('actor', 'T1')
  assert.match(original, /红毯致辞/)
  assert.match(s.getOpportunityClue('actor', 'W1'), /清洗剂/)
  s.submit([timed('FIREWORKS_CONSOLE', 0), timed('EMETIC_VALVE', 0)])
  until(s, 12)
  assert.equal(s.getOpportunityClue('actor', 'T1'), '烟花真漂亮，正上方就是二楼大露台……')
  assert.equal(s.getOpportunityClue('actor', 'W1'), '')
  for (const id of ['FIREWORKS_CONSOLE', 'EMETIC_VALVE'])
    assert.equal(s.getOpportunityClue('device', id), '')
  until(s, 1512)
  assert.equal(s.getOpportunityClue('actor', 'T1'), original)
})

const expected = [
  [
    [2500, 'T1', 'fall_smash'],
    [2842, 'T2', 'electrocute'],
  ],
  [
    [887, 'T2', 'decapitate'],
    [1097, 'T1', 'electrocute'],
  ],
  [
    [4631, 'T1', 'explode'],
    [4631, 'T2', 'explode'],
  ],
  [
    [438, 'T1', 'electrocute'],
    [1127, 'T2', 'bisect'],
  ],
  [
    [1485, 'T1', 'crush'],
    [1485, 'T2', 'crush'],
  ],
  [
    [713, 'T2', 'fall_smash'],
    [713, 'T1', 'crush'],
  ],
  [
    [1127, 'T2', 'bisect'],
    [2100, 'T1', 'drown'],
  ],
  [
    [1493, 'T1', 'crush'],
    [1493, 'T2', 'crush'],
  ],
]
assert.equal(openings.length, expected.length)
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
    if (i === 2 || i === 4 || plans === routeHPlans) {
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
    const replay = runManor(s.inputs[0].plans)
    assert.equal(
      JSON.stringify([replay.next, replay.rank, replay.events, replay.cameraRequests]),
      snapshot,
    )
  })
}

test('All Manor nav edges stay clear of every solid architectural, garden, and furniture obstacle', () => {
  const level = createManorLevel()
  const nodes = new Map(level.nodes.map((n) => [n.id, n.pos]))
  for (const path of [
    ['N_2F_W_SOUTH', 'N_2F_S_CENTER', 'N_2F_E_SOUTH'],
    ['N_2F_S_CENTER', 'N_2F_TERRACE'],
    ['N_ENTRY', 'N_FIREWORK_VIEW', 'N_FOUNTAIN'],
    ['N_EAST_S', 'N_SE_PATH', 'N_FIREWORKS_S', 'N_FIREWORKS'],
    ['N_W_HALL', 'N_RESTROOM_DOOR', 'N_RESTROOM'],
  ]) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]
      const b = path[i]
      assert.ok(
        level.edges.some(({ from, to }) => (from === a && to === b) || (from === b && to === a)),
        `missing edge ${a}->${b}`,
      )
    }
  }
  assert.equal(
    hasLineOfSight(nodes.get('N_2F_TERRACE')!, nodes.get('N_FIREWORK_VIEW')!, level.blockers),
    false,
    'terrace slab must separate the two viewing spots',
  )
  const obs: { name: string; minX: number; maxX: number; minZ: number; maxZ: number; minY: number; maxY: number }[] = []
  const box = (name: string, cx: number, cz: number, w: number, d: number, minY = 0, maxY = 3.8) =>
    obs.push({ name, minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY, maxY })
  for (const b of level.blockers) {
    if (b.id.startsWith('SLAB_')) continue
    obs.push({ name: 'BLK:' + b.id, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, minY: b.minY ?? 0, maxY: b.maxY ?? 8 })
  }
  for (const wall of ['WEST_N', 'WEST_S', 'WEST_UPPER', 'REST_N', 'REST_S', 'REST_W'])
    assert.ok(obs.some((o) => o.name === 'BLK:' + wall), 'missing wall ' + wall)

  const deviceBox = (id: string, w: number, d: number, h: number, offsetX = 0, name = id) => {
    const [x, y, z] = level.devices.find((device) => device.id === id)!.pos
    box(name, x + offsetX, z, w, d, y, y + h)
  }
  deviceBox('FIREWORKS_CONSOLE', 0.64, 1.1, 1.3)
  deviceBox('RESTROOM_TRAP', 2.2, 1, 1.2, 0, 'RESTROOM_VANITY')
  deviceBox('STAGE_CONSOLE', 1.8, 0.9, 1.3)
  box('RESTROOM_TOILET', -20.8, -8.8, 1.2, 0.8, 0, 1)
  for (const x of [24.8, 26.4]) box('FIREWORKS_RACK_' + x, x, 13.8, 1.1, 2.6, 0, 1.5)
  box('KIOSK_RAIL', 20.5, 11, 0.08, 3.8, 0, 1.52)
  for (const x of [-4, -2.98, 2.98, 4]) box('PORTICO_' + x, x, 3.75, 0.82, 0.82, 0, 8)
  for (const s of [-1, 1]) {
    box('TERRACE_COLUMN_' + s, s * 7.3, 5.2, 0.84, 0.84, 0, 3.9)
    for (const x of [16.5, 20.5]) box('KIOSK_POST_' + x + '_' + s, x, 11 + s * 1.9, 0.15, 0.15, 0, 3.04)
    box('PALM_' + s, s * 4.5, 0.65, 0.8, 0.8, 0, 2.5)
    box('ROPE_S_' + s, s * 3.56, -6.1, 0.38, 3.8, 0, 1.2)
    box('ROPE_N_' + s, s * 3.56, -13.25, 0.38, 1.8, 0, 1.2)
    box('CURTAIN_' + s, s * 4.24, -18.5, 3.24, 0.44, 0, 3.8)
    box('UNDER_STAIR_' + s, s * 13.6, -1.35, 2.75, 4.9, 0, 2.7)
    box('2F_STAIR_HOLE_' + s, s * 13.6, -4.0, 2.6, 6.2, 4.15, 5.8)
    for (const x of [5.5, 11.5]) box('2F_STATUE_N_' + s + '_' + x, x * s, -24.1, 0.94, 0.94, 4.2, 7.2)
    box('2F_STATUE_S_' + s, 6 * s, 1.0, 0.94, 0.94, 4.2, 7.2)
    for (const z of [4.8, 17.4]) for (const x of [4.5, 11.8, 21.4, 29.6]) box('LAMP_' + s * x + '_' + z, s * x, z, 0.42, 0.42, 0, 3.5)
    for (const x of [9.6, 18.8, 26.2]) {
      box('ROSE_N_' + s * x, s * x, 3.55, 5.4, 1.5, 0, 1.2)
      box('HEDGE_N_' + s * x, s * x, 2.55, 5.8, 0.78, 0, 1.2)
    }
    box('STATUE_E_' + s, 15.8, 11 + s * 3.4, 0.94, 0.94, 0, 3.2)
    box('ROSE_E_' + s, 18.5, 11 + s * 3.68, 5.4, 1.5, 0, 1.2)
  }
  for (const [x, z] of [[-5.2, -1.2], [5.2, -1.2], [8.6, -17], [-2.2, -23.5], [2.2, -23.5]])
    box('TABLE_' + x + '_' + z, x, z, 1.18, 1.18, 0, 1.5)
  box('EAST_SIDEBOARD', 14.8, -13, 1.1, 4.5, 0, 1.6)
  box('ICE_BENCH', -14.7, -21.2, 1.5, 4.4, 0, 2.2)
  box('PREP_COUNTER', -11, -24.6, 5.4, 1.25, 0, 1.5)
  box('MAIN_BREAKER_CAB', -15.1, -17, 0.72, 1.12, 0, 1.9)
  box('CART_W', -6.8, -7.8, 1.27, 0.8, 0, 1.5)
  box('CART_E', 9.2, -10.2, 1.27, 0.8, 0, 1.5)
  box('CART_2F_CLEAN', 12.4, -11, 1.27, 0.8, 4.2, 5.8)
  box('2F_LINEN', 14.85, -11, 1.1, 3.2, 4.2, 5.8)
  box('FOUNTAIN_VALVE_PUMP', 9.0, 9.05, 1.15, 0.8, 0, 1.4)
  box('GARDEN_POWER_CAB', 11.82, 11, 0.72, 1.12, 0, 1.9)
  for (const [x, w] of [[-9.2, 7.6], [-23.6, 7.6], [9.2, 7.6], [22.4, 8]]) {
    box('ROSE_S_' + x, x, 17.9, w, 1.5, 0, 1.2)
    box('HEDGE_S_' + x, x, 19.1, w + 0.6, 0.78, 0, 1.2)
  }
  for (const [u, z] of [[-5.8, 6.2], [-11.8, 6.2], [-5.2, 14], [-11.8, 14], [10, 17]])
    box('TOPIARY_' + u + '_' + z, u, z, 1.38, 1.38, 0, 2.2)
  for (const x of [-30, -19, -14, -4, 4, 14, 22, 30]) box('GATEPOST_' + x, x, 20.6, 1.2, 1.2, 0, 4.5)
  for (const [x0, x1] of [[-29.4, -19.6], [-13.4, -4.6], [4.6, 29.4]])
    obs.push({ name: 'FENCE_' + x0, minX: x0, maxX: x1, minZ: 20.4, maxZ: 20.8, minY: 0, maxY: 2.6 })
  box('GAS_VALVE', -19, 10.6, 1, 1.5, 0, 1.5)
  box('GRILL', -14.4, 13.8, 1.48, 1, 0, 1.2)
  box('VIP_CAR', -12, 26, 4.6, 1.54, 0, 1.6)
  box('ESCORT_CAR', -9.2, 24.5, 4, 1.54, 0, 1.6)

  // Sweep the full edge with nav's segment/box test. Expand each solid around
  // the eye ray (1.4 m above feet) for a 0.3 m radius, 1.5 m tall pedestrian.
  const solids = obs.map((o) => ({
    id: o.name,
    minX: o.minX - 0.3,
    maxX: o.maxX + 0.3,
    minZ: o.minZ - 0.3,
    maxZ: o.maxZ + 0.3,
    minY: o.minY - (1.5 - 1.4),
    maxY: o.maxY + 1.4,
  }))
  for (const e of level.edges) {
    const a = nodes.get(e.from)!,
      b = nodes.get(e.to)!
    const isStair = e.from.includes('MID') || e.to.includes('MID')
    if (Math.min(a[1], b[1]) < 2.2) {
      const dx = b[0] - a[0]
      const dz = b[2] - a[2]
      const lengthSq = dx * dx + dz * dz
      const t = lengthSq ? Math.max(0, Math.min(1, (-a[0] * dx + (11 - a[2]) * dz) / lengthSq)) : 0
      assert.ok(Math.hypot(a[0] + dx * t, a[2] + dz * t - 11) >= 2.5, `${e.from}->${e.to} clips fountain`)
    }
    for (const o of solids) {
      if (isStair && (o.id.startsWith('UNDER_STAIR') || o.id.startsWith('2F_STAIR_HOLE'))) continue
      assert.ok(hasLineOfSight(a, b, [o], Infinity), `${e.from}->${e.to} clips ${o.id}`)
    }
  }
})

test('Ceiling winch, exterior control room switches and Manor editor baselines validate cleanly', () => {
  const level = createManorLevel()
  const pin = level.devices.find((d) => d.id === 'CHANDELIER_PIN')!
  const drop = level.devices.find((d) => d.id === 'CHANDELIER_DROP')!
  assert.ok(pin.pos[1] > 7 && drop.pos[1] > 7, 'chandelier winch & pin sit on the 2F ceiling truss')
  for (const id of ['FOUNTAIN_VALVE', 'GARDEN_POWER']) {
    const d = level.devices.find((x) => x.id === id)!
    assert.ok(d.pos[0] >= 7.6 && d.pos[0] <= 12.2 && d.pos[2] >= 8.5 && d.pos[2] <= 13.4, id + ' inside control room')
  }
  const s = runManor(routeEPlans)
  const base = s.exportBaseline('Manor Route E')
  assert.equal(base.expected.rank, 'S')
  assert.equal(base.expected.finishTick, 1485)
  assert.equal(base.expected.casualties, 0)
})
