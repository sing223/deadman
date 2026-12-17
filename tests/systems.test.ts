import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ, SimulationCore, validateLevel } from '../src/simCore.ts'
import type { ActorDef, GameLevel, Vec3 } from '../src/simInterface.ts'

function makeLevel(): GameLevel {
  const guest: ActorDef = {
    id: 'guest',
    name: '来宾',
    role: 'guest',
    target: true,
    speed: HZ, // One unit per tick
    startNode: 'hall',
    safeNode: 'gate',
    fallbackNode: 'hall',
    sickNode: 'sink',
    soiledNode: 'closet',
    schedule: [
      { node: 'hall', dwell: 1, label: 'Wait', slot: 'seat' },
      { node: 'gate', dwell: 8, label: 'Leave' },
    ],
  }
  return {
    format: 2,
    level: 'test',
    name: 'Test',
    revision: 1,
    rules: 1,
    seed: 1,
    bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 },
    zones: [{ id: 'room', name: 'Room', x: 0, z: 0, w: 10, d: 10 }],
    blockers: [],
    nodes: [
      { id: 'hall', pos: [0, 0, 0] },
      { id: 'gate', pos: [0, 0, -2] },
      { id: 'sink', pos: [2, 0, 0] },
      { id: 'closet', pos: [-2, 0, 0] },
      { id: 'stage', pos: [0, 0, 4] },
    ],
    edges: ['gate', 'sink', 'closet', 'stage'].map((to) => ({ from: 'hall', to, obstacleId: to })),
    actors: [
      guest,
      { ...guest, id: 'host', target: false, startNode: 'gate', schedule: [guest.schedule[1]] },
    ],
    devices: [
      {
        id: 'bell',
        name: 'Bell',
        zone: 'room',
        pos: [0, 0, 0],
        prepare: 0,
        consumable: true,
        cooldown: 0,
        description: '',
      },
    ],
    links: [],
    phases: [
      {
        id: 'SHOW',
        name: 'Show',
        description: 'Watch the show',
        duration: 4,
        losScale: 0.5,
        actors: {
          guest: {
            losScale: 0.25,
            speedScale: 2,
            label: 'Hurry',
            schedule: [
              { node: 'stage', dwell: 2, activity: 'look_up', label: 'Watch' },
              { node: 'hall', dwell: 6, label: 'Return' },
            ],
          },
        },
      },
      {
        id: 'EVAC',
        name: 'Evacuation',
        description: '',
        duration: 0,
        actors: {
          guest: {
            priority: 'P2',
            interruptCondition: true,
            schedule: [{ node: 'gate', dwell: 5, label: 'Evacuate' }],
          },
        },
      },
    ],
  }
}

// Exercise the shared hooks without relying on either level's tick loop.
class TestSimulation extends SimulationCore<'passer'> {
  vehicles = []
  get lost() {
    return false
  }
  readonly cue = this.log('cue', 'host', 'Signal')

  constructor(level = makeLevel()) {
    super(validateLevel(level), {})
    for (const actor of level.actors) this.addActor(actor, 'passer')
  }

  finishJob(actorId: string) {
    const a = this.actors.get(actorId)!
    this.releaseSlot(actorId)
    a.job = undefined
    a.priority = 'P4'
    this.resumeRoutine(a)
  }

  step(phase?: string) {
    const start = this.events.length
    this.stepPhase()
    this.startDueOrders()
    for (const d of this.devices.values()) if (d.preparingUntil === this.next) this.completeOrder(d)
    if (phase) this.triggerPhase(phase, this.cue)
    for (const a of this.actorList) {
      const before: Vec3 = [...a.pos]
      const arrived = this.advanceAlongPath(a, this.getEffectiveSpeed(a, a.def.speed))
      if (!this.stepCondition(a, arrived) && arrived && --a.dwellLeft <= 0) this.advanceSchedule(a)
      this.updateMotion(a, before)
    }
    this.scheduleConditions(start)
    this.next++
  }
}

