import data from './manor.json' with { type: 'json' }
import { dist2, dist3, findPath, hasLineOfSight, nearestNode, type Vec3 } from './nav.ts'
import { resolvePropSlots, type PrimitivePropDef, type SurfaceTag } from './primitives.ts'
import { deathLabel, HZ, rankTitle, SimulationCore, validateLevel } from './simCore.ts'
import type {
  DeathType,
  DeviceDef,
  GameActorState as Actor,
  GameDeviceRuntime as Device,
  GameLevel,
  GameModel,
  GameVehicleState,
  RunOptions,
} from './simInterface.ts'

export type ManorLevel = GameLevel

export function validateManorLevel(level: ManorLevel): ManorLevel {
  validateLevel(level)
  const fail = (key: string) => {
    throw Error('manor-gala 配置错误 / ' + key)
  }
  const { minX, maxX, minZ, maxZ } = level.bounds
  if (
    level.level !== 'manor-gala' ||
    level.rules !== 1 ||
    minX !== -32 ||
    maxX !== 32 ||
    minZ !== -32 ||
    maxZ !== 32
  )
    fail('bounds/rules')
  const validPoint = ([x, y, z]: Vec3) =>
    x >= minX && x <= maxX && z >= minZ && z <= maxZ && Number.isFinite(y)
  const floor = (f?: number) => f === undefined || f === 0 || f === 1 || f === 2
  for (const n of level.nodes) {
    const [x, y, z] = n.pos
    if (!validPoint(n.pos) || (y === 4.2 && Math.abs(x) < 8.5 && z > -19.5 && z < -2.5))
      fail('nodes.' + n.id)
  }
  for (const z of level.zones) {
    if (
      !floor(z.floor) ||
      !validPoint([z.x, 0, z.z]) ||
      !Number.isFinite(z.w + z.d) ||
      !((z.minY ?? -Infinity) < (z.maxY ?? Infinity)) ||
      (z.floor === 2 && !(z.minY! > 0))
    )
      fail('zones.' + z.id)
  }
  for (const b of level.blockers) {
    if (!(b.minX < b.maxX && b.minZ < b.maxZ && (b.minY ?? 0) < (b.maxY ?? Infinity)))
      fail('blockers.' + b.id)
  }
  for (const d of level.devices) {
    if (
      !floor(d.floor) ||
      !validPoint(d.pos) ||
      (d.floor === 2 ? d.pos[1] < 4.2 || d.pos[1] > 8 : d.pos[1] !== 0) ||
      (d.duration !== undefined && (!Number.isSafeInteger(d.duration) || d.duration <= 0))
    )
      fail('devices.' + d.id)
  }
  // Simulation rules refer to these fixed stations even when schedules are edited.
  for (const key of ['nodes', 'zones', 'devices', 'actors'] as const) {
    const ids = new Set(level[key].map((x) => x.id))
    for (const item of data[key]) if (!ids.has(item.id)) fail(key + '.' + item.id)
  }
  for (const a of level.actors) {
    if (!Number.isFinite(a.speed) || !a.model) fail('actors.' + a.id)
    for (const dest of [a.sickNode, a.soiledNode]) {
      if (dest !== undefined && !level.nodes.some((n) => n.id === dest))
        fail('actors.' + a.id + '.' + dest)
    }
  }
  if (
    !level.edges.some(
      (e) => e.obstacleId === 'CRASH_BLOCK' && e.from === 'N_FOUNTAIN_S' && e.to === 'N_GATE_CROSS',
    )
  )
    fail('edges.CRASH_BLOCK')
  if (level.devices.find((d) => d.id === 'CHANDELIER_DROP')?.requires !== 'CHANDELIER_PIN')
    fail('CHANDELIER_DROP.requires')
  return level
}

export function createManorLevel(): ManorLevel {
  return validateManorLevel(structuredClone(data) as unknown as ManorLevel)
}

type Stimulus = { eventId: number; victimId: string; pos: Vec3; expiresAt: number; seen: Set<string> }
export type RollingHeadState = Stimulus & { from: Vec3; to: Vec3; startTick: number; duration: number }
type Task = {
  worker: string
  node: string
  duration: number
  cause: number
  label: string
  subject: string
}
type Hit = { type: DeathType; accident: number; parents: number[]; impulse?: Vec3; sourcePos?: Vec3 }
const carts = ['CART_W', 'CART_E']
const labelFor = (type: DeathType) => (type === 'crush' ? '撞击压碎' : deathLabel(type))
const sandbox = new Set([
  'rolling_head',
  'panic_spread',
  'witness',
  'cart_tip',
  'crash_block',
  'sprinkler',
  'sick',
  'soiled',
  'phase_start',
  'champagne_serve',
  'stage_glitch',
])

export type ManorRolling = {
  id: string
  pos: Vec3
  dir: [number, number]
  speed: number
  radius: number
  maxDist: number
  traveled: number
  active: boolean
  lethal: boolean
  spin: number
  eventId: number
  hitActors: Set<string>
}
export type ManorSurface = {
  id: string
  x: number
  y: number
  z: number
  w: number
  d: number
  tags: Set<SurfaceTag>
  expiresAt: number
  sourceEventId: number
}
export type ManorDomino = {
  id: string
  fallen: boolean
  fallenAt: number
  fallX: number
  fallZ: number
  fallW: number
  fallD: number
  obstacleId: string
  eventId: number
}
export type ManorNoiseWave = { id: number; pos: Vec3; radius: number; tick: number; expiresAt: number }

