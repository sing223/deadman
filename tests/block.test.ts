import test from 'node:test'
import assert from 'node:assert/strict'
import { BlockClock, BlockSimulation, createBlockLevel, validateBlockLevel } from '../src/blockSim.ts'
import { openings } from '../src/blockPlans.ts'
import { buildNavGraph, findPath, hasLineOfSight } from '../src/nav.ts'
import {
  deathOrder,
  onEnter,
  onEvent,
  routeAPlans,
  routeBPlans,
  runBlock,
  timed,
} from './blockRecord.ts'

test('AT-12 event at tick 120 schedules 0s->121 and 1s->180, delete, expire, cycle check', () => {
  const sim = new BlockSimulation(createBlockLevel())
  // CLAMP prepare=18, so starting at tick 102 emits CLAMP:activated at EXACTLY tick 120!
  sim.submit([
    timed('CLAMP', 102),
    onEvent('CRANE', 'CLAMP', 'activated', 0),
    onEvent('SAW_GUARD', 'CLAMP', 'activated', 60),
    onEvent('HYDRANT', 'CLAMP', 'activated', 120), // will be deleted before firing
  ])

  // Verify self-trigger and mutual cycle rejection without corrupting existing queue
  assert.throws(
    () => sim.submit([...sim.draft(), onEvent('PAINT', 'PAINT', 'activated', 0)]),
    /自触发循环/,
  )
  assert.throws(
    () =>
      sim.submit([
        ...sim.draft(),
        onEvent('PAINT', 'TRAFFIC', 'activated', 0),
        onEvent('TRAFFIC', 'PAINT', 'activated', 0),
      ]),
    /循环事件绑定/,
  )
  assert.equal(sim.queue.length, 4)

  // Delete the 4th order (HYDRANT) before tick 120
  sim.submit(sim.draft().slice(0, 3))
  assert.equal(sim.queue.length, 3)

  while (sim.next <= 200) sim.step()

  const clampAct = sim.events.find((e) => e.kind === 'activated' && e.source === 'CLAMP')
  assert.equal(clampAct?.tick, 120)
  const craneStart = sim.events.find((e) => e.kind === 'start' && e.source === 'CRANE')
  const sawStart = sim.events.find((e) => e.kind === 'start' && e.source === 'SAW_GUARD')
  assert.equal(craneStart?.tick, 121)
  assert.equal(sawStart?.tick, 180)
  assert.equal(sim.events.filter((e) => e.kind === 'schedule' && e.source === 'CRANE').length, 1)
  assert.equal(
    sim.events.some((e) => e.kind === 'start' && e.source === 'HYDRANT'),
    false,
  )

  // Expired event: bind to one-shot CLAMP after it has already been consumed -> rejects with reason
  const sim2 = new BlockSimulation(createBlockLevel())
  sim2.submit([timed('CLAMP', 0)])
  while (sim2.next <= 30) sim2.step()
  sim2.submit([onEvent('PAINT', 'CLAMP', 'activated', 0)])
  sim2.step()
  const rej = sim2.events.find((e) => e.kind === 'reject' && e.source === 'PAINT')
  assert.ok(rej && /已消耗/.test(rej.message))
  assert.equal(sim2.queue.length, 0)
})