for (const [kind, dest, label] of [
  ['sick', 'sink', '腹痛寻找洗手间'],
  ['soiled', 'closet', '清理衣物污渍'],
] as const) {
  test(`P2B ${kind} interrupts a routine or investigation, dwells only on arrival and resumes`, () => {
    const sim = new TestSimulation()
    const a = sim.actors.get('guest')!
    if (kind === 'sick') {
      a.priority = 'P3'
      a.investigate = { node: 'stage', dwellLeft: 9, arrived: false, clueId: sim.cue }
    }
    const ev = sim.applyCondition('guest', kind, sim.cue, { dwell: 2 })
    assert.ok(ev)
    assert.equal(a.priority, 'P2B')
    assert.equal(a.investigate, undefined)
    assert.equal(a.heldSlot, null)
    assert.equal(sim.slots.has('seat'), false)
    assert.equal(a.intentLabel, label)
    assert.equal(a.rerouteReason, label)
    assert.equal(a.path.at(-1), dest)
    assert.deepEqual(a.condition, {
      kind,
      node: dest,
      dwellLeft: 2,
      arrived: false,
      causeEventId: ev,
      label,
    })
    assert.partialDeepStrictEqual(sim.events.at(-1), {
      id: ev,
      kind,
      source: 'guest',
      affected: ['guest'],
      parents: [sim.cue],
    })
    sim.step()
    assert.equal(a.activity, 'walk')
    assert.equal(a.condition.dwellLeft, 2)
    sim.step()
    assert.deepEqual(a.pos, sim.graph.nodes.get(dest)!.pos)
    assert.equal(a.condition.arrived, true)
    assert.equal(a.condition.dwellLeft, 1)
    assert.equal(a.activity, kind)
    sim.step()
    assert.partialDeepStrictEqual(sim.events.at(-1), {
      kind: 'condition_done',
      source: 'guest',
      parents: [ev],
    })
    assert.equal(a.condition, undefined)
    assert.equal(a.priority, 'P4')
    assert.equal(a.rerouteReason, '')
    assert.equal(a.intentLabel, 'Wait')
    assert.equal(a.path.at(-1), 'hall')
    assert.equal(a.dwellLeft, 1)
  })
}

test('Higher priorities, slipping and invalid destinations reject conditions without side effects', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  assert.equal(sim.applyCondition('missing', 'sick', sim.cue), null)
  for (const priority of ['P0', 'P1', 'P2'] as const) {
    a.priority = priority
    assert.equal(sim.applyCondition('guest', 'sick', sim.cue), null)
    assert.equal(a.priority, priority)
  }
  a.priority = 'P4'
  a.job = { node: 'hall', slot: 'seat', dwellLeft: 4, arrived: true, causeEventId: sim.cue }
  assert.equal(sim.applyCondition('guest', 'soiled', sim.cue), null)
  a.job = undefined
  a.slip = { from: a.pos, to: [1, 0, 0], progress: 0, duration: 5, causeEventId: sim.cue }
  assert.equal(sim.applyCondition('guest', 'soiled', sim.cue), null)
  a.slip = undefined
  sim.publicObstacles.add('sink')
  assert.equal(sim.applyCondition('guest', 'sick', sim.cue), null)
  assert.equal(sim.applyCondition('guest', 'sick', sim.cue, { node: 'unknown' }), null)
  assert.equal(a.condition, undefined)
  assert.deepEqual(a.path, ['hall'])
  assert.equal(sim.slots.get('seat'), 'guest')
  assert.equal(sim.events.length, 1)
})

test('A condition accepts a custom node and label and falls back to the safe node and 300 ticks', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  a.def.sickNode = undefined
  sim.applyCondition('guest', 'sick', sim.cue)
  assert.equal(a.path.at(-1), 'gate')
  assert.equal(a.condition?.dwellLeft, 300)
  sim.applyCondition('guest', 'soiled', sim.cue, { node: 'stage', label: 'Change' })
  assert.equal(a.path.at(-1), 'stage')
  assert.equal(a.intentLabel, 'Change')
  assert.equal(a.rerouteReason, 'Change')
})