export class ManorSimulation extends SimulationCore<GameModel> {
  readonly primitiveDefs: PrimitivePropDef[] = []
  readonly rollingProps = new Map<string, ManorRolling>()
  readonly surfaces: ManorSurface[] = []
  readonly dominoes = new Map<string, ManorDomino>()
  readonly noiseWaves: ManorNoiseWave[] = []
  readonly rollingHeads: RollingHeadState[] = []
  readonly wetZones = new Map<string, number>()
  readonly faults = new Set<string>()
  readonly vehicles: GameVehicleState[] = [
    {
      id: 'VIP',
      kind: 'sedan',
      lane: 1,
      x: -12,
      prevX: -12,
      z: 26,
      speed: 0,
      maxSpeed: 12,
      length: 4.6,
      color: 0x151c26,
      stopped: true,
    },
    {
      id: 'ESCORT',
      kind: 'sedan',
      lane: 1,
      x: -9.2,
      prevX: -9.2,
      z: 24.5,
      speed: 0,
      maxSpeed: 9,
      length: 4,
      color: 0x395071,
      stopped: true,
    },
  ]
  railingBroken = false
  terraceRailBroken = false
  alarmCount = 0
  champagneTainted?: { eventId: number; pickedUp: boolean; served: boolean }
  private stageGlitch?: { eventId: number; seen: Set<string> }
  private retakes = new Map<
    string,
    { cause: number; remaining: number; label: string; path: string[] }
  >()
  private incidents: Stimulus[] = []
  private tasks = new Map<string, Task>()
  private hits = new Map<string, Hit>()
  private reroutes = new Map<string, number>()
  private panicOrigins = new Map<string, Stimulus>()
  private sprinkler?: { tick: number; cause: number }
  private crash?: number
  private skidding?: { cause: number; phase: number; occupants: Actor[] }

  constructor(level: ManorLevel = createManorLevel(), options: RunOptions = {}) {
    super(validateManorLevel(level), options)
    const spawned = [
      ...(this.level.primitives ?? []),
      ...resolvePropSlots(this.level.propSlots, this.seed, this.mode),
    ]
    const defaultZone = this.level.zones[0]?.id ?? 'Z_STAGE'
    for (const p of spawned) {
      if (this.devices.has(p.id)) continue
      this.primitiveDefs.push(p)
      const def: DeviceDef = {
        id: p.id,
        name: p.name,
        zone: p.zone && this.zones.has(p.zone) ? p.zone : defaultZone,
        pos: [...p.pos] as Vec3,
        floor: p.pos[1] >= 3 ? 2 : Math.abs(p.pos[0]) <= 16 && p.pos[2] < 2 ? 1 : 0,
        prepare: p.prepare,
        consumable: p.consumable,
        cooldown: p.cooldown,
        description: p.description,
        primitive: p,
      }
      this.devices.set(p.id, {
        def,
        used: false,
        cooldownUntil: 0,
        activeUntil: -1,
        toggled: false,
      })
      if (p.kind === 'rolling' && p.rolling) {
        const len = Math.hypot(p.rolling.dir[0], p.rolling.dir[1]) || 1
        this.rollingProps.set(p.id, {
          id: p.id,
          pos: [...p.pos] as Vec3,
          dir: [p.rolling.dir[0] / len, p.rolling.dir[1] / len],
          speed: p.rolling.speed,
          radius: p.rolling.radius,
          maxDist: p.rolling.maxDist,
          traveled: 0,
          active: false,
          lethal: p.rolling.lethal,
          spin: 0,
          eventId: 0,
          hitActors: new Set(),
        })
      } else if (p.kind === 'domino' && p.domino) {
        this.dominoes.set(p.id, {
          id: p.id,
          fallen: false,
          fallenAt: -1,
          fallX: p.domino.fallX,
          fallZ: p.domino.fallZ,
          fallW: p.domino.fallW,
          fallD: p.domino.fallD,
          obstacleId: p.domino.obstacleId,
          eventId: 0,
        })
      }
    }
    for (const a of level.actors) this.addActor(a, a.model ?? 'passer')
  }

  get lost() {
    // The second alarm can bring both targets back to the reusable motorcade.
    if (this.rank || this.dead.has('T2')) return false
    if (this.level.phases?.some((p) => p.id === 'VIP_EVAC')) return false
    const available = (id: string) => !this.devices.get(id)!.used
    if (this.wetZones.size || this.sprinkler || this.actors.get('T2')?.slip) return false
    return ![
      'CHANDELIER_DROP',
      'GLASS_SCONCE',
      'CART_W',
      'CART_E',
      'FOUNTAIN_VALVE',
      'WINE_SPILL',
      'GAS_VALVE',
    ].some((id) => available(id) || this.active(id))
  }