test('AT-13 intersection roadblock vs personal perception, job slot release, reporter fallback', () => {
  // 1. Standalone intersection test: public obstacle affects BOTH, personal hazard only informed NPC
  const level = createBlockLevel()
  const graph = buildNavGraph(level.nodes, level.edges, level.blockers)
  const uninformedPath = findPath(graph, 'N_PLAZA_S', 'N_CORNER_E', {
    publicObstacles: new Set(),
    knownHazards: new Set(),
  })
  const informedPath = findPath(graph, 'N_PLAZA_S', 'N_CORNER_E', {
    publicObstacles: new Set(),
    knownHazards: new Set(['Z_CORNER']),
  })
  assert.ok(uninformedPath?.includes('N_CORNER'), 'unaware NPC should take direct path through Z_CORNER')
  assert.ok(
    informedPath && !informedPath.includes('N_CORNER'),
    'aware NPC should detour around Z_CORNER',
  )

  // Public physical obstacle (BARRICADE) forces BOTH unaware and aware NPCs to detour
  const blockedUninformed = findPath(graph, 'N_PLAZA_S', 'N_CORNER_E', {
    publicObstacles: new Set(['BARRICADE']),
    knownHazards: new Set(),
  })
  const blockedInformed = findPath(graph, 'N_PLAZA_S', 'N_CORNER_E', {
    publicObstacles: new Set(['BARRICADE']),
    knownHazards: new Set(['Z_CORNER']),
  })
  assert.ok(blockedUninformed && !blockedUninformed.includes('N_CORNER'))
  assert.ok(blockedInformed && !blockedInformed.includes('N_CORNER'))

  // 2. Job NPC (E1 electrician) interrupted by panic releases POWERBOX_SLOT
  const simJob = new BlockSimulation(createBlockLevel())
  simJob.submit([timed('HYDRANT', 0), timed('POWERBOX', 24)])
  // Advance until E1 picks up POWERBOX_SLOT
  while (simJob.next < 80) simJob.step()
  const elec = simJob.actors.get('E1')!
  assert.equal(elec.priority, 'P2')
  assert.equal(elec.heldSlot, 'POWERBOX_SLOT')
  assert.equal(simJob.slots.get('POWERBOX_SLOT'), 'E1')

  // Move E1 near Z_CORNER with unobstructed LOS and let P3 or T2 die in Z_CORNER so E1 panics
  elec.pos = [3.5, 0, 2.0]
  const t2 = simJob.actors.get('T2')!
  t2.pos = [6.0, 0, 3.5]
  simJob.step()
  assert.ok(simJob.dead.has('T2'))
  assert.equal(elec.priority, 'P1', 'electrician should be interrupted into P1 panic')
  assert.equal(elec.heldSlot, null, 'electrician must release held slot on interruption')
  assert.equal(simJob.slots.has('POWERBOX_SLOT'), false)

  // 3. Reporter (T3) loses follow target T1 -> falls back to N_BUSH
  const simFollow = new BlockSimulation(createBlockLevel())
  // Kill T1 with L1 while T3 is alive, then advance into T3's follow stage
  simFollow.submit([timed('CLAMP', 0), onEnter('CRANE', 'T1', 'Z_GLASS', 18)])
  while (simFollow.next < 1800) simFollow.step()
  assert.ok(simFollow.dead.has('T1'))
  const fallbackEv = simFollow.events.find((e) => e.kind === 'fallback' && e.source === 'T3')
  assert.ok(fallbackEv, 'T3 should log fallback event after T1 dies')
  const t3 = simFollow.actors.get('T3')!
  assert.equal(t3.def.fallbackNode, 'N_BUSH')
  assert.ok(t3.path.includes('N_BUSH') || t3.scheduleIndex !== 3)
})