test('A phase changes sight, speed, routes and activities, then restores the interrupted stop', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  sim.step()
  assert.equal(a.scheduleIndex, 1)
  a.dwellLeft = 7
  const ev = sim.triggerPhase('SHOW', sim.cue)
  assert.ok(ev)
  assert.partialDeepStrictEqual(sim.events.at(-1), {
    id: ev,
    kind: 'phase_start',
    source: 'SHOW',
    parents: [sim.cue],
  })
  assert.deepEqual(sim.activePhase, {
    id: 'SHOW',
    name: 'Show',
    description: 'Watch the show',
    startedAt: 1,
    endsAt: 5,
    causeEventId: ev,
  })
  assert.equal(sim.getPhaseCause('guest'), ev)
  assert.equal(sim.getPhaseCause('host'), undefined)
  assert.equal(sim.getEffectiveLosRange('guest', 20), 5)
  assert.equal(sim.getEffectiveLosRange('host', 20), 10)
  assert.equal(sim.getEffectiveSpeed(a, 3), 6)
  assert.equal(sim.getEffectiveSpeed(sim.actors.get('host')!, 3), 3)
  assert.equal(a.heldSlot, null)
  assert.equal(a.intentLabel, 'Hurry')
  assert.equal(a.rerouteReason, 'Show')
  assert.equal(a.path.at(-1), 'stage')
  sim.step()
  assert.deepEqual(a.pos, [0, 0, 2])
  sim.step()
  assert.equal(a.activity, 'look_up')
  sim.step()
  assert.equal(a.intentLabel, 'Return')
  assert.equal(a.path.at(-1), 'hall')
  sim.step()
  assert.equal(sim.activePhase.id, 'SHOW')
  sim.step()
  assert.partialDeepStrictEqual(sim.events.at(-1), {
    kind: 'phase_end',
    source: 'SHOW',
    tick: 5,
    parents: [ev],
  })
  assert.equal(sim.activePhase, null)
  assert.equal(sim.getPhaseCause('guest'), undefined)
  assert.equal(sim.getEffectiveLosRange('guest', 20), 20)
  assert.equal(sim.getEffectiveSpeed(a, 3), 3)
  assert.equal(sim.getActiveSchedule(a), a.def.schedule)
  assert.equal(a.scheduleIndex, 1)
  assert.equal(a.dwellLeft, 7)
  assert.equal(a.intentLabel, 'Leave')
  assert.equal(a.path.at(-1), 'gate')
})

test('Preemption ends a permanent phase before starting its replacement and retains the original routine', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  sim.step()
  const first = sim.triggerPhase('EVAC', sim.cue)
  assert.equal(sim.activePhase?.endsAt, Infinity)
  assert.equal(a.priority, 'P2')
  assert.equal(sim.triggerPhase('missing', sim.cue), null)
  assert.equal(sim.getPhaseCause('guest'), first)
  const second = sim.triggerPhase('SHOW', sim.cue)
  assert.equal(sim.getPhaseCause('guest'), second)
  assert.equal(a.priority, 'P4')
  assert.deepEqual(sim.phaseHistory, ['EVAC', 'SHOW'])
  assert.deepEqual(
    sim.events.slice(1).map((e) => [e.kind, e.source]),
    [
      ['phase_start', 'EVAC'],
      ['phase_end', 'EVAC'],
      ['phase_start', 'SHOW'],
    ],
  )
  for (let tick = 0; tick <= 4; tick++) sim.step()
  assert.equal(a.scheduleIndex, 1)
  assert.equal(a.dwellLeft, 8)
  assert.equal(a.intentLabel, 'Leave')
})

test('Only an explicit phase interruption can replace an active condition', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  sim.applyCondition('guest', 'sick', sim.cue)
  sim.triggerPhase('SHOW', sim.cue)
  assert.equal(a.priority, 'P2B')
  assert.equal(a.path.at(-1), 'sink')
  assert.equal(sim.getPhaseCause('guest'), undefined)
  sim.triggerPhase('EVAC', sim.cue)
  assert.equal(a.priority, 'P2')
  assert.equal(a.condition, undefined)
  assert.equal(a.path.at(-1), 'gate')
})

test('A condition resumes the active schedule even when the phase ends during recovery', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  sim.triggerPhase('SHOW', sim.cue)
  sim.applyCondition('guest', 'sick', sim.cue, { dwell: 1 })
  sim.step()
  assert.equal(a.intentLabel, 'Watch')
  assert.equal(a.path.at(-1), 'stage')

  sim.applyCondition('guest', 'soiled', sim.cue, { dwell: 5 })
  while (sim.next <= 4) sim.step()
  assert.equal(sim.activePhase, null)
  assert.equal(a.priority, 'P2B')
  assert.equal(a.activity, 'soiled')
  assert.equal(a.path.at(-1), 'closet')
  sim.step()
  sim.step()
  assert.equal(a.priority, 'P4')
  assert.equal(a.path.at(-1), 'hall')
  assert.equal(a.intentLabel, 'Wait')
})

test('Phase schedules skip dead, panicking and slipping actors', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  for (const priority of ['P0', 'P1'] as const) {
    a.priority = priority
    sim.triggerPhase('SHOW', sim.cue)
    assert.equal(sim.getPhaseCause('guest'), undefined)
  }
  a.priority = 'P4'
  a.slip = { from: a.pos, to: [1, 0, 0], progress: 0, duration: 5, causeEventId: sim.cue }
  sim.triggerPhase('SHOW', sim.cue)
  assert.equal(sim.getPhaseCause('guest'), undefined)
})

