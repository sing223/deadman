import blockData from './block.json' with { type: 'json' }
import {
  buildNavGraph,
  dist2,
  dist3,
  findPath,
  hasLineOfSight,
  nearestNode,
  type NavEdge,
  type NavGraph,
  type NavNode,
  type SightBlocker,
  type Vec3,
} from './nav.ts'
import {
  mulberry32,
  resolvePropSlots,
  type PrimitivePropDef,
  type PropSlotDef,
  type RegressionBaseline,
  type RunMode,
  type SurfaceTag,
} from './primitives.ts'

export const HZ = 60
export const fmtSec = (ticks: number) => (ticks / HZ).toFixed(ticks % 6 ? 2 : 1)

export type CoreDeviceId =
  | 'CLAMP'
  | 'CRANE'
  | 'HYDRANT'
  | 'POWERBOX'
  | 'SAW_GUARD'
  | 'PAINT'
  | 'TRAFFIC'
  | 'BARRICADE'

export type DeviceId = CoreDeviceId | (string & {})

export type DeathType = 'decapitate' | 'pipe_crush' | 'electrocute' | 'bisect' | 'crush'

export type ModelArchetype = 'foreman' | 'passer' | 'office' | 'delivery' | 'police' | 'woman'

export type TrafficLightPhase = 'green' | 'red' | 'override'

export type VehicleState = {
  id: string
  kind: 'truck' | 'sedan' | 'van'
  lane: 1 | -1
  x: number
  prevX: number
  z: number
  speed: number
  maxSpeed: number
  length: number
  color: number
  stopped: boolean
}

export type ZoneDef = { id: string; name: string; x: number; z: number; w: number; d: number }
export type DeviceDef = {
  id: DeviceId
  name: string
  zone: string
  pos: Vec3
  prepare: number
  consumable: boolean
  cooldown: number
  duration?: number
  requires?: DeviceId
  description: string
  primitive?: PrimitivePropDef
}
export type LinkDef = { from: DeviceId; to: DeviceId; label: string }
export type ScheduleStop = {
  node: string
  dwell: number
  slot?: string
  follow?: string
  label: string
}
export type ActorDef = {
  id: string
  name: string
  role: string
  target: boolean
  job?: 'electrician' | 'barista' | 'driver'
  speed: number
  startNode: string
  safeNode: string
  fallbackNode: string
  schedule: ScheduleStop[]
}
export type BlockLevel = {
  format: number
  level: string
  name: string
  revision: number
  rules: number
  seed: number
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  zones: ZoneDef[]
  blockers: SightBlocker[]
  nodes: NavNode[]
  edges: NavEdge[]
  devices: DeviceDef[]
  links: LinkDef[]
  actors: ActorDef[]
  primitives?: PrimitivePropDef[]
  propSlots?: PropSlotDef[]
  baselines?: RegressionBaseline[]
}

export function validateBlockLevel(level: BlockLevel): BlockLevel {
  const err = (field: string) => {
    throw Error(`${level.level || 'unknown'} 配置错误 / ${field}`)
  }
  const nonNegInt = (n: number) => Number.isSafeInteger(n) && n >= 0
  if (level.format !== 2 || !nonNegInt(level.revision) || level.revision < 1 || !nonNegInt(level.seed))
    err('version/seed')
  if (!level.actors.some((a) => a.target)) err('actors.target')

  const nodeIds = new Set<string>()
  for (const n of level.nodes) {
    if (!n.id || nodeIds.has(n.id) || n.pos.length !== 3 || !n.pos.every(Number.isFinite))
      err('nodes.' + n.id)
    nodeIds.add(n.id)
  }
  for (const e of level.edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) err(`edges.${e.from}->${e.to}`)
  }

  const zoneIds = new Set<string>()
  for (const z of level.zones) {
    if (!z.id || zoneIds.has(z.id) || !(z.w > 0) || !(z.d > 0)) err('zones.' + z.id)
    zoneIds.add(z.id)
  }

  const devIds = new Set<string>()
  for (const d of level.devices) {
    if (!d.id || devIds.has(d.id)) err('devices.' + d.id)
    if (!zoneIds.has(d.zone) || !nonNegInt(d.prepare) || !nonNegInt(d.cooldown))
      err(`devices.${d.id}.params`)
    devIds.add(d.id)
  }
  for (const d of level.devices) {
    if (d.requires && !devIds.has(d.requires)) err(`devices.${d.id}.requires`)
  }
  for (const l of level.links) {
    if (!devIds.has(l.from) || !devIds.has(l.to)) err(`links.${l.from}->${l.to}`)
  }

  const actorIds = new Set<string>()
  for (const a of level.actors) {
    if (!a.id || actorIds.has(a.id)) err('actors.' + a.id)
    actorIds.add(a.id)
  }
  for (const a of level.actors) {
    if (
      !(a.speed > 0) ||
      !nodeIds.has(a.startNode) ||
      !nodeIds.has(a.safeNode) ||
      !nodeIds.has(a.fallbackNode) ||
      !a.schedule.length
    ) {
      err(`actors.${a.id}.nodes`)
    }
    for (const s of a.schedule) {
      if (!nodeIds.has(s.node) || !nonNegInt(s.dwell)) err(`actors.${a.id}.schedule.${s.node}`)
      if (s.follow && !actorIds.has(s.follow)) err(`actors.${a.id}.follow.${s.follow}`)
    }
  }
  return level
}

export function createBlockLevel(): BlockLevel {
  return structuredClone(validateBlockLevel(blockData as unknown as BlockLevel))
}

export type TriggerSpec =
  | { kind: 'timed' }
  | { kind: 'enter'; actor: string; zone: string }
  | { kind: 'event'; source: string; event: string }

export type BlockPlan = {
  device: DeviceId
  delay: number
  trigger: TriggerSpec
  keep?: number
}

export type OrderStatus = 'waiting' | 'scheduled' | 'started' | 'completed' | 'cancelled' | 'rejected'

export type BlockOrder = BlockPlan & {
  id: number
  due?: number
  cause?: number
  status: OrderStatus
  reason?: string
  startedTick?: number
  effectTick?: number
}

export type SimEvent = {
  id: number
  tick: number
  kind: string
  source: string
  zone?: string
  affected: string[]
  parents: number[]
  message: string
  accident?: number
  deathType?: DeathType
}

export type Priority = 'P0' | 'P1' | 'P2' | 'P3' | 'P4'

export type ActorState = {
  def: ActorDef
  modelType: ModelArchetype
  pos: Vec3
  yaw: number
  moving: boolean
  priority: Priority
  scheduleIndex: number
  dwellLeft: number
  path: string[]
  pathCursor: number
  heldSlot: string | null
  knownHazards: Set<string>
  investigatedClues: Set<number>
  /** Active slip state (L3 paint -> saw) */
  slip?: { progress: number; duration: number; from: Vec3; to: Vec3; causeEventId: number }
  /** Active panic state (L4 witness -> flee) */
  panic?: { calmLeft: number; causeEventId: number }
  /** Active job state (P2 electrician repair) */
  job?: { slot: string; node: string; dwellLeft: number; arrived: boolean; causeEventId: number }
  /** Active investigation state (P3) */
  investigate?: { node: string; dwellLeft: number; arrived: boolean; clueId: number }
  /** Follow repath timer */
  followTimer: number
  /** Human-readable intent & reroute reason for HUD / Reaper Vision */
  intentLabel: string
  rerouteReason: string
  /** Death details */
  death?: { tick: number; type: DeathType; accident: number; parents: number[]; pos: Vec3 }
}

export type DeviceRuntime = {
  def: DeviceDef
  used: boolean
  preparingUntil?: number
  prepareStartEventId?: number
  prepareOrderId?: number
  cooldownUntil: number
  activeUntil: number
  lastActivatedEventId?: number
  toggled: boolean
}

export type WitnessIncident = {
  id: number
  kind: 'death' | 'hazard'
  pos: Vec3
  eventId: number
  victimId?: string
  hazardZone?: string
  expiresAt: number
  witnessedBy: Set<string>
}

export type ClueIncident = {
  id: number
  node: string
  pos: Vec3
  expiresAt: number
  eventId: number
}

export type CameraRequest = {
  tick: number
  victims: string[]
  pos: Vec3
  deathType: DeathType
  multi: boolean
  accident: number
  label: string
}

export type RollingRuntime = {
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
  hitDevices: Set<string>
}

export type SurfacePatch = {
  id: string
  x: number
  z: number
  w: number
  d: number
  tags: Set<SurfaceTag>
  expiresAt: number
  sourceEventId: number
  ignitedAt?: number
  sprinklerDelay?: number
  sprinklerTriggered?: boolean
}