test('AT-14 L1-L4 positive & negative controls, plus full Route A (S) and Route B replays', () => {
  // L1 positive vs negative
  const l1Pos = runBlock([timed('CLAMP', 0), onEnter('CRANE', 'T1', 'Z_GLASS', 18)], 700)
  assert.ok(l1Pos.dead.has('T1'), 'L1+ should eliminate T1')
  const l1Neg = runBlock([onEnter('CRANE', 'T1', 'Z_GLASS', 18)], 700)
  assert.equal(l1Neg.dead.has('T1'), false, 'L1- without CLAMP must fail')
  assert.ok(
    l1Neg.events.some((e) => e.kind === 'reject' && e.source === 'CRANE' && /卡扣/.test(e.message)),
  )

  // L2 positive vs negative (hydrant-only & powerbox-only)
  const l2Pos = runBlock(
    [onEnter('HYDRANT', 'T2', 'Z_CORNER', 0), onEvent('POWERBOX', 'HYDRANT', 'activated', 12)],
    900,
  )
  assert.ok(l2Pos.dead.has('T2'), 'L2+ should electrocute T2')
  const l2HydOnly = runBlock([onEnter('HYDRANT', 'T2', 'Z_CORNER', 0)], 900)
  assert.equal(l2HydOnly.dead.has('T2'), false, 'L2- hydrant only must not kill T2')
  const l2PowOnly = runBlock([onEnter('POWERBOX', 'T2', 'Z_CORNER', 0)], 900)
  assert.equal(l2PowOnly.dead.has('T2'), false, 'L2- powerbox only must not kill T2')

  // L3 positive vs negative (paint without saw guard)
  const l3Pos = runBlock([timed('SAW_GUARD', 0), timed('PAINT', 150)], 400)
  assert.ok(l3Pos.dead.has('T3'), 'L3+ should bisect T3')
  const l3Neg = runBlock([timed('PAINT', 150)], 400)
  assert.equal(l3Neg.dead.has('T3'), false, 'L3- without SAW_GUARD must not kill T3')
  assert.ok(l3Neg.events.some((e) => e.kind === 'bump' && e.source === 'T3'))

  // L4 positive (unobstructed LOS) vs negative (blocked by office/hoarding wall)
  const level = createBlockLevel()
  const cornerPos = [6.0, 0, 3.5] as [number, number, number]
  assert.equal(
    hasLineOfSight([-11.5, 0, -11.5], cornerPos, level.blockers, 16),
    false,
    'office blocks LOS',
  )
  assert.equal(
    hasLineOfSight([1.5, 0, -1.5], cornerPos, level.blockers, 16),
    true,
    'plaza has clear LOS',
  )

  const l4Neg = new BlockSimulation(createBlockLevel())
  // At tick 0, T1 is at N_OFFICE (-11.5, -11.5) behind wall; place T2 in Z_CORNER and electrocute early
  l4Neg.actors.get('T2')!.pos = [6.0, 0, 3.5]
  l4Neg.submit([timed('HYDRANT', 0), timed('POWERBOX', 18)])
  while (l4Neg.next < 70) l4Neg.step()
  assert.ok(l4Neg.dead.has('T2'))
  assert.equal(
    l4Neg.events.some((e) => e.kind === 'witness' && e.source === 'T1'),
    false,
    'L4- T1 behind wall must not witness T2 death',
  )
  assert.equal(l4Neg.actors.get('T1')!.priority, 'P4')

  const l4Pos = new BlockSimulation(createBlockLevel())
  l4Pos.actors.get('T1')!.pos = [1.5, 0, -1.5]
  l4Pos.actors.get('T2')!.pos = [6.0, 0, 3.5]
  l4Pos.submit([timed('HYDRANT', 0), timed('POWERBOX', 18)])
  while (l4Pos.next < 70) l4Pos.step()
  assert.ok(l4Pos.dead.has('T2'))
  assert.ok(
    l4Pos.events.some((e) => e.kind === 'witness' && e.source === 'T1'),
    'L4+ T1 with clear LOS must witness T2 death',
  )
  assert.equal(l4Pos.actors.get('T1')!.priority, 'P1')

  // Full Route A (T3 -> T1 -> T2, S-rank)
  const simA = runBlock(routeAPlans)
  const orderA = deathOrder(simA)
    .filter((d) => d.target)
    .map((d) => d.actor)
  assert.deepEqual(orderA, ['T3', 'T1', 'T2'], 'Route A target order should be T3 -> T1 -> T2')
  assert.equal(simA.casualties, 0, 'Route A should have 0 non-target casualties')
  assert.equal(simA.rank, 'S', 'Route A should achieve S rank')

  // Full Route B (T2 -> T1 -> T3, L4 witness + T3 fallback)
  const simB = runBlock(routeBPlans, 3000)
  const orderB = deathOrder(simB)
    .filter((d) => d.target)
    .map((d) => d.actor)
  assert.deepEqual(orderB, ['T2', 'T1', 'T3'], 'Route B target order should be T2 -> T1 -> T3')
  assert.ok(
    simB.events.some((e) => e.kind === 'witness' && e.source === 'T1'),
    'Route B must trigger L4 witness',
  )
  assert.ok(
    simB.events.some((e) => e.kind === 'fallback' && e.source === 'T3'),
    'Route B must trigger T3 fallback',
  )
  assert.equal(simB.rank, 'S')
  assert.equal(simB.casualties, 0)
  assert.equal(simB.chainTick, 938)
  assert.equal(simB.events.filter((e) => e.kind === 'chain').length, 1)
  const death = simB.actors.get('T1')!.death!
  assert.equal(death.type, 'crush')
  assert.deepEqual(
    death.parents.map((id) => simB.events[id - 1].source),
    ['TRAFFIC', 'T1'],
  )
  assert.equal(simB.witnessFlight?.tick, 666)
})