  private point(id: string): Vec3 {
    return this.graph.nodes.get(id)!.pos
  }
  private active(id: string) {
    return this.devices.get(id)!.activeUntil >= this.next
  }
  private activation(id: string) {
    return this.devices.get(id)!.lastActivatedEventId
  }
  private occupants(zone: string) {
    return this.actorList.filter((a) => this.insideZone(a.def.id, zone))
  }
  private routeParents(a: Actor) {
    const id = a.def.id
    return [
      a.panic?.causeEventId,
      this.reroutes.get(id),
      a.condition?.causeEventId,
      this.getPhaseCause(id),
      this.retakes.get(id)?.cause,
    ].filter((cause): cause is number => cause !== undefined)
  }

  override triggerPhase(phaseId: string, causeEventId: number) {
    // A phase saves the routine's remaining dwell. Exclude any cancelled retake time.
    const phase = this.level.phases?.find((p) => p.id === phaseId)
    for (const [id, retake] of this.retakes) {
      if (!phase?.actors[id]?.schedule) continue
      const a = this.actors.get(id)!
      a.dwellLeft -= retake.remaining
      this.retakes.delete(id)
    }
    return super.triggerPhase(phaseId, causeEventId)
  }

  override assignPathTo(a: Actor, goal: string, start?: string) {
    if (!super.assignPathTo(a, goal, start)) return false
    this.reroutes.delete(a.def.id)
    if (this.crash) {
      const normal = findPath(this.graph, a.path[0], goal, {
        publicObstacles: new Set(),
        knownHazards: a.knownHazards,
      })
      if (normal && normal.join('/') !== a.path.join('/')) {
        a.rerouteReason = '车祸封路，绕行西花园'
        const id = this.log('reroute', a.def.id, a.rerouteReason, [a.def.id], [this.crash])
        this.reroutes.set(a.def.id, id)
      }
    }
    return true
  }

  private blockGate(cause: number) {
    this.publicObstacles.add('CRASH_BLOCK')
    this.crash = this.log('crash_block', 'GATE_OIL', '车祸封锁正门步道', [], [cause], {
      zone: 'Z_GATE_ROAD',
    })
    for (const a of this.actorList) {
      if (a.death || a.pathCursor >= a.path.length) continue
      const path = a.path.slice(Math.max(0, a.pathCursor - 1))
      const blocked = path.findIndex((n, i) =>
        this.graph.adj.get(n)?.some((e) => e.to === path[i + 1] && e.obstacleId === 'CRASH_BLOCK'),
      )
      // On a closing edge the nearest waypoint may already be across the barrier.
      if (blocked >= 0) this.assignPathTo(a, path.at(-1)!, blocked === 0 ? path[0] : undefined)
    }
    this.request('D1', 'CRASH', this.crash, '处理车祸', 240)
    return this.crash
  }

  private request(
    worker: string,
    station: string,
    cause: number,
    label: string,
    duration: number,
    subject = station,
  ) {
    const slot = station + '_' + worker + '_SLOT'
    this.tasks.set(slot, { worker, node: 'N_' + station, cause, label, duration, subject })
  }

  private dispatch() {
    for (const [slot, task] of this.tasks) {
      const a = this.actors.get(task.worker)
      if (!a || a.death || a.panic || a.slip || a.job || a.priority === 'P2' || this.slots.has(slot))
        continue
      if (!this.assignPathTo(a, task.node) || !this.acquireSlot(a.def.id, slot)) continue
      a.condition = undefined
      a.investigate = undefined
      a.priority = 'P2'
      a.intentLabel = task.label
      a.rerouteReason = '职业响应 · ' + task.label
      const causeEventId = this.log(
        'job',
        a.def.id,
        a.def.name + '前往' + task.label,
        [a.def.id],
        [task.cause],
      )
      a.job = { slot, node: task.node, dwellLeft: task.duration, arrived: false, causeEventId }
    }
  }

  private finishJob(a: Actor) {
    const job = a.job!
    const task = this.tasks.get(job.slot)!
    const done = this.log(
      'job_done',
      a.def.id,
      a.def.name + '完成' + task.label,
      [a.def.id],
      [job.causeEventId],
    )
    // A newer spill/fault at the same station must receive its own visit.
    if (this.events[job.causeEventId - 1].parents.includes(task.cause)) {
      if (a.def.job === 'electrician') {
        this.faults.delete(task.subject)
        this.devices.get(task.subject)!.activeUntil = -1
      } else if (a.def.job === 'cleaner') {
        this.wetZones.delete(task.subject)
        this.log('dry', a.def.id, '清理积水', [], [done], { zone: task.subject })
      } else if (a.def.id === 'W1' && this.champagneTainted && !this.champagneTainted.pickedUp) {
        this.champagneTainted.pickedUp = true
        const pickup = this.log('champagne_serve', 'W1', 'W1 端起加料香槟送往市长', ['W1'], [done])
        this.request('W1', 'STAGE', pickup, '为市长送上香槟', 0)
      }
      this.tasks.delete(job.slot)
    }
    this.releaseSlot(a.def.id)
    a.job = undefined
    this.resume(a)
  }

