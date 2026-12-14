import test from 'node:test'
import assert from 'node:assert/strict'
import { BlockSimulation, createBlockLevel, validateBlockLevel } from '../src/blockSim.ts'
import { dailySeed, diagnoseBlockLevel, instantiateTemplate, resolvePropSlots } from '../src/primitives.ts'
import { routeAPlans, timed } from '../src/blockPlans.ts'

test('Physics Primitive 1: rolling barrel crushes NPC and triggers secondary chain device', () => {
  const level = createBlockLevel()
  level.primitives = [
    instantiateTemplate('barrel', {
      id: 'T_ROLL',
      pos: [1.5, 0, -1.5],
      lureNode: 'N_PLAZA_MID',
      dir: [1, 0],
    }),
    instantiateTemplate('flowerpot', {
      id: 'T_TARGET_PROP',
      pos: [4.5, 0, -1.5],
      lureNode: 'N_PLAZA_MID',
    }),
  ]
  const sim = new BlockSimulation(level)
  // Place P1 directly in the barrel's rolling path
  sim.actors.get('P1')!.pos = [3.0, 0, -1.5]
  sim.submit([timed('PROP_T_ROLL', 0)])
  while (sim.next < 90) sim.step()

  assert.ok(sim.dead.has('P1'), 'rolling barrel must crush NPC in path')
  assert.ok(
    sim.events.some((e) => e.kind === 'chain' && e.source === 'PROP_T_ROLL'),
    'rolling barrel must chain-trigger secondary device on contact',
  )
  assert.ok(sim.devices.get('PROP_T_TARGET_PROP')!.used, 'secondary chained prop should activate')
})

test('Physics Primitive 2: oil + fire -> delayed spread -> sprinkler wet, and cryo ice brittle shatter', () => {
  const level = createBlockLevel()
  level.primitives = [
    instantiateTemplate('oil_drum', { id: 'OIL1', pos: [6.0, 0, 3.5], lureNode: 'N_CORNER' }),
    instantiateTemplate('cryo_tank', { id: 'CRYO1', pos: [-9.0, 0, -6.0], lureNode: 'N_SITE_W' }),
  ]
  const sim = new BlockSimulation(level)
  // Activate oil at Z_CORNER, then spark with POWERBOX -> ignites oil -> triggers sprinkler -> turns wet!
  sim.submit([timed('PROP_OIL1', 0), timed('POWERBOX', 18), timed('PROP_CRYO1', 0)])
  while (sim.next < 120) sim.step()

  assert.ok(
    sim.events.some((e) => e.kind === 'ignite'),
    'POWERBOX spark overlapping oil patch must ignite oil',
  )
  assert.ok(
    sim.events.some((e) => e.kind === 'sprinkler'),
    'burning oil must trigger smoke sprinkler into conductive wet surface',
  )
  assert.equal(sim.waterActive, true, 'sprinkler over Z_CORNER must make Z_CORNER wet/conductive')

  // Brittle shatter test: place NPC inside cryo ice patch facing adjacent blocker wall
  const p2 = sim.actors.get('P2')!
  p2.pos = [-8.4, 0, -6.0]
  p2.yaw = -Math.PI / 2 // facing WALL_HOARDING (-9.2..-8.2)
  sim.step()
  assert.ok(sim.events.some((e) => e.kind === 'brittle' && e.source === 'P2'))
  assert.ok(sim.dead.has('P2'), 'brittle NPC sliding into wall must shatter')
})

test('Physics Primitive 3: domino collapse crushes victim, closes nav edge for A*, and chains next domino', () => {
  const level = createBlockLevel()
  const d1 = instantiateTemplate('domino_shelf', {
    id: 'D1',
    pos: [2.2, 0, 3.5],
    lureNode: 'N_PLAZA_S',
    dir: [1, 0],
    obstacleId: 'BARRICADE',
  })
  const d2 = instantiateTemplate('domino_shelf', {
    id: 'D2',
    pos: [4.6, 0, 3.5],
    lureNode: 'N_CORNER',
    dir: [1, 0],
    obstacleId: 'OBS_D2',
  })
  d1.domino!.nextDominoId = d2.id
  level.primitives = [d1, d2]

  const sim = new BlockSimulation(level)
  sim.actors.get('P3')!.pos = [d1.domino!.fallX, 0, d1.domino!.fallZ]
  sim.submit([timed(d1.id, 0)])
  while (sim.next < 70) sim.step()

  assert.ok(sim.dead.has('P3'), 'domino collapse must crush NPC in fall zone')
  assert.ok(sim.publicObstacles.has('BARRICADE'), 'domino collapse must close dynamic roadblock edge')
  assert.equal(sim.dominoes.get(d2.id)!.fallen, true, 'domino 1 must chain-collapse domino 2')
})