test('L4 requires truck contact during escape, no hit at activation or on late/missing light', () => {
  // Same positions, orders and range as B, with a single extra LOS blocker.
  const level = createBlockLevel()
  level.blockers.push({ id: 'SCREEN', minX: 3, maxX: 3.2, minZ: -9, maxZ: 9, maxY: 3.6 })
  const blocked = new BlockSimulation(level)
  blocked.submit(routeBPlans)
  while (blocked.next < 1100) blocked.step()
  assert.equal(blocked.actors.get('T2')!.death?.tick, 582)
  assert.equal(
    blocked.events.some((e) => e.kind === 'witness' && e.source === 'T1'),
    false,
  )
  assert.equal(
    blocked.events.some((e) => e.kind === 'activated' && e.source === 'TRAFFIC'),
    false,
  )
  assert.equal(blocked.dead.has('T1'), false)
  assert.equal(blocked.chainTick, undefined)

  const active = runBlock(routeBPlans, 910)
  assert.ok(active.vehicles.every((v) => v.x < -0.5 || v.x > 3.5))
  assert.ok(active.insideZone('T1', 'Z_ROAD'))
  assert.ok(!active.dead.has('T1'))
  for (const orders of [[], [onEnter('TRAFFIC', 'T1', 'Z_ROAD', 60)]]) {
    const sim = runBlock([...routeBPlans.slice(0, 2), ...orders], 1100)
    assert.ok(sim.events.some((e) => e.kind === 'enter' && e.source === 'T1' && e.zone === 'Z_ROAD'))
    assert.ok(!sim.dead.has('T1'))
    assert.equal(sim.chainTick, undefined)
  }
})