  private deliverChampagne(waiter: Actor) {
    const mayor = this.actors.get('T1')!
    const job = waiter.job!
    if (mayor.death) {
      this.tasks.delete(job.slot)
      this.releaseSlot('W1')
      waiter.job = undefined
      this.resume(waiter)
      return
    }
    if (!mayor.panic && !mayor.slip && dist3(waiter.pos, mayor.pos) <= 2.4) {
      const pickup = this.tasks.get(job.slot)!.cause
      const serve = this.log('champagne_serve', 'W1', '市长饮下加料香槟', ['T1'], [pickup])
      this.champagneTainted!.served = true
      this.finishJob(waiter)
      this.applyCondition('T1', 'sick', serve, {
        node: 'N_RESTROOM',
        dwell: 480,
        label: '腹痛前往 VIP 洗手间',
      })
      return
    }
    // Meet the mayor at the stage while he's outside or upstairs.
    const [x, y, z] = mayor.pos
    const node = y === 0 && z < 2 && Math.abs(x) <= 16 ? nearestNode(this.graph, mayor.pos) : 'N_STAGE'
    if (node !== job.node && this.assignPathTo(waiter, node)) job.node = node
  }

  private resume(a: Actor) {
    a.priority = 'P4'
    a.rerouteReason = ''
    this.resumeRoutine(a)
  }

  private wet(zone: string, station: string | null, cause: number) {
    const label = zone === 'Z_RESTROOM' ? '洗手池溢水湿滑' : '形成导电积水'
    const event = this.log('wet', this.events[cause - 1].source, label, [], [cause], { zone })
    this.wetZones.set(zone, event)
    if (station) this.request('C1', station, event, '清理' + this.zones.get(zone)!.name, 150, zone)
  }

  private tip(d: Device, cause: number, actor?: Actor) {
    d.used = true
    const { id, zone } = d.def
    const event = this.log('cart_tip', id, d.def.name + '倾倒', actor ? [actor.def.id] : [], [cause], {
      zone,
    })
    if (id === 'CART_W') {
      this.wet(zone, id, event)
      if (this.active('MAIN_BREAKER')) return
      for (const a of this.actorList) {
        if (a.priority !== 'P4' || dist3(a.pos, d.def.pos) > 2.2) continue
        this.applyCondition(a.def.id, 'soiled', event, {
          node: a.def.soiledNode ?? 'N_RESTROOM',
          dwell: 360,
          label: '礼服被香槟泼脏，前往洗手间清理',
        })
      }
    } else {
      const fire = this.log('fire', id, '烛火引燃酒精', [], [event], { zone })
      this.sprinkler = { tick: this.next + 36, cause: fire }
      this.request('G1', 'CART_E', fire, '检查酒廊火警', 120)
    }
  }

  protected override hasPendingEvent(source: string, event: string) {
    if (source === 'CART_E' && this.sprinkler && ['sprinkler', 'wet'].includes(event)) return true
    if (source === 'SAW_GUARD' && event === 'effect')
      return (
        !this.devices.get('WINE_SPILL')!.used ||
        this.active('WINE_SPILL') ||
        this.actorList.some((a) => a.slip)
      )
    return source === 'GAS_VALVE' && event === 'effect' && this.active(source)
  }
  private activate(d: Device) {
    const alreadyTipped = d.used && carts.includes(d.def.id)
    const start = this.completeOrder(d)
    const { id, zone, requires, duration, name } = d.def
    if (alreadyTipped) {
      this.log('miss', id, name + '已被撞倒', [], [start])
      return
    }
    const parents = requires ? [start, this.activation(requires)!] : [start]
    const ev = this.log('activated', id, name + '启动', [], parents, { zone })
    d.lastActivatedEventId = ev
    if (duration) d.activeUntil = this.next + duration
    switch (id) {
      case 'TERRACE_RAIL': {
        this.terraceRailBroken = true
        const launch = this.strike(zone, 'fall_smash', id, [ev], this.occupants(zone), {
          impulse: [0, 1.3, 4.4],
        })
        if (launch) this.strike('Z_TERRACE_DROP', 'crush', id, [ev, launch])
        break
      }
      case 'FIREWORKS_CONSOLE':
        this.triggerPhase('FIREWORKS', ev)
        break
      case 'EMETIC_VALVE':
        this.champagneTainted = { eventId: ev, pickedUp: false, served: false }
        this.request('W1', 'PREP_CHAMPAGNE', ev, '端取备餐台香槟', 30)
        break
      case 'RESTROOM_TRAP':
        this.wet(zone, null, ev)
        break
      case 'STAGE_CONSOLE': {
        const eventId = this.log(
          'stage_glitch',
          id,
          '舞台灯光音响故障，T 台嘉宾驻留重拍 6 秒',
          [],
          [ev],
          { zone },
        )
        this.stageGlitch = { eventId, seen: new Set() }
        for (const a of this.occupants(zone)) this.startRetake(a)
        break
      }
      case 'CART_2F_CLEAN':
        this.railingBroken = true
        this.strike(zone, 'fall_smash', id, [ev], this.occupants(zone), { impulse: [-4.4, 1.4, 0] })
        break
      case 'CHANDELIER_DROP':
        this.strike(zone, 'crush', id, [ev])
        break
      case 'GLASS_SCONCE':
        this.strike(zone, 'decapitate', id, [ev])
        break
      case 'MAIN_BREAKER':
      case 'GARDEN_POWER':
        this.faults.add(id)
        this.request('E1', id, ev, '检修' + name, 180)
        break
      case 'FOUNTAIN_VALVE':
        this.wet(zone, 'FOUNTAIN', ev)
        break
      case 'CART_W':
      case 'CART_E':
        this.tip(d, ev)
        break
      case 'GARDEN_ALARM':
        if (++this.alarmCount >= 2) {
          // The escort supersedes any unfinished first-alarm dispatches.
          for (const [slot, task] of this.tasks) if (task.subject === id) this.tasks.delete(slot)
          this.triggerPhase('VIP_EVAC', ev)
          break
        }
        for (const a of this.actorList)
          if (a.def.job === 'security') this.request(a.def.id, id, ev, '排查花园警报', duration!)
        break
      case 'GATE_OIL':
        if (this.activePhase?.id === 'VIP_EVAC')
          this.skidding = {
            cause: ev,
            phase: this.activePhase.causeEventId,
            occupants: this.occupants(zone),
          }
        else this.blockGate(ev)
        break
      case 'GATE_OVERRIDE':
        this.truckSweepStart = this.next
        this.truckSweepUntil = d.activeUntil
        break
      default:
        if (d.def.primitive) this.resolvePrimitive(d, ev)
        break
    }
  }