test('Physics Primitive 4: non-lethal noise distraction pulls nearby target into P3 investigate', () => {
  const level = createBlockLevel()
  level.primitives = [
    instantiateTemplate('flowerpot', {
      id: 'POT1',
      pos: [7.0, 0, -4.5],
      lureNode: 'N_PLAZA_MID',
    }),
  ]
  const sim = new BlockSimulation(level)
  sim.submit([timed('PROP_POT1', 0)])
  while (sim.next < 20) sim.step()

  const t2 = sim.actors.get('T2')!
  assert.equal(sim.dead.has('T2'), false, 'noise distraction must be non-lethal')
  assert.equal(t2.priority, 'P3', 'nearby target T2 must enter P3 Investigate state')
  assert.ok(sim.events.some((e) => e.kind === 'noise' && e.source === 'PROP_POT1'))
  assert.ok(sim.events.some((e) => e.kind === 'investigate' && e.source === 'T2'))
})

test('Seeded Prop Slots: standard keeps baseline untouched, chaos is deterministic & backbone stays S-solvable', () => {
  const level = createBlockLevel()
  assert.equal(resolvePropSlots(level.propSlots, 1, 'standard').length, 0)

  const a = resolvePropSlots(level.propSlots, 20261213, 'chaos')
  const b = resolvePropSlots(level.propSlots, 20261213, 'chaos')
  const c = resolvePropSlots(level.propSlots, 99999, 'chaos')
  assert.equal(a.length, level.propSlots!.length)
  assert.deepEqual(a, b, 'same seed must resolve identical bonus props')
  assert.notDeepEqual(
    a.map((p) => p.name),
    c.map((p) => p.name),
    'different seeds should vary bonus props',
  )
  assert.ok(dailySeed(new Date(2026, 11, 13)) === 20261213)

  // Backbone Route A remains S-rank solvable even in chaos mode with bonus props present!
  const chaosSim = new BlockSimulation(createBlockLevel(), { seed: 42, mode: 'chaos' })
  assert.ok(chaosSim.primitiveDefs.length > 0)
  chaosSim.submit(routeAPlans)
  while (!chaosSim.rank && chaosSim.next < 900) chaosSim.step()
  assert.equal(chaosSim.rank, 'S')
  assert.equal(chaosSim.casualties, 0)

  // Exported baseline reproduces identically!
  const baseline = chaosSim.exportBaseline('Chaos Route A')
  assert.equal(baseline.seed, 42)
  assert.equal(baseline.mode, 'chaos')
  assert.equal(baseline.expected.rank, 'S')
  const replay = new BlockSimulation(createBlockLevel(), { seed: baseline.seed, mode: baseline.mode })
  for (const cmd of baseline.commands) replay.submit(cmd.plans as any)
  while (!replay.rank && replay.next < 900) replay.step()
  assert.equal(replay.last, baseline.expected.finishTick)
  assert.equal(replay.rank, baseline.expected.rank)
})