test('AT-15 ranking boundaries (S/A/A/B), unrelated order does not grant S, duplicate hit counted once', () => {
  // Helper: 1-target mini block scenario using real BlockSimulation rules
  function miniLevel(extraPassers: number) {
    const l = createBlockLevel()
    l.actors = [
      {
        id: 'T1',
        name: '目标',
        role: 'foreman',
        target: true,
        speed: 0.01,
        startNode: 'N_ROAD',
        safeNode: 'N_CROSS_S',
        fallbackNode: 'N_ROAD',
        schedule: [{ node: 'N_ROAD', dwell: 500, label: '在斑马线' }],
      },
      ...Array.from({ length: extraPassers }, (_, i) => ({
        id: 'P' + (i + 1),
        name: '路人 ' + (i + 1),
        role: 'passer',
        target: false,
        speed: 0.01,
        startNode: 'N_ROAD',
        safeNode: 'N_CROSS_S',
        fallbackNode: 'N_ROAD',
        schedule: [{ node: 'N_ROAD', dwell: 500, label: '在斑马线' }],
      })),
    ]
    return validateBlockLevel(l)
  }

  // Case 1: 0 casualties WITH valid chain -> S (Route A already verifies this, plus direct L1 test)
  const sCase = new BlockSimulation(miniLevel(0))
  sCase.actors.get('T1')!.pos = [-4, 0, -6] // Z_GLASS
  sCase.submit([timed('CLAMP', 0), timed('CRANE', 24)])
  while (!sCase.rank && sCase.next < 100) sCase.step()
  assert.equal(sCase.rank, 'S')

  // Case 2: 0 casualties WITHOUT chain, even WITH an unrelated device triggered -> A!
  const aNoChain = new BlockSimulation(miniLevel(0))
  aNoChain.submit([timed('CLAMP', 0), timed('TRAFFIC', 0)])
  while (!aNoChain.rank && aNoChain.next < 100) aNoChain.step()
  assert.equal(aNoChain.casualties, 0)
  assert.equal(aNoChain.rank, 'A', 'unrelated CLAMP order must NOT upgrade single-device kill to S')

  // Case 3: 1 casualty -> A (even with chain)
  const aOneCas = new BlockSimulation(miniLevel(1))
  aOneCas.actors.get('T1')!.pos = [-4, 0, -6]
  aOneCas.actors.get('P1')!.pos = [-4, 0, -6]
  aOneCas.submit([timed('CLAMP', 0), timed('CRANE', 24)])
  while (!aOneCas.rank && aOneCas.next < 100) aOneCas.step()
  assert.equal(aOneCas.casualties, 1)
  assert.equal(aOneCas.rank, 'A')

  // Case 4: 2 casualties -> B
  const bTwoCas = new BlockSimulation(miniLevel(2))
  bTwoCas.submit([timed('TRAFFIC', 0)])
  while (!bTwoCas.rank && bTwoCas.next < 100) bTwoCas.step()
  assert.equal(bTwoCas.casualties, 2)
  assert.equal(bTwoCas.rank, 'B')

  // Case 5: Same actor hit by TWO lethal zones simultaneously on same tick -> counted ONCE with all causes
  const dup = createBlockLevel()
  dup.zones.find((z) => z.id === 'Z_ROAD')!.x = -4
  dup.zones.find((z) => z.id === 'Z_ROAD')!.z = -6
  dup.devices.find((d) => d.id === 'TRAFFIC')!.duration = 44 // first contact after 12 steps
  dup.actors = [
    {
      id: 'T1',
      name: '目标',
      role: 'foreman',
      target: true,
      speed: 0.01,
      startNode: 'N_GLASS',
      safeNode: 'N_OFFICE',
      fallbackNode: 'N_GLASS',
      schedule: [{ node: 'N_GLASS', dwell: 500, label: '等待' }],
    },
    {
      id: 'P1',
      name: '路人',
      role: 'passer',
      target: false,
      speed: 0.01,
      startNode: 'N_GLASS',
      safeNode: 'N_OFFICE',
      fallbackNode: 'N_GLASS',
      schedule: [{ node: 'N_GLASS', dwell: 500, label: '等待' }],
    },
  ]
  const simDup = new BlockSimulation(validateBlockLevel(dup))
  // CLAMP (prep 18 -> tick 18), CRANE at tick 24 (prep 24 -> resolves tick 48), TRAFFIC at tick 30 (prep 18 -> resolves tick 48)
  simDup.submit([timed('CLAMP', 0), timed('CRANE', 24), timed('TRAFFIC', 30)])
  while (simDup.next < 48) simDup.step()
  // Align lead truck bumper right behind relocated crossing at tick 48 so TRAFFIC + CRANE strike simultaneously
  simDup.vehicles[0].x = -6.2
  simDup.vehicles[0].speed = 8
  while (!simDup.rank && simDup.next < 100) simDup.step()
  assert.equal(simDup.casualties, 1, 'P1 hit twice in same tick must only count once')
  assert.equal(simDup.events.filter((e) => e.kind === 'death' && e.source === 'P1').length, 1)
  const parents = simDup.actors.get('P1')!.death!.parents.map((id) => simDup.events[id - 1].source)
  assert.ok(parents.includes('TRAFFIC') && parents.includes('CRANE'), 'must preserve all direct causes')
})