  private resolvePrimitive(d: Device, ev: number) {
    const p = d.def.primitive!
    const t = this.next
    if (p.kind === 'rolling' && p.rolling) {
      const r = this.rollingProps.get(p.id)
      if (r) {
        r.active = true
        r.eventId = ev
        d.activeUntil = t + Math.ceil((r.maxDist / Math.max(0.5, r.speed)) * HZ)
      }
    } else if (p.kind === 'surface' && p.surface) {
      const s = p.surface
      d.activeUntil = t + s.duration
      const patch: ManorSurface = {
        id: `${p.id}_${t}`,
        x: p.pos[0],
        y: p.pos[1],
        z: p.pos[2],
        w: s.w,
        d: s.d,
        tags: new Set(s.tags),
        expiresAt: t + s.duration,
        sourceEventId: ev,
      }
      this.surfaces.push(patch)
      if (s.explosive) {
        const victims = this.actorList.filter(
          (a) =>
            !this.dead.has(a.def.id) &&
            Math.abs(a.pos[1] - patch.y) < 1.5 &&
            Math.abs(a.pos[0] - patch.x) <= patch.w / 2 &&
            Math.abs(a.pos[2] - patch.z) <= patch.d / 2,
        )
        if (victims.length) {
          this.strike(d.def.zone, 'explode', p.id, [ev], victims, { sourcePos: [...p.pos] })
        }
      }
    } else if (p.kind === 'domino' && p.domino) {
      const dom = this.dominoes.get(p.id)
      const dm = p.domino
      if (dom) {
        dom.fallen = true
        dom.fallenAt = t
        dom.eventId = ev
      }
      this.publicObstacles.add(dm.obstacleId)
      const victims = this.actorList.filter(
        (a) =>
          !this.dead.has(a.def.id) &&
          Math.abs(a.pos[1] - p.pos[1]) < 1.5 &&
          Math.abs(a.pos[0] - dm.fallX) <= dm.fallW / 2 &&
          Math.abs(a.pos[2] - dm.fallZ) <= dm.fallD / 2,
      )
      if (victims.length) this.strike(d.def.zone, 'crush', p.id, [ev], victims)
    } else if (p.kind === 'noise' && p.noise) {
      const ns = p.noise
      this.noiseWaves.push({ id: ev, pos: [...p.pos], radius: ns.radius, tick: t, expiresAt: t + 45 })
      if (this.graph.nodes.has(ns.lureNode)) {
        for (const a of this.actorList) {
          if (a.death || a.priority !== 'P4' || a.slip) continue
          if (Math.abs(a.pos[1] - p.pos[1]) < 1.8 && dist2(a.pos, p.pos) <= ns.radius) {
            if (this.assignPathTo(a, ns.lureNode)) {
              a.priority = 'P3'
              a.intentLabel = '调查声响'
              a.rerouteReason = '被声响吸引前往调查'
              a.investigate = { node: ns.lureNode, dwellLeft: ns.dwell, arrived: false, clueId: ev }
            }
          }
        }
      }
    }
  }

  private stepPrimitives() {
    const t = this.next
    for (const r of this.rollingProps.values()) {
      if (!r.active) continue
      const stepDist = r.speed / HZ
      const nx = r.pos[0] + r.dir[0] * stepDist
      const nz = r.pos[2] + r.dir[1] * stepDist
      const hitWall =
        nx < this.level.bounds.minX + 0.5 ||
        nx > this.level.bounds.maxX - 0.5 ||
        nz < this.level.bounds.minZ + 0.5 ||
        nz > this.level.bounds.maxZ - 0.5 ||
        this.level.blockers.some(
          (b) =>
            r.pos[1] + 0.6 >= (b.minY ?? 0) &&
            r.pos[1] <= (b.maxY ?? Infinity) &&
            nx >= b.minX - r.radius &&
            nx <= b.maxX + r.radius &&
            nz >= b.minZ - r.radius &&
            nz <= b.maxZ + r.radius,
        )
      if (hitWall) {
        r.active = false
        continue
      }
      r.pos[0] = nx
      r.pos[2] = nz
      r.traveled += stepDist
      r.spin += stepDist / Math.max(0.25, r.radius)
      for (const a of this.actorList) {
        if (a.death || r.hitActors.has(a.def.id)) continue
        if (Math.abs(a.pos[1] - r.pos[1]) < 1.5 && dist2(a.pos, r.pos) <= r.radius + 0.45) {
          r.hitActors.add(a.def.id)
          if (r.lethal) this.strike(this.devices.get(r.id)!.def.zone, 'crush', r.id, [r.eventId], [a])
        }
      }
      if (r.traveled >= r.maxDist) r.active = false
    }
    for (let i = this.surfaces.length - 1; i >= 0; i--) {
      if (this.surfaces[i].expiresAt < t) this.surfaces.splice(i, 1)
    }
    for (let i = this.noiseWaves.length - 1; i >= 0; i--) {
      if (this.noiseWaves[i].expiresAt < t) this.noiseWaves.splice(i, 1)
    }
  }

