import { buildNavGraph, dist3, findPath, nearestNode, type NavGraph, type Vec3 } from './nav.ts'
import type { RegressionBaseline, RunMode } from './primitives.ts'
import type {
  ActiveGlobalPhase,
  ConditionKind,
  GameSimulation,
  GameModel,
  GameActorState,
  GameLevel,
  GamePlan,
  GameOrder,
  GameEvent,
  GameCameraRequest,
  GameDeviceRuntime,
  GameZoneDef,
  DeviceId,
  RunOptions,
  ScheduleStop,
  DeathType,
  GameVehicleState,
  TrafficLightPhase,
} from './simInterface.ts'

export const HZ = 60
export const fmtSec = (ticks: number) => (ticks / HZ).toFixed(ticks % 6 ? 2 : 1)

export function validateLevel(level: GameLevel): GameLevel {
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
  for (const p of level.primitives ?? []) {
    if (p.id) devIds.add(p.id)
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
  const validateSchedule = (schedule: ScheduleStop[], field: string) => {
    for (const s of schedule) {
      if (!nodeIds.has(s.node) || !nonNegInt(s.dwell)) err(`${field}.schedule.${s.node}`)
      if (s.follow && !actorIds.has(s.follow)) err(`${field}.follow.${s.follow}`)
    }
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
    validateSchedule(a.schedule, `actors.${a.id}`)
  }
  const phaseIds = new Set<string>()
  for (const phase of level.phases ?? []) {
    if (typeof phase.id !== 'string' || !phase.id.trim() || phaseIds.has(phase.id))
      err('phases.' + phase.id)
    phaseIds.add(phase.id)
    if (!nonNegInt(phase.duration)) err(`phases.${phase.id}.duration`)
    for (const [actorId, override] of Object.entries(phase.actors)) {
      const field = `phases.${phase.id}.actors.${actorId}`
      if (!actorIds.has(actorId)) err(field)
      if (override.schedule) validateSchedule(override.schedule, field)
    }
  }
  return level
}

export function contains(z: GameZoneDef, [x, y, zPos]: Vec3): boolean {
  return (
    y >= (z.minY ?? -Infinity) &&
    y <= (z.maxY ?? Infinity) &&
    Math.abs(x - z.x) <= z.w / 2 &&
    Math.abs(zPos - z.z) <= z.d / 2
  )
}

/** Both levels share order serials, event IDs, fixed-step scheduling and navigation. */
export abstract class SimulationCore<M extends GameModel> implements GameSimulation {
  abstract step(): void
  abstract get lost(): boolean
  abstract readonly vehicles: GameVehicleState[]
  trafficLightPhase: TrafficLightPhase = 'green'
  truckSweepStart = -1
  truckSweepUntil = -1
  get truckX() {
    return this.vehicles[0].x
  }
  chainTick?: number
  readonly level: GameLevel
  readonly seed: number
  readonly mode: RunMode
  readonly graph: NavGraph
  readonly zones = new Map<string, GameZoneDef>()
  readonly actors = new Map<string, GameActorState<M>>()
  readonly actorList: GameActorState<M>[] = []
  readonly devices = new Map<DeviceId, GameDeviceRuntime>()
  readonly slots = new Map<string, string>() // slotId -> actorId
  readonly publicObstacles = new Set<string>()
  readonly dead = new Set<string>()
  next = 0
  queue: GameOrder[] = []
  orderLog: GameOrder[] = []
  opening: GamePlan[] = []
  inputs: { tick: number; plans: GamePlan[] }[] = []
  events: GameEvent[] = []
  activePhase: ActiveGlobalPhase | null = null
  readonly phaseHistory: string[] = []
  private phaseSchedules = new Map<
    string,
    {
      schedule: ScheduleStop[]
      prevIndex: number
      prevDwell: number
      causeEventId: number
      deferred: boolean
    }
  >()
  rank: 'S' | 'A' | 'B' | null = null
  cameraRequests: GameCameraRequest[] = []

  private serial = 0
  protected prevInside = new Map<string, Set<string>>()

  constructor(level: GameLevel, options: RunOptions) {
    this.level = level
    this.seed = options.seed ?? this.level.seed
    this.mode = options.mode ?? 'standard'
    this.graph = buildNavGraph(this.level.nodes, this.level.edges, this.level.blockers)
    for (const z of this.level.zones) this.zones.set(z.id, z)
    for (const d of this.level.devices) {
      this.devices.set(d.id, {
        def: d,
        used: false,
        cooldownUntil: 0,
        activeUntil: -1,
        toggled: false,
      })
    }
  }

  protected addActor(a: GameLevel['actors'][number], modelType: M) {
    const startPos = [...this.graph.nodes.get(a.startNode)!.pos] as Vec3
    const st: GameActorState<M> = {
      def: a,
      modelType,
      pos: startPos,
      yaw: 0,
      activity: a.schedule[0].activity ?? 'idle',
      vel: [0, 0, 0],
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

  protected computeZonesForPos(pos: Vec3): Set<string> {
    const inside = new Set<string>()
    for (const z of this.level.zones) {
      if (contains(z, pos)) inside.add(z.id)
    }
    return inside
  }

  insideZone(actorId: string, zoneId: string): boolean {
    if (this.dead.has(actorId)) return false
    const a = this.actors.get(actorId)
    const z = this.zones.get(zoneId)
    if (!a || !z) return false
    return contains(z, a.pos)
  }

  getOpportunityClue(targetType: 'actor' | 'device', targetId: string): string {
    let fallback: string | undefined
    for (const clue of this.level.clues ?? []) {
      if (clue.targetType !== targetType || clue.targetId !== targetId) continue
      if (clue.requiresNotUsed && this.devices.get(clue.requiresNotUsed)?.used) continue
      if (!clue.phase) fallback ??= clue.text
      else if (clue.phase === this.activePhase?.id) return clue.text
    }
    return fallback ?? ''
  }

  deviceUnavailable(id: DeviceId, checkRequires = false): string {
    const d = this.devices.get(id)
    if (!d) return '未知机关'
    if (d.preparingUntil !== undefined) return '准备中，无法撤销'
    if (d.def.consumable && d.used) return '机关已使用'
    if (!d.def.consumable && this.next < d.cooldownUntil) {
      return `冷却中（剩余 ${fmtSec(d.cooldownUntil - this.next)} 秒）`
    }
    if (checkRequires && d.def.requires) return this.checkPrerequisite(d.def.requires)
    return ''
  }

  protected checkPrerequisite(id: DeviceId) {
    const prerequisite = this.devices.get(id)
    return prerequisite?.lastActivatedEventId ? '' : (prerequisite?.def.name ?? id) + '尚未启动'
  }

  protected acquireSlot(actorId: string, slotId: string): boolean {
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

  protected log(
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

  draft(): GamePlan[] {
    return this.queue.map((o) => ({
      device: o.device,
      delay: o.delay,
      trigger: structuredClone(o.trigger),
      keep: o.id,
    }))
  }

  private detectCycles(plans: GamePlan[]): string | null {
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
  submit(plans: GamePlan[]) {
    if (this.rank) throw Error('本局已结束')
    const cycleErr = this.detectCycles(plans)
    if (cycleErr) throw Error(cycleErr)

    let seq = this.serial
    const kept = new Set<number>()
    const nextQueue: GameOrder[] = plans.map((p) => {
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
        const { source } = p.trigger
        const validSource =
          this.devices.has(source) ||
          this.actors.has(source) ||
          this.level.phases?.some((phase) => phase.id === source)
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

  private startOrder(o: GameOrder) {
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

  protected completeOrder(d: GameDeviceRuntime) {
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

    return startEv
  }

  protected startDueOrders() {
    const t = this.next
    // 1. Execute due orders in deterministic submission/reordered sequence
    const remaining: GameOrder[] = []
    for (const o of this.queue) {
      if (o.due === t) this.startOrder(o)
      else remaining.push(o)
    }
    this.queue = remaining
  }

  protected hasPendingEvent(_source: string, _event: string) {
    return false
  }

  protected scheduleConditions(eventStartIdx: number) {
    const t = this.next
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

    // Expire bindings only after giving this tick's events a chance to match (AT-12).
    this.queue = this.queue.filter((o) => {
      if (o.due !== undefined || o.status !== 'waiting') return true
      let expireReason = ''
      if (o.trigger.kind === 'enter' && this.dead.has(o.trigger.actor)) {
        expireReason = `${o.trigger.actor} 已死亡，条件失效`
      } else if (o.trigger.kind === 'event') {
        const srcDev = this.devices.get(o.trigger.source as DeviceId)
        if (
          srcDev &&
          srcDev.def.consumable &&
          srcDev.used &&
          srcDev.preparingUntil === undefined &&
          !this.hasPendingEvent(o.trigger.source, o.trigger.event)
        ) {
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
  }

  assignPathTo(
    a: GameActorState<M>,
    targetNodeId: string,
    startNodeId = nearestNode(this.graph, a.pos),
  ): boolean {
    const path = findPath(this.graph, startNodeId, targetNodeId, {
      publicObstacles: this.publicObstacles,
      knownHazards: a.knownHazards,
    })
    if (!path) return false
    a.path = path
    a.pathCursor = path.length > 1 && dist3(a.pos, this.graph.nodes.get(path[0])!.pos) < 0.25 ? 1 : 0
    return true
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

  private canReroute(a: GameActorState<M>): boolean {
    return (
      !this.dead.has(a.def.id) &&
      !a.death &&
      a.priority !== 'P0' &&
      a.priority !== 'P1' &&
      !a.panic &&
      !a.slip
    )
  }

  applyCondition(
    actorId: string,
    kind: ConditionKind,
    causeEventId: number,
    opts?: { node?: string; dwell?: number; label?: string },
  ): number | null {
    const a = this.actors.get(actorId)
    if (!a || !this.canReroute(a) || a.priority === 'P2' || a.job) return null
    const dest = opts?.node ?? (kind === 'sick' ? a.def.sickNode : a.def.soiledNode) ?? a.def.safeNode
    if (!this.graph.nodes.has(dest) || !this.assignPathTo(a, dest)) return null

    a.investigate = undefined
    this.releaseSlot(actorId)
    a.priority = 'P2B'
    const label = opts?.label ?? (kind === 'sick' ? '腹痛寻找洗手间' : '清理衣物污渍')
    a.intentLabel = label
    a.rerouteReason = label
    const ev = this.log(
      kind,
      actorId,
      `${a.def.name}${kind === 'sick' ? '腹痛难忍，前往孤立处' : '衣物被弄脏，前往清理'}`,
      [actorId],
      [causeEventId],
    )
    a.condition = {
      kind,
      node: dest,
      dwellLeft: opts?.dwell ?? 300,
      arrived: false,
      causeEventId: ev,
      label,
    }
    return ev
  }

  protected stepCondition(a: GameActorState<M>, arrived: boolean): boolean {
    const condition = a.condition
    if (!condition) return false
    if (arrived) {
      condition.arrived = true
      if (--condition.dwellLeft <= 0) {
        this.log(
          'condition_done',
          a.def.id,
          `${a.def.name}恢复日常`,
          [a.def.id],
          [condition.causeEventId],
        )
        a.condition = undefined
        a.priority = 'P4'
        a.rerouteReason = ''
        this.resumeRoutine(a)
      }
    }
    return true
  }

  getActiveSchedule(a: GameActorState<M>): ScheduleStop[] {
    return this.phaseSchedules.get(a.def.id)?.schedule ?? a.def.schedule
  }

  private get activePhaseDef() {
    const phase = this.activePhase
    return phase && this.level.phases?.find((def) => def.id === phase.id)
  }

  getEffectiveLosRange(actorId: string, baseRange: number): number {
    const def = this.activePhaseDef
    return baseRange * (def?.actors[actorId]?.losScale ?? def?.losScale ?? 1)
  }

  getEffectiveSpeed(a: GameActorState<M>, baseSpeed: number): number {
    return baseSpeed * (this.activePhaseDef?.actors[a.def.id]?.speedScale ?? 1)
  }

  getPhaseCause(actorId: string): number | undefined {
    return this.phaseSchedules.get(actorId)?.causeEventId
  }

  triggerPhase(phaseId: string, causeEventId: number): number | null {
    const def = this.level.phases?.find((phase) => phase.id === phaseId)
    if (!def) return null
    this.endActivePhase()
    const ev = this.log('phase_start', def.id, `进入全局阶段 · ${def.name}`, [], [causeEventId])
    this.activePhase = {
      id: def.id,
      name: def.name,
      description: def.description,
      startedAt: this.next,
      endsAt: def.duration > 0 ? this.next + def.duration : Infinity,
      causeEventId: ev,
    }
    this.phaseHistory.push(def.id)

    for (const [actorId, ov] of Object.entries(def.actors)) {
      const a = this.actors.get(actorId)
      if (!a || !this.canReroute(a) || !ov.schedule?.length) continue
      if ((a.condition || a.priority === 'P2B') && !ov.interruptCondition) continue
      const deferred = !!a.job && ov.priority !== 'P2'
      this.phaseSchedules.set(actorId, {
        schedule: ov.schedule,
        prevIndex: a.scheduleIndex,
        prevDwell: a.dwellLeft,
        causeEventId: ev,
        deferred,
      })
      if (deferred) continue
      this.releaseSlot(actorId)
      a.job = undefined
      a.investigate = undefined
      if (ov.interruptCondition) a.condition = undefined
      a.priority = ov.priority ?? 'P4'
      a.scheduleIndex = 0
      a.dwellLeft = ov.schedule[0].dwell
      a.intentLabel = ov.label ?? ov.schedule[0].label
      a.rerouteReason = def.name
      this.assignPathTo(a, ov.schedule[0].node)
    }
    return ev
  }

  protected stepPhase() {
    if (!this.activePhase || this.next < this.activePhase.endsAt) return
    this.endActivePhase()
  }

  private endActivePhase() {
    const phase = this.activePhase
    if (!phase) return
    this.log('phase_end', phase.id, `结束全局阶段 · ${phase.name}`, [], [phase.causeEventId])
    this.activePhase = null
    for (const [actorId, saved] of this.phaseSchedules) {
      // Drop the override before resumeRoutine resolves the restored stop.
      this.phaseSchedules.delete(actorId)
      const a = this.actors.get(actorId)!
      a.scheduleIndex = saved.prevIndex
      a.dwellLeft = saved.prevDwell
      if (!this.canReroute(a) || a.job || a.condition) continue
      this.releaseSlot(actorId)
      a.investigate = undefined
      a.priority = 'P4'
      a.rerouteReason = ''
      this.resumeRoutine(a)
    }
  }

  protected resumeRoutine(a: GameActorState<M>) {
    const schedule = this.getActiveSchedule(a)
    const override = this.phaseSchedules.get(a.def.id)
    if (override?.deferred) {
      // The job kept the original routine's cursor, which may not exist in this schedule.
      override.deferred = false
      a.scheduleIndex = 0
      a.dwellLeft = schedule[0].dwell
    }
    const stop = schedule[a.scheduleIndex]
    a.intentLabel = stop.label
    if (stop.follow && this.dead.has(stop.follow)) {
      a.scheduleIndex = 0
      a.dwellLeft = schedule[0].dwell
      a.intentLabel = schedule[0].label
      this.assignPathTo(a, a.def.fallbackNode)
      return
    }
    const goal = stop.node
    if (!this.assignPathTo(a, goal)) {
      // Current schedule node is blocked/avoided -> skip to next reachable stop or fallback
      this.advanceSchedule(a)
    }
  }

  protected advanceSchedule(a: GameActorState<M>) {
    const schedule = this.getActiveSchedule(a)
    const len = schedule.length
    for (let tries = 0; tries < len; tries++) {
      a.scheduleIndex = (a.scheduleIndex + 1) % len
      const stop = schedule[a.scheduleIndex]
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

  protected advanceAlongPath(a: GameActorState<M>, speed: number): boolean {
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

  /** Keep the last physical velocity at death for the presentation layer. */
  protected updateMotion(a: GameActorState<M>, before: Vec3) {
    a.vel = [(a.pos[0] - before[0]) * HZ, (a.pos[1] - before[1]) * HZ, (a.pos[2] - before[2]) * HZ]
    if (a.panic) a.activity = 'panic'
    else if (a.moving) a.activity = 'walk'
    else if (a.job?.arrived) a.activity = a.def.job === 'cleaner' ? 'mop' : 'interact'
    else if (a.condition?.arrived) a.activity = a.condition.kind
    else if (a.investigate) a.activity = 'interact'
    else if (a.pathCursor < a.path.length) a.activity = 'idle'
    else {
      const stop = this.getActiveSchedule(a)[a.scheduleIndex]
      a.activity = stop?.activity ?? 'idle'
      if (stop?.facePos) {
        const dx = stop.facePos[0] - a.pos[0]
        const dz = stop.facePos[2] - a.pos[2]
        if (Math.hypot(dx, dz) > 1e-4) a.yaw = Math.atan2(dx, dz)
      }
    }
  }

  /** Export current simulation run as a reproducible regression baseline (ADR-003). */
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
    case 'explode':
      return '爆炸'
    case 'fall_smash':
      return '高处坠落'
    case 'drown':
      return '滑倒溺亡'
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
  activeShot: GameCameraRequest | null = null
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

  advance(now: number, sim: GameSimulation, afterStep?: (tick: number) => void) {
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