test('A P2 job keeps its slot, then resumes at the first stop of a shorter phase schedule', () => {
  const level = makeLevel()
  level.phases![0].actors.guest.schedule!.pop()
  const sim = new TestSimulation(level)
  const a = sim.actors.get('guest')!
  a.scheduleIndex = 1
  a.dwellLeft = 7
  a.priority = 'P2'
  a.job = { node: 'hall', slot: 'seat', dwellLeft: 4, arrived: true, causeEventId: sim.cue }
  const ev = sim.triggerPhase('SHOW', sim.cue)
  assert.equal(sim.getPhaseCause('guest'), ev)
  assert.equal(sim.slots.get('seat'), 'guest')
  assert.equal(a.priority, 'P2')
  assert.deepEqual(a.path, ['hall'])
  sim.finishJob('guest')
  assert.equal(a.scheduleIndex, 0)
  assert.equal(a.dwellLeft, 2)
  assert.equal(a.path.at(-1), 'stage')
  for (let tick = 0; tick <= 4; tick++) sim.step()
  assert.equal(a.scheduleIndex, 1)
  assert.equal(a.dwellLeft, 7)
  assert.equal(a.path.at(-1), 'gate')
})

test('A P2 phase override releases the old job slot and takes over the route', () => {
  const sim = new TestSimulation()
  const a = sim.actors.get('guest')!
  a.priority = 'P2'
  a.job = { node: 'hall', slot: 'seat', dwellLeft: 4, arrived: true, causeEventId: sim.cue }
  sim.triggerPhase('EVAC', sim.cue)
  assert.equal(sim.slots.has('seat'), false)
  assert.equal(a.job, undefined)
  assert.equal(a.priority, 'P2')
  assert.equal(a.path.at(-1), 'gate')
  assert.equal(a.intentLabel, 'Evacuate')
})

test('A phase_start event schedules a zero-delay order for the next tick with the right cause', () => {
  const sim = new TestSimulation()
  sim.submit([
    { device: 'bell', delay: 0, trigger: { kind: 'event', source: 'SHOW', event: 'phase_start' } },
  ])
  sim.step('SHOW')
  const ev = sim.activePhase!.causeEventId
  assert.partialDeepStrictEqual(sim.queue[0], { status: 'scheduled', due: 1, cause: ev })
  sim.step()
  assert.partialDeepStrictEqual(sim.events.at(-1), {
    kind: 'start',
    source: 'bell',
    tick: 1,
    parents: [ev],
  })
  assert.equal(sim.devices.get('bell')!.used, true)
})

test('Level validation rejects empty or repeated phase IDs and dangling override references', () => {
  const level = makeLevel()
  const [show, evac] = level.phases!
  for (const id of ['', evac.id]) {
    show.id = id
    assert.throws(() => validateLevel(level), /phase/i)
  }
  show.id = 'SHOW'
  show.actors.missing = {}
  assert.throws(() => validateLevel(level), /missing/)
  delete show.actors.missing
  show.actors.guest.schedule![0].node = 'unknown'
  assert.throws(() => validateLevel(level), /unknown/)
})

test('Clues prefer a matching phase, fall back to eligible defaults and disappear on consumption', () => {
  const level = makeLevel()
  level.clues = [
    { id: 'base', targetType: 'actor', targetId: 'guest', text: 'Waiting' },
    {
      id: 'show',
      targetType: 'actor',
      targetId: 'guest',
      text: 'Watching',
      phase: 'SHOW',
      requiresNotUsed: 'bell',
    },
    { id: 'ring', targetType: 'device', targetId: 'bell', text: 'Ring it', requiresNotUsed: 'bell' },
  ]
  const sim = new TestSimulation(level)
  assert.equal(sim.getOpportunityClue('actor', 'guest'), 'Waiting')
  assert.equal(sim.getOpportunityClue('device', 'guest'), '')
  assert.equal(sim.getOpportunityClue('actor', 'host'), '')
  sim.triggerPhase('SHOW', sim.cue)
  assert.equal(sim.getOpportunityClue('actor', 'guest'), 'Watching')
  assert.equal(sim.getOpportunityClue('device', 'bell'), 'Ring it')
  sim.submit([{ device: 'bell', delay: 0, trigger: { kind: 'timed' } }])
  sim.step()
  assert.equal(sim.getOpportunityClue('device', 'bell'), '')
  assert.equal(sim.getOpportunityClue('actor', 'guest'), 'Waiting')
})