  private startRetake(a: Actor) {
    const id = a.def.id
    const glitch = this.stageGlitch
    if (!a.def.target || a.panic || a.slip || !glitch || !this.active('STAGE_CONSOLE')) return
    if (glitch.seen.has(id)) return
    glitch.seen.add(id)
    const previous = this.retakes.get(id)
    const extra = this.devices.get('STAGE_CONSOLE')!.def.duration!
    const remaining = extra + (previous?.remaining ?? 0)
    this.retakes.set(id, {
      cause: glitch.eventId,
      remaining,
      label: previous?.label ?? a.intentLabel,
      path: a.path,
    })
    a.dwellLeft += extra
    a.intentLabel = '灯光故障重拍'
  }

  private stepActor(a: Actor) {
    if (a.slip) {
      const s = a.slip
      const f = ++s.progress / s.duration
      for (let i = 0; i < 3; i++) a.pos[i] = s.from[i] + (s.to[i] - s.from[i]) * f
      a.moving = true
      if (f >= 1) {
        a.slip = undefined
        const guard = this.activation('SAW_GUARD')
        if (guard) this.strike('Z_ICE_SAW', 'bisect', 'SAW_GUARD', [guard, s.causeEventId], [a])
        else {
          this.log('bump', a.def.id, '护罩挡住撞击', [a.def.id], [s.causeEventId], { zone: 'Z_ICE_SAW' })
          a.knownHazards.add('Z_WINE_SLIP')
          if (a.panic) this.assignPathTo(a, a.def.safeNode)
          else this.advanceSchedule(a)
        }
      }
      return
    }
    // Spend the extra dwell here even if the stage is only a waypoint on a longer path.
    const retake = this.retakes.get(a.def.id)
    if (retake?.remaining) {
      if (a.path === retake.path) {
        a.moving = false
        a.dwellLeft--
        if (--retake.remaining === 0) a.intentLabel = retake.label
        return
      }
      // Panic and conditions interrupt the hold but preserve the original routine.
      if (a.panic || a.condition) a.dwellLeft -= retake.remaining
      this.retakes.delete(a.def.id)
    }
    const arrived = this.advanceAlongPath(a, this.getEffectiveSpeed(a, a.panic ? 4.2 : a.def.speed))
    if (a.def.id === 'W1' && a.job && this.champagneTainted?.pickedUp) {
      this.deliverChampagne(a)
      return
    }
    if (this.stepCondition(a, arrived)) return
    if (!arrived) return
    a.moving = false
    if (a.panic) {
      if (--a.panic.calmLeft <= 0) {
        a.panic = undefined
        this.panicOrigins.delete(a.def.id)
        this.resume(a)
      }
    } else if (a.job) {
      a.job.arrived = true
      if (--a.job.dwellLeft <= 0) this.finishJob(a)
    } else if (a.investigate) {
      a.investigate.arrived = true
      if (--a.investigate.dwellLeft <= 0) {
        a.investigate = undefined
        this.resume(a)
      }
    } else if (--a.dwellLeft <= 0) this.advanceSchedule(a)
  }

  private entries(a: Actor) {
    const prev = this.prevInside.get(a.def.id)!
    const curr = this.computeZonesForPos(a.pos)
    if (prev.has('Z_STAGE') && !curr.has('Z_STAGE')) this.retakes.delete(a.def.id)
    for (const zone of curr) {
      if (prev.has(zone)) continue
      const enter = this.log(
        'enter',
        a.def.id,
        a.def.name + '进入' + this.zones.get(zone)!.name,
        [a.def.id],
        this.routeParents(a),
        { zone },
      )
      if (zone === 'Z_STAGE') this.startRetake(a)
      if (zone === 'Z_WINE_SLIP' && this.active('WINE_SPILL') && !a.slip) {
        this.releaseSlot(a.def.id)
        a.job = undefined
        a.priority = a.panic ? 'P1' : 'P4'
        const causeEventId = this.log(
          'slip',
          a.def.id,
          '踩滑冲向冰雕台',
          [a.def.id],
          [enter, this.activation('WINE_SPILL')!],
          { zone },
        )
        a.slip = {
          from: [...a.pos],
          to: [...this.point('N_ICE_SAW')],
          progress: 0,
          duration: 24,
          causeEventId,
        }
        a.intentLabel = '滑向冰雕台'
      }
    }
    this.prevInside.set(a.def.id, curr)
  }