test('AT-16 simultaneous multi-target + passer death on final step: 1 camera request, 1 finish, next-step order frozen', () => {
  const l = createBlockLevel()
  l.actors = [
    {
      id: 'T1',
      name: '包工头',
      role: 'foreman',
      target: true,
      speed: 0.01,
      startNode: 'N_GLASS',
      safeNode: 'N_OFFICE',
      fallbackNode: 'N_GLASS',
      schedule: [{ node: 'N_GLASS', dwell: 500, label: '待命' }],
    },
    {
      id: 'T2',
      name: '中介',
      role: 'agent',
      target: true,
      speed: 0.01,
      startNode: 'N_GLASS',
      safeNode: 'N_OFFICE',
      fallbackNode: 'N_GLASS',
      schedule: [{ node: 'N_GLASS', dwell: 500, label: '待命' }],
    },
    {
      id: 'P1',
      name: '路人',
      role: 'passer',
      target: false,
      speed: 0.01,
      startNode: 'N_GLASS',
      safeNode: 'N_OFFICE',
      fallbackNode: 'N_GLASS',
      schedule: [{ node: 'N_GLASS', dwell: 500, label: '待命' }],
    },
  ]
  const sim = new BlockSimulation(validateBlockLevel(l))
  const clock = new BlockClock()
  // CLAMP finishes tick 18; CRANE starts 24 -> resolves tick 48; SAW_GUARD scheduled at tick 49 (t+1!)
  sim.submit([timed('CLAMP', 0), timed('CRANE', 24)])
  sim.step() // tick 0 -> next=1
  sim.submit([...sim.draft(), timed('SAW_GUARD', 48)]) // due = 1 + 48 = 49 (exact t+1!)
  clock.resume(0)
  clock.advance(2000, sim)

  assert.equal(sim.last, 48)
  assert.equal(sim.casualties, 1, 'passer on final step must be counted')
  assert.equal(sim.rank, 'A')
  assert.equal(sim.cameraRequests.length, 1, 'exactly one camera request for simultaneous targets')
  assert.equal(sim.cameraRequests[0].multi, true)
  assert.deepEqual(sim.cameraRequests[0].victims, ['T1', 'T2'])
  assert.equal(sim.events.filter((e) => e.kind === 'finish').length, 1)
  assert.equal(
    sim.events.some((e) => e.kind === 'start' && e.source === 'SAW_GUARD'),
    false,
    'next-step order after victory must NOT execute',
  )
})

test('AT-17 timeline reorder retains due tick, temporary cooldown vs permanent exhaustion', () => {
  const sim = new BlockSimulation(createBlockLevel())
  sim.submit([timed('CLAMP', 60), timed('SAW_GUARD', 60)])
  for (let i = 0; i < 30; i++) sim.step()
  // Reorder the two kept orders at tick 30 -> absolute due tick must stay 60!
  const reversed = sim.draft().reverse()
  sim.submit(reversed)
  assert.deepEqual(
    sim.queue.map((o) => [o.device, o.due]),
    [
      ['SAW_GUARD', 60],
      ['CLAMP', 60],
    ],
  )
  while (sim.next <= 60) sim.step()
  const startsAt60 = sim.events.filter((e) => e.tick === 60 && e.kind === 'start').map((e) => e.source)
  assert.deepEqual(startsAt60, ['SAW_GUARD', 'CLAMP'], 'reordered same-tick execution order respected')

  // Clear draft removes only pending orders
  sim.submit([timed('HYDRANT', 120)])
  sim.submit([])
  assert.equal(sim.queue.length, 0)

  // Temporary cooldown (POWERBOX / TRAFFIC cooling) must NOT trigger lost
  const simCool = new BlockSimulation(createBlockLevel())
  simCool.submit([timed('POWERBOX', 0), timed('TRAFFIC', 0)])
  while (simCool.next <= 60) simCool.step()
  assert.ok(simCool.deviceUnavailable('POWERBOX').includes('冷却中'))
  assert.ok(simCool.deviceUnavailable('TRAFFIC').includes('冷却中'))
  assert.equal(simCool.lost, false, 'temporary cooldown must NOT report lost')

  // Permanent exhaustion: PAINT used and dried (360 ticks) while T3 is alive with no pending event -> lost!
  const simLost = new BlockSimulation(createBlockLevel())
  simLost.submit([timed('PAINT', 0)]) // resolves at tick 18, dries at tick 379; T3 arrives at ~248 without saw guard -> bumps safely!
  while (simLost.next <= 385) simLost.step()
  assert.equal(simLost.dead.has('T3'), false)
  assert.equal(simLost.paintExpired, true)
  assert.equal(simLost.lost, true, 'permanent exhaustion of T3 opportunity must report lost')
})

test('M2 four openings combine two T1 causes with two T3 routes', () => {
  const signatures = openings.map(({ plans }) => {
    const sim = runBlock(plans)
    assert.equal(sim.rank, 'S')
    assert.equal(sim.casualties, 0)
    const fallback = sim.events.some((e) => e.source === 'T3' && e.kind === 'fallback')
    return [sim.actors.get('T1')!.death!.type, fallback, sim.last]
  })
  assert.deepEqual(signatures, [
    ['pipe_crush', false, 523],
    ['crush', true, 2525],
    ['crush', false, 945],
    ['pipe_crush', true, 2278],
  ])
})