export type DominoRuntime = {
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

export type NoiseWave = {
  id: number
  pos: Vec3
  radius: number
  tick: number
  expiresAt: number
}

export type RunOptions = {
  seed?: number
  mode?: RunMode
}

export class BlockSimulation {
  readonly level: BlockLevel
  readonly seed: number
  readonly mode: RunMode
  readonly graph: NavGraph
  readonly zones = new Map<string, ZoneDef>()
  readonly actors = new Map<string, ActorState>()
  readonly actorList: ActorState[] = []
  readonly devices = new Map<DeviceId, DeviceRuntime>()
  readonly primitiveDefs: PrimitivePropDef[] = []
  readonly rollingProps = new Map<string, RollingRuntime>()
  readonly surfaces: SurfacePatch[] = []
  readonly dominoes = new Map<string, DominoRuntime>()
  readonly noiseWaves: NoiseWave[] = []
  readonly brittleUntil = new Map<string, number>()
  readonly slots = new Map<string, string>() // slotId -> actorId
  readonly publicObstacles = new Set<string>()
  readonly dead = new Set<string>()
  private pendingDominoes: { id: string; at: number; causeEventId: number }[] = []

  next = 0
  queue: BlockOrder[] = []
  orderLog: BlockOrder[] = []
  opening: BlockPlan[] = []
  inputs: { tick: number; plans: BlockPlan[] }[] = []
  events: SimEvent[] = []
  rank: 'S' | 'A' | 'B' | null = null
  cameraRequests: CameraRequest[] = []

  // World element flags
  clampLoosened = false
  clampEventId?: number
  waterActive = false
  hydrantEventId?: number
  powerLiveUntil = -1
  powerEventId?: number
  powerFaultActive = false
  sawExposed = false
  sawGuardEventId?: number
  paintActiveUntil = -1
  paintEventId?: number
  paintExpired = false
  truckSweepStart = -1
  truckSweepUntil = -1
  truckEventId?: number
  trafficLightPhase: TrafficLightPhase = 'green'
  readonly vehicles: VehicleState[] = [
    {
      id: 'V_TRUCK',
      kind: 'truck',
      lane: 1,
      x: -11.0,
      prevX: -11.0,
      z: 13.05,
      speed: 5.8,
      maxSpeed: 6.0,
      length: 4.6,
      color: 0xff9f1c,
      stopped: false,
    },
    {
      id: 'V_SEDAN',
      kind: 'sedan',
      lane: -1,
      x: 11.5,
      prevX: 11.5,
      z: 9.95,
      speed: 6.2,
      maxSpeed: 6.6,
      length: 3.4,
      color: 0x3b82f6,
      stopped: false,
    },
    {
      id: 'V_VAN',
      kind: 'van',
      lane: 1,
      x: 7.5,
      prevX: 7.5,
      z: 13.05,
      speed: 5.6,
      maxSpeed: 5.8,
      length: 3.8,
      color: 0xedf2f7,
      stopped: false,
    },
  ]
  /** Visual lead truck X position along South Road (compat alias) */
  get truckX() {
    return this.vehicles[0].x
  }
  // Only set when an actual T2 electrocution causes T1's active escape.
  get witnessFlight() {
    const panic = this.actors.get('T1')?.panic
    if (!panic) return
    const witness = this.events[panic.causeEventId - 1]
    const cause = this.events[witness.parents[0] - 1]
    if (cause?.source === 'T2' && cause.deathType === 'electrocute') return witness
  }
  chainTick?: number

  private serial = 0
  private incidents: WitnessIncident[] = []
  private clues: ClueIncident[] = []
  private prevInside = new Map<string, Set<string>>() // actorId -> set of zoneIds at t-1

  constructor(level: BlockLevel = createBlockLevel(), options: RunOptions = {}) {
    this.level = validateBlockLevel(level)
    this.seed = options.seed ?? this.level.seed
    this.mode = options.mode ?? 'standard'
    this.graph = buildNavGraph(this.level.nodes, this.level.edges, this.level.blockers)
    for (const z of this.level.zones) this.zones.set(z.id, z)
    const roadZone = this.zones.get('Z_ROAD')
    if (roadZone) {
      for (const v of this.vehicles) {
        v.z = roadZone.z + v.lane * 1.55
      }
    }
    for (const d of this.level.devices) {
      this.devices.set(d.id, {
        def: d,
        used: false,
        cooldownUntil: 0,
        activeUntil: -1,
        toggled: false,
      })
    }
    // Register explicit level primitives + deterministic seeded Prop Slots (chaos/daily mode)
    const spawned = [
      ...(this.level.primitives ?? []),
      ...resolvePropSlots(this.level.propSlots, this.seed, this.mode),
    ]
    const defaultZone = this.level.zones[0]?.id ?? 'Z_CORNER'
    for (const p of spawned) {
      if (this.devices.has(p.id)) continue
      this.primitiveDefs.push(p)
      const def: DeviceDef = {
        id: p.id,
        name: p.name,
        zone: p.zone && this.zones.has(p.zone) ? p.zone : defaultZone,
        pos: [...p.pos] as Vec3,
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
          hitDevices: new Set(),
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
    // Seeded bag-shuffle random model assignment for all non-target NPCs so every archetype appears!
    const npcPool: ModelArchetype[] = ['office', 'delivery', 'police', 'woman', 'passer']
    const npcRand = mulberry32(((this.seed * 2654435761) ^ 0x51a7c3) >>> 0)
    const shuffledBag = (): ModelArchetype[] => {
      const bag = [...npcPool]
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(npcRand() * (i + 1))
        ;[bag[i], bag[j]] = [bag[j], bag[i]]
      }
      return bag
    }
    let modelBag: ModelArchetype[] = []
    for (const a of this.level.actors) {
      let modelType: ModelArchetype
      if (a.target) {
        modelType = a.role === 'foreman' ? 'foreman' : a.role === 'agent' ? 'office' : 'passer'
      } else {
        if (!modelBag.length) modelBag = shuffledBag()
        modelType = modelBag.pop()!
      }
      const startPos = [...this.graph.nodes.get(a.startNode)!.pos] as Vec3
      const st: ActorState = {
        def: a,
        modelType,
        pos: startPos,
        yaw: 0,
        moving: false,
        priority: 'P4',
        scheduleIndex: 0,
        dwellLeft: a.schedule[0].dwell,
        path: [a.startNode],
        pathCursor: 0,
        heldSlot: null,
        knownHazards: new Set(),
        investigatedClues: new Set(),
        followTimer: 0,
        intentLabel: a.schedule[0].label,
        rerouteReason: '',
      }
      this.actors.set(a.id, st)
      this.actorList.push(st)
      if (a.schedule[0].slot) this.acquireSlot(a.id, a.schedule[0].slot)
      this.prevInside.set(a.id, this.computeZonesForPos(startPos))
    }
  }

  get last() {
    return this.next - 1
  }

  get casualties() {
    let n = 0
    for (const a of this.actorList) if (!a.def.target && this.dead.has(a.def.id)) n++
    return n
  }

  get targetsDead() {
    let n = 0
    for (const a of this.actorList) if (a.def.target && this.dead.has(a.def.id)) n++
    return n
  }

  get targetsTotal() {
    let n = 0
    for (const a of this.actorList) if (a.def.target) n++
    return n
  }

  /**
   * False-deadlock-safe exhaustion detection (SPEC §6.3, AT-17).
   * Returns true ONLY when an alive target has zero remaining configured opportunities
   * and no pending/active events or temporary cooldowns that could still eliminate them.
   */
  get lost(): boolean {
    if (this.rank) return false
    const hasPendingFor = (ids: DeviceId[]) =>
      ids.some((id) => {
        const d = this.devices.get(id)
        if (!d) return false
        if (d.preparingUntil !== undefined) return true
        return this.queue.some(
          (o) => o.device === id && (o.status === 'waiting' || o.status === 'scheduled'),
        )
      })

    for (const a of this.actorList) {
      if (!a.def.target || this.dead.has(a.def.id)) continue
      const id = a.def.id
      if (id === 'T1') {
        const crane = this.devices.get('CRANE')
        const craneAvail = !!crane && (!crane.used || crane.preparingUntil !== undefined)
        const traffic = this.devices.get('TRAFFIC')
        const trafficAvail = !!traffic && (!traffic.def.consumable || !traffic.used)
        // L4 route still possible if T2 is alive OR T1 is currently panicking toward road / inside road
        const l4Possible =
          trafficAvail &&
          (!this.dead.has('T2') ||
            this.incidents.some(
              (i) => i.victimId === 'T2' && i.expiresAt >= this.next && !i.witnessedBy.has('T1'),
            ) ||
            a.priority === 'P1' ||
            this.insideZone('T1', 'Z_ROAD'))
        if (!craneAvail && !l4Possible && !hasPendingFor(['CRANE', 'TRAFFIC'])) return true
      } else if (id === 'T2') {
        const hyd = this.devices.get('HYDRANT')
        const pow = this.devices.get('POWERBOX')
        const waterOk = this.waterActive || (!!hyd && (!hyd.used || hyd.preparingUntil !== undefined))
        const powOk =
          !!pow &&
          (!pow.def.consumable ||
            !pow.used ||
            pow.preparingUntil !== undefined ||
            this.powerLiveUntil >= this.next)
        if (!(waterOk && powOk) && !hasPendingFor(['HYDRANT', 'POWERBOX'])) return true
      } else if (id === 'T3') {
        const guard = this.devices.get('SAW_GUARD')
        const paint = this.devices.get('PAINT')
        const guardOk =
          this.sawExposed || (!!guard && (!guard.used || guard.preparingUntil !== undefined))
        const paintOk = this.paintActiveUntil >= this.next || (!!paint && !paint.used) || !!a.slip
        if (!(guardOk && paintOk) && !hasPendingFor(['SAW_GUARD', 'PAINT'])) return true
      }
    }
    return false
  }

  private computeZonesForPos(pos: Vec3): Set<string> {
    const inside = new Set<string>()
    for (const z of this.level.zones) {
      if (Math.abs(pos[0] - z.x) <= z.w / 2 && Math.abs(pos[2] - z.z) <= z.d / 2) inside.add(z.id)
    }
    return inside
  }

  insideZone(actorId: string, zoneId: string): boolean {
    if (this.dead.has(actorId)) return false
    const a = this.actors.get(actorId)
    const z = this.zones.get(zoneId)
    if (!a || !z) return false
    return Math.abs(a.pos[0] - z.x) <= z.w / 2 && Math.abs(a.pos[2] - z.z) <= z.d / 2
  }

  deviceUnavailable(id: DeviceId, checkRequires = false): string {
    const d = this.devices.get(id)
    if (!d) return '未知机关'
    if (d.preparingUntil !== undefined) return '准备中，无法撤销'
    if (d.def.consumable && d.used) return '机关已使用'
    if (!d.def.consumable && this.next < d.cooldownUntil) {
      return `冷却中（剩余 ${fmtSec(d.cooldownUntil - this.next)} 秒）`
    }
    if (checkRequires && d.def.requires) {
      if (d.def.requires === 'CLAMP' && !this.clampLoosened) return '卡扣未松开，吊臂无法释放'
    }
    return ''
  }

  private acquireSlot(actorId: string, slotId: string): boolean {
    const holder = this.slots.get(slotId)
    if (holder && holder !== actorId) return false
    this.releaseSlot(actorId)
    this.slots.set(slotId, actorId)
    this.actors.get(actorId)!.heldSlot = slotId
    return true
  }

  /** Unified slot release path for completion, interruption, and death (ADR-005, AT-13). */
  releaseSlot(actorId: string) {
    const a = this.actors.get(actorId)
    if (!a || !a.heldSlot) return
    if (this.slots.get(a.heldSlot) === actorId) this.slots.delete(a.heldSlot)
    a.heldSlot = null
  }

  private log(
    kind: string,
    source: string,
    message: string,
    affected: string[] = [],
    parents: number[] = [],
    extra?: { zone?: string; accident?: number; deathType?: DeathType },
  ): number {
    const id = this.events.length + 1
    this.events.push({
      id,
      tick: this.next,
      kind,
      source,
      affected,
      parents,
      message,
      zone: extra?.zone,
      accident: extra?.accident,
      deathType: extra?.deathType,
    })
    return id
  }

  draft(): BlockPlan[] {
    return this.queue.map((o) => ({
      device: o.device,
      delay: o.delay,
      trigger: structuredClone(o.trigger),
      keep: o.id,
    }))
  }

  private detectCycles(plans: BlockPlan[]): string | null {
    const edges = new Map<string, Set<string>>()
    for (const p of plans) {
      if (p.trigger.kind !== 'event') continue
      if (p.trigger.source === p.device) return '禁止自触发循环'
      if (!edges.has(p.trigger.source)) edges.set(p.trigger.source, new Set())
      edges.get(p.trigger.source)!.add(p.device)
    }
    const state = new Map<string, 1 | 2>() // 1=visiting, 2=done
    const dfs = (u: string): boolean => {
      state.set(u, 1)
      for (const v of edges.get(u) ?? []) {
        const s = state.get(v)
        if (s === 1) return true
        if (!s && dfs(v)) return true
      }
      state.set(u, 2)
      return false
    }
    for (const u of edges.keys()) {
      if (!state.has(u) && dfs(u)) return '检测到循环事件绑定'
    }
    return null
  }

  /**
   * Atomically validate and commit the draft plan list.
   * - Kept orders preserve their absolute due tick and event ancestry even when reordered.
   * - Cycle checks prevent self-triggering and mutual event loops (AT-12).
   */
  submit(plans: BlockPlan[]) {
    if (this.rank) throw Error('本局已结束')
    const cycleErr = this.detectCycles(plans)
    if (cycleErr) throw Error(cycleErr)

    let seq = this.serial
    const kept = new Set<number>()
    const nextQueue: BlockOrder[] = plans.map((p) => {
      if (p.keep !== undefined) {
        const old = this.queue.find((o) => o.id === p.keep)
        if (
          !old ||
          kept.has(old.id) ||
          old.device !== p.device ||
          old.delay !== p.delay ||
          JSON.stringify(old.trigger) !== JSON.stringify(p.trigger)
        ) {
          throw Error('预约已变化，请重新编辑')
        }
        kept.add(old.id)
        return old
      }

      if (!this.devices.has(p.device)) throw Error('无效机关: ' + p.device)
      if (!Number.isSafeInteger(p.delay) || p.delay < 0 || p.delay % 6 !== 0)
        throw Error('请以 0.1 秒为单位设置非负延时')

      const d = this.devices.get(p.device)!
      if (d.def.consumable && d.used) throw Error(d.def.name + '已使用')

      if (p.trigger.kind === 'enter') {
        const a = this.actors.get(p.trigger.actor)
        if (!a || this.dead.has(p.trigger.actor)) throw Error('条件角色不可用')
        if (!this.zones.has(p.trigger.zone)) throw Error('条件区域无效')
      } else if (p.trigger.kind === 'event') {
        const validSource =
          this.devices.has(p.trigger.source as DeviceId) || this.actors.has(p.trigger.source)
        if (!validSource) throw Error('事件来源无效')
      } else if (p.trigger.kind !== 'timed') {
        throw Error('未知触发类型')
      }

      const id = ++seq
      const due = p.trigger.kind === 'timed' ? this.next + p.delay : undefined
      return {
        device: p.device,
        delay: p.delay,
        trigger: structuredClone(p.trigger),
        id,
        due,
        status: due !== undefined ? 'scheduled' : 'waiting',
      }
    })

    for (const old of this.queue) {
      if (!kept.has(old.id)) {
        old.status = 'cancelled'
        old.reason = '玩家取消'
        this.orderLog.push(old)
        this.log('cancel', old.device, `已取消 #${old.id}`)
      }
    }
    for (const o of nextQueue) {
      if (!kept.has(o.id)) {
        const desc =
          o.trigger.kind === 'timed'
            ? `排期第 ${o.due} 步`
            : o.trigger.kind === 'enter'
              ? `${o.trigger.actor} 进入 ${o.trigger.zone} 后 ${fmtSec(o.delay)} 秒`
              : `${o.trigger.source}:${o.trigger.event} 后 ${fmtSec(o.delay)} 秒`
        this.log('submit', o.device, `#${o.id} ${desc}`)
      }
    }

    this.serial = seq
    this.queue = nextQueue
    this.inputs.push({ tick: this.next, plans: structuredClone(plans) })
    if (this.next === 0) {
      this.opening = nextQueue.map(({ device, delay, trigger }) => ({
        device,
        delay,
        trigger: structuredClone(trigger),
      }))
    }
  }

  dismissOrderLog(orderId: number) {
    this.orderLog = this.orderLog.filter((o) => o.id !== orderId)
  }

  private startOrder(o: BlockOrder) {
    const reason = this.deviceUnavailable(o.device, true)
    if (reason) {
      o.status = 'rejected'
      o.reason = reason
      this.orderLog.push(o)
      this.log('reject', o.device, `#${o.id} ${reason}`)
      return
    }
    const d = this.devices.get(o.device)!
    const parents = o.cause ? [o.cause] : []
    const startEv = this.log('start', o.device, `#${o.id} ${d.def.name}启动`, [], parents)
    o.status = 'started'
    o.startedTick = this.next
    d.preparingUntil = this.next + d.def.prepare
    d.prepareStartEventId = startEv
    d.prepareOrderId = o.id
    this.orderLog.push(o)
  }

  private resolveDevice(
    d: DeviceRuntime,
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
  ) {
    const startEv = d.prepareStartEventId!
    const orderId = d.prepareOrderId
    d.preparingUntil = undefined
    d.prepareStartEventId = undefined
    d.prepareOrderId = undefined

    const ord = this.orderLog.find((o) => o.id === orderId)
    if (ord) {
      ord.status = 'completed'
      ord.effectTick = this.next
    }

    if (d.def.consumable) d.used = true
    if (d.def.cooldown > 0) d.cooldownUntil = this.next + d.def.cooldown

    const id = d.def.id
    if (id === 'CLAMP') {
      this.clampLoosened = true
      const ev = this.log('activated', 'CLAMP', '钢管捆扎卡扣已松开', [], [startEv], { zone: 'Z_GLASS' })
      d.lastActivatedEventId = ev
      this.clampEventId = ev
    } else if (id === 'CRANE') {
      const parents = this.clampEventId ? [this.clampEventId, startEv] : [startEv]
      const hitActors = this.actorList
        .filter((a) => this.insideZone(a.def.id, 'Z_GLASS'))
        .map((a) => a.def.id)
      const ev = this.log(
        'activated',
        'CRANE',
        hitActors.length ? '捆扎绳松脱，整捆重型钢管垂直砸落' : '钢管坠落砸地扬起烟尘，区域无人',
        hitActors,
        parents,
        { zone: 'Z_GLASS' },
      )
      d.lastActivatedEventId = ev
      const z = this.zones.get('Z_GLASS')!
      for (const aid of hitActors) {
        this.recordHit(pendingHits, aid, 'pipe_crush', ev, [...parents, ev], [z.x, 0, z.z])
      }
    } else if (id === 'HYDRANT') {
      this.waterActive = true
      const ev = this.log('activated', 'HYDRANT', '消防栓爆裂，街角形成导电水洼', [], [startEv], {
        zone: 'Z_CORNER',
      })
      d.lastActivatedEventId = ev
      this.hydrantEventId = ev
      // Add non-lethal investigate clue for nearby idle passersby
      const z = this.zones.get('Z_CORNER')!
      this.clues.push({
        id: ev,
        node: 'N_HYDRANT_SPOT',
        pos: [z.x, 0, z.z],
        expiresAt: this.next + 240,
        eventId: ev,
      })
    } else if (id === 'POWERBOX') {
      const dur = d.def.duration ?? 120
      this.powerLiveUntil = this.next + dur
      this.powerFaultActive = true
      const ev = this.log('activated', 'POWERBOX', '高压配电箱过载甩落电线', [], [startEv], {
        zone: 'Z_CORNER',
      })
      d.lastActivatedEventId = ev
      this.powerEventId = ev
      // Summon Electrician (E1) via P2 JobTask!
      this.dispatchElectrician(ev)
      // If water is also active, register visible hazard at Z_CORNER
      if (this.waterActive) {
        const z = this.zones.get('Z_CORNER')!
        this.incidents.push({
          id: ev,
          kind: 'hazard',
          pos: [z.x, 0, z.z],
          eventId: ev,
          hazardZone: 'Z_CORNER',
          expiresAt: this.powerLiveUntil,
          witnessedBy: new Set(),
        })
      }
    } else if (id === 'SAW_GUARD') {
      this.sawExposed = true
      const ev = this.log('activated', 'SAW_GUARD', '圆锯台安全护罩已撤除', [], [startEv], {
        zone: 'Z_SAW',
      })
      d.lastActivatedEventId = ev
      this.sawGuardEventId = ev
    } else if (id === 'PAINT') {
      const dur = d.def.duration ?? 360
      this.paintActiveUntil = this.next + dur
      this.paintExpired = false
      const ev = this.log('activated', 'PAINT', '油漆泼洒在木工通道，地面极其湿滑', [], [startEv], {
        zone: 'Z_PAINT',
      })
      d.lastActivatedEventId = ev
      this.paintEventId = ev
      // Trigger immediate slip for anyone already moving through Z_PAINT
      for (const a of this.actorList) {
        if (!this.dead.has(a.def.id) && !a.slip && this.insideZone(a.def.id, 'Z_PAINT')) {
          this.beginSlip(a, ev)
        }
      }
    } else if (id === 'TRAFFIC') {
      const dur = d.def.duration ?? 36
      this.truckSweepStart = this.next
      this.truckSweepUntil = this.next + dur
      const ev = this.log('activated', 'TRAFFIC', '红绿灯强行切换，失控货车冲向斑马线', [], [startEv], {
        zone: 'Z_ROAD',
      })
      d.lastActivatedEventId = ev
      this.truckEventId = ev
    } else if (id === 'BARRICADE') {
      d.toggled = !d.toggled
      if (d.toggled) this.publicObstacles.add('BARRICADE')
      else this.publicObstacles.delete('BARRICADE')
      const ev = this.log(
        'activated',
        'BARRICADE',
        d.toggled ? '街角隔离栏落下，封锁广场至街角直路' : '街角隔离栏移开，恢复通行',
        [],
        [startEv],
        { zone: 'Z_CORNER' },
      )
      d.lastActivatedEventId = ev
      // Trigger repathing for all living NPCs affected by the public obstacle
      for (const a of this.actorList) {
        if (!this.dead.has(a.def.id) && !a.slip) {
          this.repathActor(a, d.toggled ? '遇到实体路障绕行' : '')
        }
      }
    } else if (d.def.primitive) {
      this.resolvePrimitive(d, startEv, pendingHits)
    }
  }

  private resolvePrimitive(
    d: DeviceRuntime,
    startEv: number,
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
  ) {
    const p = d.def.primitive!
    const t = this.next
    if (p.kind === 'rolling' && p.rolling) {
      const r = this.rollingProps.get(p.id)
      const ev = this.log('activated', p.id, `${p.name} 滚出推进`, [], [startEv])
      d.lastActivatedEventId = ev
      if (r) {
        r.active = true
        r.eventId = ev
        d.activeUntil = t + Math.ceil((r.maxDist / Math.max(0.5, r.speed)) * HZ)
      }
    } else if (p.kind === 'surface' && p.surface) {
      const s = p.surface
      const ev = this.log(
        'activated',
        p.id,
        s.explosive
          ? `${p.name} 剧烈燃爆，火焰蔓延`
          : s.tags.includes('ice')
            ? `${p.name} 泄漏液氮，地面结冰脆化`
            : s.tags.includes('oil')
              ? `${p.name} 泼洒易燃油渍`
              : `${p.name} 改变地表状态`,
        [],
        [startEv],
      )
      d.lastActivatedEventId = ev
      d.activeUntil = t + s.duration
      const patch: SurfacePatch = {
        id: `${p.id}_${t}`,
        x: p.pos[0],
        z: p.pos[2],
        w: s.w,
        d: s.d,
        tags: new Set(s.tags),
        expiresAt: t + s.duration,
        sourceEventId: ev,
        ignitedAt: s.tags.includes('fire') ? t : undefined,
        sprinklerDelay: s.sprinklerDelay ?? 36,
      }
      this.surfaces.push(patch)
      if (s.explosive) {
        for (const a of this.actorList) {
          if (this.dead.has(a.def.id)) continue
          if (Math.abs(a.pos[0] - patch.x) <= patch.w / 2 && Math.abs(a.pos[2] - patch.z) <= patch.d / 2) {
            this.recordHit(pendingHits, a.def.id, 'electrocute', ev, [startEv, ev], [...a.pos] as Vec3)
          }
        }
      }
    } else if (p.kind === 'domino' && p.domino) {
      const dom = this.dominoes.get(p.id)
      const dm = p.domino
      const hitActors = this.actorList
        .filter(
          (a) =>
            !this.dead.has(a.def.id) &&
            Math.abs(a.pos[0] - dm.fallX) <= dm.fallW / 2 &&
            Math.abs(a.pos[2] - dm.fallZ) <= dm.fallD / 2,
        )
        .map((a) => a.def.id)
      const ev = this.log(
        'activated',
        p.id,
        `${p.name} 倾倒坍塌，封锁通行并迫使绕路`,
        hitActors,
        [startEv],
      )
      d.lastActivatedEventId = ev
      if (dom) {
        dom.fallen = true
        dom.fallenAt = t
        dom.eventId = ev
      }
      for (const aid of hitActors) {
        this.recordHit(pendingHits, aid, 'crush', ev, [startEv, ev], [dm.fallX, 0, dm.fallZ])
      }
      if (dm.obstacleId) {
        this.publicObstacles.add(dm.obstacleId)
        for (const a of this.actorList) {
          if (!this.dead.has(a.def.id) && !a.slip) {
            this.repathActor(a, `${p.name}倒塌阻路，重新寻路`)
          }
        }
      }
      if (dm.nextDominoId && this.devices.has(dm.nextDominoId)) {
        this.pendingDominoes.push({ id: dm.nextDominoId, at: t + 18, causeEventId: ev })
      }
    } else if (p.kind === 'noise' && p.noise) {
      const n = p.noise
      const ev = this.log('noise', p.id, `${p.name} 发出清脆声响，吸引附近人员查看`, [], [startEv])
      d.lastActivatedEventId = ev
      this.noiseWaves.push({ id: ev, pos: [...p.pos] as Vec3, radius: n.radius, tick: t, expiresAt: t + 60 })
      // Pull nearby living P4 NPCs (including targets!) into P3 Investigate toward lureNode
      for (const a of this.actorList) {
        if (this.dead.has(a.def.id) || a.priority !== 'P4' || a.slip) continue
        if (a.investigatedClues.has(ev)) continue
        if (dist2(a.pos, p.pos) <= n.radius) {
          a.investigatedClues.add(ev)
          this.releaseSlot(a.def.id)
          a.priority = 'P3'
          a.investigate = { node: n.lureNode, dwellLeft: n.dwell, arrived: false, clueId: ev }
          a.intentLabel = `被${p.name}声响吸引，前往查看`
          a.rerouteReason = `听到 ${p.name} 异响（P3 调查）`
          this.assignPathTo(a, n.lureNode)
          this.log('investigate', a.def.id, `${a.def.name} 被 ${p.name} 声响吸引前往调查`, [a.def.id], [ev])
        }
      }
    }
  }

  private triggerChainDevice(
    targetId: DeviceId,
    causeEventId: number,
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
  ) {
    const target = this.devices.get(targetId)
    if (!target) return
    if (this.deviceUnavailable(targetId, true)) return
    const startEv = this.log('start', targetId, `连锁触发 · ${target.def.name}启动`, [], [causeEventId])
    target.preparingUntil = this.next + target.def.prepare
    target.prepareStartEventId = startEv
    if (target.def.prepare === 0) this.resolveDevice(target, pendingHits)
  }

  private stepPrimitives(
    t: number,
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
  ) {
    // 1. Delayed domino chain reactions
    if (this.pendingDominoes.length) {
      const nextPending: typeof this.pendingDominoes = []
      for (const item of this.pendingDominoes) {
        if (item.at <= t) this.triggerChainDevice(item.id, item.causeEventId, pendingHits)
        else nextPending.push(item)
      }
      this.pendingDominoes = nextPending
    }

    // 2. Rolling & impulse props
    for (const r of this.rollingProps.values()) {
      if (!r.active) continue
      const stepDist = r.speed / HZ
      const nx = r.pos[0] + r.dir[0] * stepDist
      const nz = r.pos[2] + r.dir[1] * stepDist
      // Stop on static sight blockers or map bounds
      const hitWall =
        nx < this.level.bounds.minX + 0.5 ||
        nx > this.level.bounds.maxX - 0.5 ||
        nz < this.level.bounds.minZ + 0.5 ||
        nz > this.level.bounds.maxZ - 0.5 ||
        this.level.blockers.some(
          (b) =>
            nx >= b.minX - r.radius &&
            nx <= b.maxX + r.radius &&
            nz >= b.minZ - r.radius &&
            nz <= b.maxZ + r.radius,
        )
      if (hitWall) {
        r.active = false
        this.log('impact', r.id, `${this.devices.get(r.id)!.def.name} 撞击墙体停下`, [], [r.eventId])
        continue
      }
      r.pos[0] = nx
      r.pos[2] = nz
      r.traveled += stepDist
      r.spin += stepDist / Math.max(0.25, r.radius)

      // Hit living NPCs
      for (const a of this.actorList) {
        if (this.dead.has(a.def.id) || r.hitActors.has(a.def.id)) continue
        if (dist2(a.pos, r.pos) <= r.radius + 0.45) {
          r.hitActors.add(a.def.id)
          const brittle = (this.brittleUntil.get(a.def.id) ?? -1) >= t
          if (r.lethal || brittle) {
            const ev = this.log(
              'effect',
              r.id,
              brittle
                ? `${a.def.name} 处于脆化状态，遭撞击碎裂`
                : `${this.devices.get(r.id)!.def.name} 高速撞倒 ${a.def.name}`,
              [a.def.id],
              [r.eventId],
            )
            this.recordHit(pendingHits, a.def.id, 'crush', ev, [r.eventId, ev], [...a.pos] as Vec3)
          } else {
            // Non-lethal impulse knockback & panic
            a.pos[0] += r.dir[0] * 0.8
            a.pos[2] += r.dir[1] * 0.8
            this.log('bump', a.def.id, `${a.def.name} 被滚动物体撞开`, [a.def.id], [r.eventId])
          }
        }
      }

      // Hit other interactive devices / props -> secondary chain reaction!
      for (const [otherId, other] of this.devices) {
        if (otherId === r.id || r.hitDevices.has(otherId)) continue
        if (dist2(other.def.pos, r.pos) <= r.radius + 0.95) {
          r.hitDevices.add(otherId)
          if (!this.deviceUnavailable(otherId, true)) {
            this.log(
              'chain',
              r.id,
              `${this.devices.get(r.id)!.def.name} 撞击触发 ${other.def.name}`,
              [],
              [r.eventId],
            )
            this.triggerChainDevice(otherId, r.eventId, pendingHits)
          }
        }
      }

      if (r.traveled >= r.maxDist) r.active = false
    }

    // 3. Unified Surface & Element Chemistry (oil -> fire -> sprinkler -> wet + electric; ice -> brittle)
    for (let i = this.surfaces.length - 1; i >= 0; i--) {
      if (this.surfaces[i].expiresAt < t) this.surfaces.splice(i, 1)
    }

    const overlaps = (a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }) =>
      Math.abs(a.x - b.x) <= (a.w + b.w) / 2 && Math.abs(a.z - b.z) <= (a.d + b.d) / 2

    const zCorner = this.zones.get('Z_CORNER')
    for (const patch of this.surfaces) {
      // Coupling with live POWERBOX spark at Z_CORNER
      if (zCorner && this.powerLiveUntil >= t && this.powerEventId && overlaps(patch, zCorner)) {
        if (patch.tags.has('oil') && !patch.tags.has('fire')) {
          patch.tags.add('fire')
          patch.ignitedAt = t
          const ev = this.log('ignite', 'POWERBOX', '配电箱火花引燃地面油渍！', [], [patch.sourceEventId, this.powerEventId])
          patch.sourceEventId = ev
        }
        if (patch.tags.has('wet')) {
          patch.tags.add('electric')
        }
      }

      // Fire spreads to overlapping oil patches after 12-tick delay
      if (patch.tags.has('fire') && patch.ignitedAt !== undefined && t >= patch.ignitedAt + 12) {
        for (const other of this.surfaces) {
          if (other !== patch && other.tags.has('oil') && !other.tags.has('fire') && overlaps(patch, other)) {
            other.tags.add('fire')
            other.ignitedAt = t
            const ev = this.log('ignite', patch.id, '火焰延迟蔓延点燃相邻油渍', [], [patch.sourceEventId, other.sourceEventId])
            other.sourceEventId = ev
          }
        }
      }

      // Fire triggers overhead smoke sprinkler -> puts out fire and turns surface wet (conductive!)
      if (
        patch.tags.has('fire') &&
        !patch.sprinklerTriggered &&
        patch.ignitedAt !== undefined &&
        t >= patch.ignitedAt + (patch.sprinklerDelay ?? 36)
      ) {
        patch.sprinklerTriggered = true
        patch.tags.delete('fire')
        patch.tags.add('sprinkler')
        patch.tags.add('wet')
        const ev = this.log('sprinkler', patch.id, '烟感喷淋启动，灭火并形成大面积导电水渍', [], [patch.sourceEventId])
        patch.sourceEventId = ev
        if (zCorner && overlaps(patch, zCorner)) {
          this.waterActive = true
          if (!this.hydrantEventId) this.hydrantEventId = ev
        }
      }

      // Actor interactions with surface patch
      for (const a of this.actorList) {
        if (this.dead.has(a.def.id)) continue
        const inside =
          Math.abs(a.pos[0] - patch.x) <= patch.w / 2 && Math.abs(a.pos[2] - patch.z) <= patch.d / 2
        if (!inside) continue

        if (patch.tags.has('fire')) {
          this.recordHit(pendingHits, a.def.id, 'electrocute', patch.sourceEventId, [patch.sourceEventId], [...a.pos] as Vec3)
          continue
        }
        if (patch.tags.has('wet') && patch.tags.has('electric')) {
          const parents = this.powerEventId
            ? [patch.sourceEventId, this.powerEventId]
            : [patch.sourceEventId]
          this.recordHit(pendingHits, a.def.id, 'electrocute', patch.sourceEventId, parents, [...a.pos] as Vec3)
          continue
        }
        if (patch.tags.has('ice')) {
          const wasBrittle = (this.brittleUntil.get(a.def.id) ?? -1) >= t
          this.brittleUntil.set(a.def.id, t + 300)
          if (!wasBrittle) {
            this.log('brittle', a.def.id, `${a.def.name} 踏入液氮冰面，身体脆化打滑`, [a.def.id], [patch.sourceEventId])
          }
          // Slip forward along facing direction; if brittle & hits wall/saw -> shatter!
          const sx = a.pos[0] + Math.sin(a.yaw) * 0.06
          const sz = a.pos[2] + Math.cos(a.yaw) * 0.06
          const hitObs = this.level.blockers.some(
            (b) => sx >= b.minX - 0.3 && sx <= b.maxX + 0.3 && sz >= b.minZ - 0.3 && sz <= b.maxZ + 0.3,
          )
          if (hitObs) {
            const ev = this.log('effect', patch.id, `${a.def.name} 结冰脆化后撞击硬物碎裂`, [a.def.id], [patch.sourceEventId])
            this.recordHit(pendingHits, a.def.id, 'crush', ev, [patch.sourceEventId, ev], [...a.pos] as Vec3)
          }
        } else if (patch.tags.has('oil') && a.moving) {
          // Slight oil slide nudge
          a.pos[0] += Math.sin(a.yaw) * 0.025
          a.pos[2] += Math.cos(a.yaw) * 0.025
        }
      }
    }

    // Expire visual noise waves
    for (let i = this.noiseWaves.length - 1; i >= 0; i--) {
      if (this.noiseWaves[i].expiresAt < t) this.noiseWaves.splice(i, 1)
    }
  }

  /** Export current simulation run as a reproducible regression baseline (ADR-003 / record:m2 contract). */
  exportBaseline(name = '录制通关路线'): RegressionBaseline {
    return {
      id: `baseline-${this.seed}-${Date.now()}`,
      name,
      seed: this.seed,
      mode: this.mode,
      commands: structuredClone(this.inputs),
      expected: {
        finishTick: this.last,
        rank: this.rank,
        casualties: this.casualties,
        deaths: this.events.filter((e) => e.kind === 'death').map((e) => e.source),
      },
    }
  }

  private dispatchElectrician(causeEventId: number) {
    const elec = this.actorList.find((a) => a.def.job === 'electrician' && !this.dead.has(a.def.id))
    if (!elec) return
    if (elec.priority === 'P0' || elec.priority === 'P1') return
    if (elec.priority === 'P2') return // Same priority keeps current active task (SPEC §5.1)
    if (this.slots.has('POWERBOX_SLOT') && this.slots.get('POWERBOX_SLOT') !== elec.def.id) return
    this.releaseSlot(elec.def.id)
    this.acquireSlot(elec.def.id, 'POWERBOX_SLOT')
    elec.priority = 'P2'
    elec.investigate = undefined
    elec.job = {
      slot: 'POWERBOX_SLOT',
      node: 'N_POWER_SLOT',
      dwellLeft: 180,
      arrived: false,
      causeEventId,
    }
    elec.intentLabel = '前往配电箱检修故障'
    elec.rerouteReason = '配电箱跳闸，职业响应'
    this.assignPathTo(elec, 'N_POWER_SLOT')
    this.log('job', elec.def.id, `${elec.def.name} 前往配电箱检修`, [elec.def.id], [causeEventId])
  }

  private beginSlip(a: ActorState, paintEventId: number) {
    const sawPos = [...this.graph.nodes.get('N_SAW')!.pos] as Vec3
    this.releaseSlot(a.def.id)
    a.slip = {
      progress: 0,
      duration: 18,
      from: [...a.pos] as Vec3,
      to: sawPos,
      causeEventId: paintEventId,
    }
    a.intentLabel = '踩到油漆失控滑向圆锯台！'
    a.rerouteReason = '地面油漆湿滑，路线失控'
    this.log('slip', a.def.id, `${a.def.name} 踩滑失控冲向圆锯台`, [a.def.id], [paintEventId], {
      zone: 'Z_PAINT',
    })
  }

  private recordHit(
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
    actorId: string,
    type: DeathType,
    accident: number,
    parents: number[],
    pos: Vec3,
  ) {
    if (this.dead.has(actorId)) return
    const existing = pendingHits.get(actorId)
    if (existing) {
      // Same actor hit multiple times in the same tick: count ONCE, retain ALL direct causes (SPEC §3.2, AT-15)
      for (const p of parents) if (!existing.parents.includes(p)) existing.parents.push(p)
    } else {
      pendingHits.set(actorId, { type, accident, parents: [...new Set(parents)], pos: [...pos] as Vec3 })
    }
  }

  assignPathTo(a: ActorState, targetNodeId: string): boolean {
    const startNodeId = nearestNode(this.graph, a.pos)
    const path = findPath(this.graph, startNodeId, targetNodeId, {
      publicObstacles: this.publicObstacles,
      knownHazards: a.knownHazards,
    })
    if (!path) return false
    a.path = path
    a.pathCursor = path.length > 1 && dist3(a.pos, this.graph.nodes.get(path[0])!.pos) < 0.25 ? 1 : 0
    return true
  }

  private repathActor(a: ActorState, reason: string) {
    const goal = a.path[a.path.length - 1]
    if (!goal) return
    const ok = this.assignPathTo(a, goal)
    if (ok && reason) {
      a.rerouteReason = reason
    } else if (!ok) {
      // Unreachable -> switch to fallback node (SPEC §5.1)
      if (this.assignPathTo(a, a.def.fallbackNode)) {
        a.rerouteReason = '原路线受阻，转向备用点'
      }
    }
  }

  /** Helper to compute path preview (world positions) for Reaper Vision */
  getIntentPath(actorId: string): Vec3[] {
    const a = this.actors.get(actorId)
    if (!a || this.dead.has(actorId)) return []
    if (a.slip) return [[...a.pos] as Vec3, [...a.slip.to] as Vec3]
    const pts: Vec3[] = [[...a.pos] as Vec3]
    for (let i = a.pathCursor; i < a.path.length; i++) {
      const n = this.graph.nodes.get(a.path[i])
      if (n) pts.push([...n.pos] as Vec3)
    }
    return pts
  }

  private stepActor(
    a: ActorState,
    pendingHits: Map<string, { type: DeathType; accident: number; parents: number[]; pos: Vec3 }>,
  ) {
    if (this.dead.has(a.def.id)) {
      a.moving = false
      return
    }

    // 1. Handle active L3 slip slide
    if (a.slip) {
      a.slip.progress++
      const r = Math.min(1, a.slip.progress / a.slip.duration)
      a.pos[0] = a.slip.from[0] + (a.slip.to[0] - a.slip.from[0]) * r
      a.pos[1] = a.slip.from[1] + (a.slip.to[1] - a.slip.from[1]) * r
      a.pos[2] = a.slip.from[2] + (a.slip.to[2] - a.slip.from[2]) * r
      a.yaw = Math.atan2(a.slip.to[0] - a.slip.from[0], a.slip.to[2] - a.slip.from[2])
      a.moving = true
      if (a.slip.progress >= a.slip.duration) {
        const paintCause = a.slip.causeEventId
        a.slip = undefined
        if (this.sawExposed) {
          const parents = this.sawGuardEventId ? [paintCause, this.sawGuardEventId] : [paintCause]
          const z = this.zones.get('Z_SAW')!
          const acc = this.log(
            'effect',
            'SAW_GUARD',
            `${a.def.name} 失控撞入暴露圆锯`,
            [a.def.id],
            parents,
            {
              zone: 'Z_SAW',
            },
          )
          this.recordHit(pendingHits, a.def.id, 'bisect', acc, [...parents, acc], [z.x, 0, z.z])
        } else {
          // Negative control L3: guard is intact! Actor bumps harmlessly and reroutes to fallback.
          this.log(
            'bump',
            a.def.id,
            `${a.def.name} 撞上圆锯护罩未受伤，转向备用点`,
            [a.def.id],
            [paintCause],
            {
              zone: 'Z_SAW',
            },
          )
          a.knownHazards.add('Z_PAINT')
          a.rerouteReason = '圆锯护罩阻挡，返回安全点'
          a.intentLabel = '返回备用点'
          this.assignPathTo(a, a.def.fallbackNode)
        }
      }
      return
    }

    // 2. Check P3 Investigate clues if currently in P4 Routine
    if (a.priority === 'P4' && !a.def.target) {
      for (const clue of this.clues) {
        if (this.next > clue.expiresAt) continue
        if (a.investigatedClues.has(clue.id)) continue
        if (dist2(a.pos, clue.pos) <= 7.5 && hasLineOfSight(a.pos, clue.pos, this.level.blockers, 7.5)) {
          a.investigatedClues.add(clue.id)
          this.releaseSlot(a.def.id)
          a.priority = 'P3'
          a.investigate = { node: clue.node, dwellLeft: 60, arrived: false, clueId: clue.id }
          a.intentLabel = '察觉异响，前往查看'
          a.rerouteReason = '调查附近异响线索'
          this.assignPathTo(a, clue.node)
          break
        }
      }
    }

    // 3. Determine active movement speed & arrival handling by priority
    const speed = a.priority === 'P1' ? 4.2 : a.def.speed
    const arrived = this.advanceAlongPath(a, speed)

    if (a.priority === 'P1' && a.panic) {
      if (arrived) {
        a.moving = false
        a.intentLabel = '在安全点惊魂未定'
        a.panic.calmLeft--
        if (a.panic.calmLeft <= 0) {
          a.panic = undefined
          a.priority = 'P4'
          a.rerouteReason = '情绪平复，恢复日程'
          this.resumeRoutine(a)
        }
      }
      return
    }

    if (a.priority === 'P2' && a.job) {
      if (arrived) {
        a.job.arrived = true
        a.moving = false
        a.intentLabel = '正在检修高压配电箱'
        a.job.dwellLeft--
        if (a.job.dwellLeft <= 0) {
          this.powerFaultActive = false
          this.releaseSlot(a.def.id)
          this.log(
            'job_done',
            a.def.id,
            `${a.def.name} 完成配电箱检修并释放站位`,
            [a.def.id],
            [a.job.causeEventId],
          )
          a.job = undefined
          a.priority = 'P4'
          a.rerouteReason = ''
          this.resumeRoutine(a)
        }
      }
      return
    }

    if (a.priority === 'P3' && a.investigate) {
      if (arrived) {
        a.investigate.arrived = true
        a.moving = false
        a.intentLabel = '查看异常情况'
        a.investigate.dwellLeft--
        if (a.investigate.dwellLeft <= 0) {
          a.investigate = undefined
          a.priority = 'P4'
          a.rerouteReason = '排查完毕，恢复日程'
          this.resumeRoutine(a)
        }
      }
      return
    }

    // 4. P4 Routine schedule (including follow + fallback on lost target)
    const stop = a.def.schedule[a.scheduleIndex]
    if (stop.follow) {
      const followed = this.actors.get(stop.follow)
      if (!followed || this.dead.has(stop.follow)) {
        // Follow target lost -> fall back cleanly to fallbackNode (SPEC §5.1, AT-13)!
        this.log('fallback', a.def.id, `${a.def.name} 失去跟随目标 ${stop.follow}，返回拍摄点`, [
          a.def.id,
        ])
        a.scheduleIndex = 0
        a.dwellLeft = a.def.schedule[0].dwell
        a.intentLabel = a.def.schedule[0].label
        a.rerouteReason = `跟随对象 ${stop.follow} 失效，回到备用拍摄点`
        this.assignPathTo(a, a.def.fallbackNode)
        return
      }
      a.intentLabel = stop.label
      a.dwellLeft--
      a.followTimer--
      if (a.followTimer <= 0 || arrived) {
        a.followTimer = 30
        const targetNode = nearestNode(this.graph, followed.pos)
        if (!this.assignPathTo(a, targetNode)) {
          this.assignPathTo(a, a.def.fallbackNode)
        }
      }
      if (a.dwellLeft <= 0) {
        this.advanceSchedule(a)
      }
      return
    }

    if (arrived) {
      if (stop.slot && a.heldSlot !== stop.slot) {
        if (!this.acquireSlot(a.def.id, stop.slot)) {
          // Slot occupied -> switch to fallback or next stop cleanly
          a.rerouteReason = '交互站位被占用，转向备用点'
          this.advanceSchedule(a)
          return
        }
      }
      a.moving = false
      a.intentLabel = stop.label
      a.dwellLeft--
      if (a.dwellLeft <= 0) {
        this.releaseSlot(a.def.id)
        this.advanceSchedule(a)
      }
    }
  }

  private resumeRoutine(a: ActorState) {
    const stop = a.def.schedule[a.scheduleIndex]
    a.intentLabel = stop.label
    if (stop.follow && this.dead.has(stop.follow)) {
      a.scheduleIndex = 0
      a.dwellLeft = a.def.schedule[0].dwell
      a.intentLabel = a.def.schedule[0].label
      this.assignPathTo(a, a.def.fallbackNode)
      return
    }
    const goal = stop.node
    if (!this.assignPathTo(a, goal)) {
      // Current schedule node is blocked/avoided -> skip to next reachable stop or fallback
      this.advanceSchedule(a)
    }
  }

  private advanceSchedule(a: ActorState) {
    const len = a.def.schedule.length
    for (let tries = 0; tries < len; tries++) {
      a.scheduleIndex = (a.scheduleIndex + 1) % len
      const stop = a.def.schedule[a.scheduleIndex]
      a.dwellLeft = stop.dwell
      a.intentLabel = stop.label
      if (stop.follow) {
        if (this.dead.has(stop.follow)) {
          this.log('fallback', a.def.id, `${a.def.name} 失去跟随目标 ${stop.follow}，返回拍摄点`, [
            a.def.id,
          ])
          a.rerouteReason = `跟随对象 ${stop.follow} 失效，回到备用拍摄点`
          continue
        }
        a.followTimer = 0
        const targetNode = nearestNode(this.graph, this.actors.get(stop.follow)!.pos)
        if (this.assignPathTo(a, targetNode)) return
      } else {
        if (this.assignPathTo(a, stop.node)) return
      }
    }
    this.assignPathTo(a, a.def.fallbackNode)
  }

  private advanceAlongPath(a: ActorState, speed: number): boolean {
    if (a.pathCursor >= a.path.length) return true
    const stepDist = speed / HZ
    let remaining = stepDist
    while (remaining > 1e-6 && a.pathCursor < a.path.length) {
      const target = this.graph.nodes.get(a.path[a.pathCursor])!.pos
      const dx = target[0] - a.pos[0]
      const dy = target[1] - a.pos[1]
      const dz = target[2] - a.pos[2]
      const d = Math.hypot(dx, dy, dz)
      if (d <= remaining + 1e-6) {
        a.pos[0] = target[0]
        a.pos[1] = target[1]
        a.pos[2] = target[2]
        if (d > 1e-4) a.yaw = Math.atan2(dx, dz)
        remaining -= d
        a.pathCursor++
      } else {
        const ratio = remaining / d
        a.pos[0] += dx * ratio
        a.pos[1] += dy * ratio
        a.pos[2] += dz * ratio
        a.yaw = Math.atan2(dx, dz)
        a.moving = true
        return false
      }
    }
    a.moving = a.pathCursor < a.path.length
    return a.pathCursor >= a.path.length
  }

  private checkPerception() {
    for (const inc of this.incidents) {
      if (this.next > inc.expiresAt) continue
      for (const a of this.actorList) {
        if (this.dead.has(a.def.id)) continue
        if (inc.witnessedBy.has(a.def.id)) continue
        if (inc.victimId === a.def.id) continue
        // Unobstructed LOS check within 11.5m (L4 positive vs negative control!)
        if (!hasLineOfSight(a.pos, inc.pos, this.level.blockers, 11.5)) continue
        inc.witnessedBy.add(a.def.id)

        if (inc.hazardZone) {
          a.knownHazards.add(inc.hazardZone)
          if (!a.slip) this.repathActor(a, `察觉危险区域 ${inc.hazardZone}，主动绕行`)
        }

        if (inc.kind === 'death' && a.priority !== 'P1' && !a.slip) {
          // Interrupt P2/P3/P4 and release any occupied slot! (AT-13)
          this.releaseSlot(a.def.id)
          a.job = undefined
          a.investigate = undefined
          a.priority = 'P1'
          const wEv = this.log(
            'witness',
            a.def.id,
            `${a.def.name} 目击 ${inc.victimId} 遇难，恐慌逃离`,
            [a.def.id],
            [inc.eventId],
          )
          a.panic = { calmLeft: 180, causeEventId: wEv }
          a.intentLabel = '恐慌逃往安全点！'
          a.rerouteReason = `目击 ${inc.victimId} 遇难，恐慌改道`
          this.assignPathTo(a, a.def.safeNode)
        }
      }
    }
  }

  /** Causal DAG check: does this dead target have >= 2 distinct activated interactive devices in ancestry? (AT-15) */
  private hasValidChainForTarget(targetId: string): boolean {
    const a = this.actors.get(targetId)
    if (!a?.death) return false
    const visited = new Set<number>()
    const stack = [...a.death.parents]
    const devices = new Set<string>()
    while (stack.length) {
      const id = stack.pop()!
      if (visited.has(id)) continue
      visited.add(id)
      const ev = this.events[id - 1]
      if (!ev) continue
      if (
        (ev.kind === 'activated' || ev.kind === 'effect' || ev.kind === 'start') &&
        this.devices.has(ev.source as DeviceId)
      ) {
        devices.add(ev.source)
      }
      for (const p of ev.parents) stack.push(p)
    }
    return devices.size >= 2
  }

  /** Advance the entire M2 block simulation by exactly 1 deterministic 60 Hz step. */
  step() {
    if (this.rank) return
    const t = this.next
    const eventStartIdx = this.events.length
    const pendingHits = new Map<
      string,
      { type: DeathType; accident: number; parents: number[]; pos: Vec3 }
    >()

    // 1. Execute due orders in deterministic submission/reordered sequence
    const remaining: BlockOrder[] = []
    for (const o of this.queue) {
      if (o.due === t) this.startOrder(o)
      else remaining.push(o)
    }
    this.queue = remaining

    // 2. Resolve devices completing preparation on tick t
    for (const d of this.devices.values()) {
      if (d.preparingUntil === t) this.resolveDevice(d, pendingHits)
    }

    // Expire wet paint if past active duration
    if (this.paintActiveUntil >= 0 && t > this.paintActiveUntil) {
      this.paintActiveUntil = -1
      this.paintExpired = true
    }

    // 2b. Step continuous two-way traffic obeying the traffic light (or surging on player override!)
    const overrideActive = t >= this.truckSweepStart && t <= this.truckSweepUntil && !!this.truckEventId
    this.trafficLightPhase = overrideActive ? 'override' : t % 420 < 220 ? 'green' : 'red'
    const zRoad = this.zones.get('Z_ROAD')
    const pedOnCrosswalk =
      !overrideActive &&
      !!zRoad &&
      this.actorList.some(
        (a) =>
          !this.dead.has(a.def.id) &&
          Math.abs(a.pos[0] - zRoad.x) <= zRoad.w / 2 + 0.5 &&
          Math.abs(a.pos[2] - zRoad.z) <= zRoad.d / 2 + 0.65,
      )
    const mustYield = !overrideActive && (this.trafficLightPhase === 'red' || pedOnCrosswalk)

    for (const v of this.vehicles) {
      v.prevX = v.x
      const stopLine = v.lane > 0 ? -2.2 - v.length / 2 : 5.2 + v.length / 2
      const distToStop = v.lane > 0 ? stopLine - v.x : v.x - stopLine

      // Check headway to any vehicle ahead in the same lane
      let blockedByLead = false
      for (const other of this.vehicles) {
        if (other === v || other.lane !== v.lane) continue
        const gap =
          v.lane > 0
            ? other.x - other.length / 2 - (v.x + v.length / 2)
            : v.x - v.length / 2 - (other.x + other.length / 2)
        if (gap >= -0.5 && gap < 2.6) {
          blockedByLead = true
          break
        }
      }

      const stopForSignal = mustYield && distToStop >= -0.25 && distToStop <= 4.5
      if (stopForSignal || blockedByLead) {
        // Smooth braking to stop cleanly at the stop line
        v.speed = Math.max(0, v.speed - 0.38)
        if (stopForSignal && distToStop <= 0.18) {
          v.x = stopLine
          v.speed = 0
        }
        v.stopped = v.speed < 0.08
      } else {
        const targetSpeed = overrideActive ? v.maxSpeed * 1.95 : v.maxSpeed
        v.speed = v.speed < targetSpeed ? Math.min(targetSpeed, v.speed + 0.34) : Math.max(targetSpeed, v.speed - 0.22)
        v.stopped = false
      }

      v.x += (v.lane * v.speed) / HZ

      // Wrap seamlessly around the widened road loop when clear
      if (v.lane > 0 && v.x > 19.2) {
        const clear = !this.vehicles.some((o) => o !== v && o.lane === 1 && o.x < -12.5)
        if (clear) v.x = v.prevX = -19.2
      } else if (v.lane < 0 && v.x < -19.2) {
        const clear = !this.vehicles.some((o) => o !== v && o.lane === -1 && o.x > 12.5)
        if (clear) v.x = v.prevX = 19.2
      }
    }

    // 3. Step all actors (movement, priority FSM, slipping)
    for (const a of this.actorList) this.stepActor(a, pendingHits)

    // 4. Zone entry edge detection (after movement)
    for (const a of this.actorList) {
      if (this.dead.has(a.def.id)) continue
      const prev = this.prevInside.get(a.def.id)!
      const curr = this.computeZonesForPos(a.pos)
      for (const zid of curr) {
        if (!prev.has(zid)) {
          const z = this.zones.get(zid)!
          this.log('enter', a.def.id, `${a.def.name} 进入 ${z.name}`, [a.def.id], [], { zone: zid })
          // If stepped into active slippery paint zone -> trigger L3 slip!
          if (zid === 'Z_PAINT' && this.paintActiveUntil >= t && !a.slip && this.paintEventId) {
            this.beginSlip(a, this.paintEventId)
          }
        }
      }
      this.prevInside.set(a.def.id, curr)
    }

    // 5. Continuous environmental lethal zones (L2 electrocution & L4 runaway truck sweep)
    if (this.waterActive && this.powerLiveUntil >= t && this.hydrantEventId && this.powerEventId) {
      const z = this.zones.get('Z_CORNER')!
      const electroVictims = this.actorList.filter(
        (a) => !this.dead.has(a.def.id) && this.insideZone(a.def.id, 'Z_CORNER'),
      )
      if (electroVictims.length) {
        const parents = [this.hydrantEventId, this.powerEventId]
        const acc = this.log(
          'effect',
          'POWERBOX',
          '街角积水带电，触发高压触电',
          electroVictims.map((v) => v.def.id),
          parents,
          { zone: 'Z_CORNER' },
        )
        for (const v of electroVictims) {
          this.recordHit(pendingHits, v.def.id, 'electrocute', acc, [...parents, acc], [z.x, 0, z.z])
        }
      }
    }

    if (overrideActive && this.truckEventId && zRoad) {
      for (const v of this.vehicles) {
        if (v.speed < 1.2) continue
        const minX = Math.min(v.prevX, v.x) - v.length / 2 - 0.25
        const maxX = Math.max(v.prevX, v.x) + v.length / 2 + 0.25
        for (const a of this.actorList) {
          if (this.dead.has(a.def.id) || !this.insideZone(a.def.id, 'Z_ROAD')) continue
          if (Math.abs(a.pos[2] - v.z) <= 1.65 && a.pos[0] >= minX && a.pos[0] <= maxX) {
            const parents = [this.truckEventId]
            if (a.panic?.causeEventId) parents.push(a.panic.causeEventId)
            this.recordHit(pendingHits, a.def.id, 'crush', this.truckEventId, parents, [...a.pos] as Vec3)
          }
        }
      }
    }

    // 5b. Step deterministic physics/element primitives (rolling, surfaces, dominoes, noise waves)
    if (
      this.primitiveDefs.length > 0 ||
      this.surfaces.length > 0 ||
      this.pendingDominoes.length > 0 ||
      this.noiseWaves.length > 0
    ) {
      this.stepPrimitives(t, pendingHits)
    }

    // 6. Commit all deaths for this step atomically (AT-15, AT-16)
    const killedTargets: { actor: ActorState; type: DeathType; accident: number; pos: Vec3 }[] = []
    for (const a of this.actorList) {
      const hit = pendingHits.get(a.def.id)
      if (!hit) continue
      hit.pos = [...a.pos]
      this.dead.add(a.def.id)
      this.releaseSlot(a.def.id)
      a.priority = 'P0'
      a.moving = false
      a.slip = undefined
      a.job = undefined
      a.investigate = undefined
      a.intentLabel = '已死亡'
      a.death = {
        tick: t,
        type: hit.type,
        accident: hit.accident,
        parents: hit.parents,
        pos: hit.pos,
      }
      const dEv = this.log(
        'death',
        a.def.id,
        `${a.def.name} ${a.def.target ? '目标完成' : '波及身亡'}（${deathLabel(hit.type)}）`,
        [a.def.id],
        hit.parents,
        { accident: hit.accident, deathType: hit.type },
      )
      if (a.def.id === 'T1' && hit.type === 'crush' && this.witnessFlight) {
        this.chainTick = t
        this.log(
          'chain',
          'T1',
          '目击恐慌驱动的二段连锁 · T2 触电 → T1 冲上斑马线 → 货车命中',
          ['T1'],
          [dEv],
        )
      }
      // Register witnessable death incident for LOS perception (L4!)
      this.incidents.push({
        id: dEv,
        kind: 'death',
        pos: [...a.pos] as Vec3,
        eventId: dEv,
        victimId: a.def.id,
        expiresAt: t + 360,
        witnessedBy: new Set([a.def.id]),
      })
      if (a.def.target) {
        killedTargets.push({ actor: a, type: hit.type, accident: hit.accident, pos: hit.pos })
      }
    }

    // 7. Emit AT MOST ONE Kill-Cam request per step (even if multiple targets die simultaneously! AT-16)
    if (killedTargets.length > 0) {
      const avgPos: Vec3 = [
        killedTargets.reduce((s, k) => s + k.pos[0], 0) / killedTargets.length,
        killedTargets.reduce((s, k) => s + k.pos[1], 0) / killedTargets.length,
        killedTargets.reduce((s, k) => s + k.pos[2], 0) / killedTargets.length,
      ]
      const names = killedTargets.map((k) => `${k.actor.def.id} ${k.actor.def.name}`).join('、')
      this.cameraRequests.push({
        tick: t,
        victims: killedTargets.map((k) => k.actor.def.id),
        pos: avgPos,
        deathType: killedTargets[0].type,
        multi: killedTargets.length > 1,
        accident: killedTargets[0].accident,
        label: `${this.chainTick === t ? '目击恐慌 · 二段连锁 · ' : ''}${deathLabel(killedTargets[0].type)} · ${names}`,
      })
    }

    // 8. Check level completion & lock rank BEFORE scheduling next-step conditional orders (AT-16)
    const allTargetsDead = this.actorList.every((a) => !a.def.target || this.dead.has(a.def.id))
    if (allTargetsDead) {
      const chain = this.actorList.some((a) => a.def.target && this.hasValidChainForTarget(a.def.id))
      const cas = this.casualties
      this.rank = cas >= 2 ? 'B' : cas === 0 && chain ? 'S' : 'A'
      this.log(
        'finish',
        'BLOCK',
        `${this.rank} 级 · ${rankTitle(this.rank)}（波及 ${cas} 人${chain ? ' · 有效连锁' : ' · 无连锁'}）`,
        [],
        killedTargets.map((k) => k.accident),
      )
      this.next++
      return
    }

    // 9. Perception & witnessing (L4 panic trigger + personal hazard awareness!)
    this.checkPerception()

    // 10. Match conditional orders against events emitted during tick t (AT-12: n + max(1, d))
    const newEvents = this.events.slice(eventStartIdx)
    for (const ev of newEvents) {
      for (const o of this.queue) {
        if (o.due !== undefined || o.status !== 'waiting') continue
        const matchEnter =
          o.trigger.kind === 'enter' &&
          ev.kind === 'enter' &&
          ev.source === o.trigger.actor &&
          ev.zone === o.trigger.zone
        const matchEvent =
          o.trigger.kind === 'event' && ev.source === o.trigger.source && ev.kind === o.trigger.event
        if (matchEnter || matchEvent) {
          o.due = t + Math.max(1, o.delay)
          o.cause = ev.id
          o.status = 'scheduled'
          this.log('schedule', o.device, `#${o.id} 排期第 ${o.due} 步`, [], [ev.id])
        }
      }
    }

    // 11. Expire waiting orders whose condition主体 can no longer occur (AT-12)
    this.queue = this.queue.filter((o) => {
      if (o.due !== undefined || o.status !== 'waiting') return true
      let expireReason = ''
      if (o.trigger.kind === 'enter' && this.dead.has(o.trigger.actor)) {
        expireReason = `${o.trigger.actor} 已死亡，条件失效`
      } else if (o.trigger.kind === 'event') {
        const srcDev = this.devices.get(o.trigger.source as DeviceId)
        if (srcDev && srcDev.def.consumable && srcDev.used && srcDev.preparingUntil === undefined) {
          expireReason = `${srcDev.def.name} 已消耗，事件不再发生`
        } else if (this.actors.has(o.trigger.source) && this.dead.has(o.trigger.source)) {
          expireReason = `${o.trigger.source} 已死亡，条件失效`
        }
      }
      if (expireReason) {
        o.status = 'rejected'
        o.reason = expireReason
        this.orderLog.push(o)
        this.log('reject', o.device, `#${o.id} ${expireReason}`)
        return false
      }
      return true
    })

    this.next++
  }
}

export function deathLabel(type: DeathType): string {
  switch (type) {
    case 'decapitate':
      return '玻璃斩首'
    case 'pipe_crush':
      return '钢管压碎'
    case 'electrocute':
      return '高压触电'
    case 'bisect':
      return '圆锯腰斩'
    case 'crush':
      return '车辆撞碎'
  }
}

export function rankTitle(rank: 'S' | 'A' | 'B'): string {
  return rank === 'S' ? '手术刀死神' : rank === 'A' ? '精密意外' : '混乱收割'
}

export type CloseUpMode = 'targets' | 'major' | 'off'

export class BlockClock {
  paused = true
  speed = 1
  closeUpMode: CloseUpMode = 'targets'
  shot = 0
  activeShot: CameraRequest | null = null
  private debt = 0
  private stamp?: number
  private seenShots = 0

  get backlog() {
    return Math.max(0, Math.floor(this.debt))
  }

  pause() {
    this.paused = true
    this.stamp = undefined
  }

  resume(now: number) {
    this.paused = false
    this.stamp = now
  }

  skip() {
    this.shot = 0
    this.activeShot = null
  }

  resetShots() {
    this.shot = 0
    this.activeShot = null
    this.seenShots = 0
    this.debt = 0
  }

  advance(now: number, sim: BlockSimulation, afterStep?: (tick: number) => void) {
    if (this.paused || this.stamp === undefined) return
    const dt = Math.max(0, now - this.stamp) / 1000
    this.stamp = now
    if (!sim.rank) this.debt += dt * HZ * (this.shot > 0 ? 0.18 : this.speed)
    if (this.shot > 0) {
      this.shot = Math.max(0, this.shot - dt)
      if (this.shot === 0) this.activeShot = null
    }
    while (!sim.rank && this.debt >= 1 - 1e-9) {
      sim.step()
      afterStep?.(sim.last)
      this.debt--
      if (sim.rank) this.debt = 0
      if (sim.cameraRequests.length > this.seenShots) {
        const req = sim.cameraRequests[sim.cameraRequests.length - 1]
        this.seenShots = sim.cameraRequests.length
        if (this.closeUpMode !== 'off') {
          if (this.shot <= 0) {
            this.shot = 2.8
            this.activeShot = req
          } else if (this.activeShot) {
            // Already in a close-up -> merge notice instead of jarringly cutting cameras (SPEC §6.1)
            const merged = new Set([...this.activeShot.victims, ...req.victims])
            this.activeShot = {
              ...this.activeShot,
              victims: [...merged],
              multi: merged.size > 1,
              label: `${this.activeShot.label} + ${req.label}`,
            }
          }
        }
      }
    }
  }
}