  private strike(
    zone: string,
    type: DeathType,
    source: string,
    parents: number[],
    victims = this.occupants(zone),
    physics: Pick<Hit, 'impulse' | 'sourcePos'> = {},
  ) {
    if (!victims.length) return
    const accident = this.log(
      'effect',
      source,
      this.zones.get(zone)!.name + ' · ' + labelFor(type),
      victims.map((a) => a.def.id),
      parents,
      { zone },
    )
    for (const a of victims) {
      const hit = this.hits.get(a.def.id) ?? { type, accident, parents: [], ...physics }
      hit.parents = [...new Set([...hit.parents, accident, ...this.routeParents(a)])]
      this.hits.set(a.def.id, hit)
    }
    return accident
  }

  private environment() {
    if (this.sprinkler?.tick === this.next) {
      const ev = this.log('sprinkler', 'CART_E', '喷淋灭火', [], [this.sprinkler.cause], {
        zone: 'Z_CART_E_SPILL',
      })
      this.wet('Z_CART_E_SPILL', 'CART_E', ev)
      this.sprinkler = undefined
    }
    for (const [zone, wet] of this.wetZones) {
      if (zone === 'Z_RESTROOM') {
        if (this.active('RESTROOM_TRAP')) {
          this.strike(
            zone,
            'drown',
            'RESTROOM_TRAP',
            [wet, this.activation('RESTROOM_TRAP')!],
            this.occupants(zone),
            { sourcePos: [-20.64, 0.56, -8.8] },
          )
        } else {
          this.wetZones.delete(zone)
          this.log('dry', 'RESTROOM_TRAP', '洗手间积水排尽', [], [wet], { zone })
        }
        continue
      }
      const source = zone === 'Z_FOUNTAIN' ? 'GARDEN_POWER' : 'MAIN_BREAKER'
      if (this.active(source)) this.strike(zone, 'electrocute', source, [wet, this.activation(source)!])
    }
    if (this.active('GAS_VALVE')) {
      const gas = this.devices.get('GAS_VALVE')!
      const guests = this.occupants(gas.def.zone)
      const smoker = guests.find((a) => a.activity === 'smoke')
      const grill = this.activation('GRILL_IGNITE')
      const ignition =
        grill && this.events[grill - 1].tick === this.next
          ? grill
          : smoker
            ? this.log(
                'cigar',
                smoker.def.id,
                '雪茄引燃露台燃气',
                [smoker.def.id],
                this.routeParents(smoker),
              )
            : undefined
      if (ignition) {
        gas.activeUntil = -1
        this.strike(
          gas.def.zone,
          'explode',
          'GAS_VALVE',
          [gas.lastActivatedEventId!, ignition],
          guests,
          { sourcePos: [...this.point('N_GAS_TERRACE')] },
        )
      }
    }
    const [car, escort] = this.vehicles
    const oil = this.devices.get('GATE_OIL')!
    // During evacuation, resolve the impact after movement so same-tick entrants are hit.
    if (this.skidding) {
      const crash = this.blockGate(this.skidding.cause)
      const victims = new Set([...this.skidding.occupants, ...this.occupants(oil.def.zone)])
      this.strike(oil.def.zone, 'crush', 'GATE_OIL', [crash, this.skidding.phase], [...victims])
      this.skidding = undefined
    }
    escort.prevX = escort.x
    escort.stopped = oil.preparingUntil === undefined
    escort.speed = escort.stopped ? 0 : escort.maxSpeed
    escort.x = this.crash ? oil.def.pos[0] : escort.x + escort.speed / HZ
    const surge = this.active('GATE_OVERRIDE')
    this.trafficLightPhase = surge ? 'override' : 'red'
    car.prevX = car.x
    car.stopped = !surge
    car.speed = surge ? car.maxSpeed : 0
    if (surge) {
      car.x += car.speed / HZ
      const victims = this.occupants('Z_GATE_ROAD').filter(
        (a) =>
          a.pos[0] >= car.prevX - car.length / 2 &&
          a.pos[0] <= car.x + car.length / 2 &&
          Math.abs(a.pos[2] - car.z) <= 1.65,
      )
      this.strike('Z_GATE_ROAD', 'crush', 'GATE_OVERRIDE', [this.activation('GATE_OVERRIDE')!], victims)
    } else car.prevX = car.x = -12
    if (this.primitiveDefs.length) this.stepPrimitives()
  }