test('Live Schema Validator detects dangling refs, cycles, and isolated nodes, and clean level passes', () => {
  const clean = createBlockLevel()
  assert.equal(
    diagnoseBlockLevel(clean).filter((i) => i.severity === 'error').length,
    0,
    'default block.json must have 0 schema errors',
  )

  const broken = createBlockLevel()
  // 1. Isolated node
  broken.nodes.push({ id: 'N_ISOLATED', pos: [0, 0, 0] })
  // 2. Dangling edge
  broken.edges.push({ from: 'N_OFFICE', to: 'N_MISSING' })
  // 3. Dangling link
  broken.links.push({ from: 'CLAMP', to: 'NO_SUCH_DEVICE', label: 'bad' })
  // 4. Dependency cycle (CLAMP requires CRANE while CRANE requires CLAMP)
  broken.devices.find((d) => d.id === 'CLAMP')!.requires = 'CRANE'

  const issues = diagnoseBlockLevel(broken)
  assert.ok(issues.some((i) => i.code === 'isolated' && i.target === 'N_ISOLATED'))
  assert.ok(issues.some((i) => i.code === 'dangling' && i.target === 'N_OFFICE->N_MISSING'))
  assert.ok(issues.some((i) => i.code === 'dangling' && i.target === 'CLAMP->NO_SUCH_DEVICE'))
  assert.ok(issues.some((i) => i.code === 'cycle'))

  // JSON round-trip export/import preserves validity
  const roundTrip = validateBlockLevel(JSON.parse(JSON.stringify(clean)))
  assert.equal(roundTrip.level, clean.level)
  assert.equal(roundTrip.propSlots?.length, clean.propSlots?.length)
})

test('Diverse VOX archetypes parse cleanly and non-target NPCs receive seeded random models', async () => {
  const { readFileSync } = await import('node:fs')
  const { parseVox } = await import('../src/voxel.ts')
  const { prototype } = await import('../src/rig.ts')
  for (const name of ['office', 'delivery', 'police', 'woman']) {
    const chunks = parseVox(Uint8Array.from(readFileSync('src/' + name + '.vox')).buffer)
    assert.equal(chunks.length, 9, `${name}.vox must have 9 articulated parts`)
    const proto = prototype(chunks)
    assert.equal(proto.length, 9)
  }

  const sim1 = new BlockSimulation(createBlockLevel(), { seed: 1, mode: 'standard' })
  const sim1Copy = new BlockSimulation(createBlockLevel(), { seed: 1, mode: 'standard' })
  const sim99 = new BlockSimulation(createBlockLevel(), { seed: 99, mode: 'chaos' })

  // Targets keep fixed models
  assert.equal(sim1.actors.get('T1')!.modelType, 'foreman')
  assert.equal(sim1.actors.get('T2')!.modelType, 'office')
  assert.equal(sim1.actors.get('T3')!.modelType, 'passer')

  // Non-target NPCs deterministically include all 4 new archetypes
  const nonTargets1 = sim1.actorList.filter((a) => !a.def.target).map((a) => a.modelType)
  const nonTargets1Copy = sim1Copy.actorList.filter((a) => !a.def.target).map((a) => a.modelType)
  const nonTargets99 = sim99.actorList.filter((a) => !a.def.target).map((a) => a.modelType)
  assert.deepEqual(nonTargets1, nonTargets1Copy, 'same seed must reproduce exact NPC model assignments')
  assert.notDeepEqual(nonTargets1, nonTargets99, 'different seeds should shuffle non-target NPC models')
  for (const arch of ['office', 'delivery', 'police', 'woman'] as const) {
    assert.ok(nonTargets1.includes(arch), `non-target crowd must include archetype ${arch}`)
  }
})

test('Widened road continuous traffic obeys red/green signals and yields normally, surges on override', () => {
  const sim = new BlockSimulation(createBlockLevel())
  assert.equal(sim.level.zones.find((z) => z.id === 'Z_ROAD')!.d, 6.0)
  assert.equal(sim.vehicles.length, 3)

  const startPositions = sim.vehicles.map((v) => v.x)
  let sawGreen = false
  let sawRed = false
  let sawStoppedOnRed = false
  for (let i = 0; i < 600; i++) {
    sim.step()
    if (sim.trafficLightPhase === 'green') sawGreen = true
    if (sim.trafficLightPhase === 'red') {
      sawRed = true
      if (sim.vehicles.some((v) => v.stopped)) sawStoppedOnRed = true
    }
  }
  assert.ok(sawGreen && sawRed, 'traffic signal must cycle between green and red')
  assert.ok(sawStoppedOnRed, 'at least one vehicle must stop cleanly at red light')
  assert.ok(
    sim.vehicles.some((v, idx) => Math.abs(v.x - startPositions[idx]) > 2),
    'vehicles must move continuously along the road',
  )
  assert.equal(sim.dead.size, 0, 'normal rule-obeying traffic must cause 0 accidental deaths')
})