  private commit() {
    const targets: Actor[] = []
    // Resolve effects in strike order so a terrace launch leads its secondary impact.
    for (const [id, hit] of this.hits) {
      const a = this.actors.get(id)!
      this.dead.add(id)
      this.releaseSlot(id)
      if (a.panic && a.def.target) this.chainTick = this.next
      a.panic = undefined
      a.slip = undefined
      a.job = undefined
      a.condition = undefined
      a.priority = 'P0'
      a.intentLabel = '已死亡'
      a.moving = false
      a.death = { tick: this.next, ...hit, pos: [...a.pos] }
      const eventId = this.log('death', id, a.def.name + ' · ' + labelFor(hit.type), [id], hit.parents, {
        accident: hit.accident,
        deathType: hit.type,
      })
      const terrace = this.events[hit.accident - 1].source === 'TERRACE_RAIL'
      const pos =
        hit.type === 'fall_smash' ? this.point(terrace ? 'N_FIREWORK_VIEW' : 'N_ATRIUM_DROP') : a.pos
      const incident: Stimulus = {
        eventId,
        victimId: id,
        pos: [...pos],
        expiresAt: this.next + 360,
        seen: new Set([id]),
      }
      this.incidents.push(incident)
      if (hit.type === 'decapitate') {
        const rolling = this.log('rolling_head', id, '头颅滚向西酒廊', [id], [eventId])
        const from = this.point('N_WEST_GLASS')
        this.rollingHeads.push({
          ...incident,
          eventId: rolling,
          from: [...from],
          pos: [...from],
          to: [-9.2, 0, -7.2],
          startTick: this.next,
          duration: 120,
          expiresAt: this.next + 120,
        })
      }
      if (a.def.target) targets.push(a)
    }
    this.hits.clear()
    if (targets.length) {
      const pos: Vec3 = [0, 0, 0]
      for (const a of targets) for (let i = 0; i < 3; i++) pos[i] += a.pos[i] / targets.length
      const first = targets[0].death!
      this.cameraRequests.push({
        tick: this.next,
        victims: targets.map((a) => a.def.id),
        pos,
        deathType: first.type,
        multi: targets.length > 1,
        accident: first.accident,
        label: targets.map((a) => a.def.name).join('、') + ' · ' + labelFor(first.type),
      })
    }
  }
  private panic(a: Actor, incident: Stimulus, carrier?: Actor) {
    const id = a.def.id
    incident.seen.add(id)
    this.releaseSlot(id)
    a.priority = 'P1'
    a.job = undefined
    a.condition = undefined
    a.investigate = undefined
    a.activity = 'panic'
    const cause = carrier?.panic?.causeEventId ?? incident.eventId
    const message = carrier ? '受' + carrier.def.name + '惊吓' : '目击' + incident.victimId + '遇难'
    const causeEventId = this.log(
      carrier ? 'panic_spread' : 'witness',
      id,
      a.def.name + message,
      [id],
      [cause],
    )
    a.panic = { causeEventId, calmLeft: 180 }
    this.panicOrigins.set(id, incident)
    a.rerouteReason = message
    a.intentLabel = '恐慌逃离'
    this.assignPathTo(a, a.def.safeNode)
  }

  private perceive() {
    this.incidents = this.incidents.filter((i) => i.expiresAt >= this.next)
    for (const head of this.rollingHeads) {
      if (head.expiresAt < this.next) continue
      const f = (this.next - head.startTick) / head.duration
      for (let i = 0; i < 3; i++) head.pos[i] = head.from[i] + (head.to[i] - head.from[i]) * f
    }
    for (const inc of [...this.incidents, ...this.rollingHeads]) {
      if (inc.expiresAt < this.next) continue
      for (const a of this.actorList) {
        if (a.death || a.panic || a.slip || inc.seen.has(a.def.id)) continue
        if (hasLineOfSight(a.pos, inc.pos, this.graph.blockers, this.getEffectiveLosRange(a.def.id, 6)))
          this.panic(a, inc)
      }
    }
    // Freeze the carriers so a wave travels at most one social hop per tick.
    const carriers = this.actorList.filter((a) => a.panic)
    for (const carrier of carriers) {
      const incident = this.panicOrigins.get(carrier.def.id)!
      for (const a of this.actorList) {
        if (a.priority !== 'P4' || a.slip || incident.seen.has(a.def.id)) continue
        if (
          hasLineOfSight(
            a.pos,
            carrier.pos,
            this.graph.blockers,
            this.getEffectiveLosRange(a.def.id, 4.5),
          )
        )
          this.panic(a, incident, carrier)
      }
    }
    for (const a of this.actorList) {
      if (!a.panic) continue
      for (const id of carts) {
        const d = this.devices.get(id)!
        if (!d.used && dist3(a.pos, d.def.pos) <= 1.55) this.tip(d, a.panic.causeEventId, a)
      }
    }
  }

  private hasChain(a: Actor) {
    const pending = [...a.death!.parents]
    const seen = new Set<number>()
    const causes = new Set<string>()
    while (pending.length) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const e = this.events[id - 1]
      if (e.kind === 'activated') causes.add(e.source)
      if (sandbox.has(e.kind)) causes.add(e.kind + '/' + e.source)
      pending.push(...e.parents)
    }
    return causes.size >= 2
  }

  step() {
    if (this.rank) return
    const start = this.events.length
    this.stepPhase()
    this.startDueOrders()
    for (const d of this.devices.values()) if (d.preparingUntil === this.next) this.activate(d)
    this.dispatch()
    for (const a of this.actorList) {
      if (a.death || this.hits.has(a.def.id)) continue
      const before: Vec3 = [...a.pos]
      this.stepActor(a)
      this.updateMotion(a, before)
    }
    for (const a of this.actorList) if (!a.death) this.entries(a)
    this.environment()
    this.commit()
    if (this.targetsDead === this.targetsTotal) {
      const targets = this.actorList.filter((a) => a.def.target)
      this.rank =
        this.casualties >= 2
          ? 'B'
          : this.casualties === 0 && targets.some((a) => this.hasChain(a))
            ? 'S'
            : 'A'
      this.log(
        'finish',
        'MANOR',
        rankTitle(this.rank) + ' · 波及 ' + this.casualties + ' 人',
        [],
        this.events.filter((e) => e.kind === 'death').map((e) => e.id),
      )
    } else {
      this.perceive()
      this.dispatch()
      this.scheduleConditions(start)
    }
    this.next++
  }
}
