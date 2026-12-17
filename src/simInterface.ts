import type { NavEdge, NavGraph, NavNode, SightBlocker, Vec3 } from './nav.ts'
import type { PrimitivePropDef, PropSlotDef, RegressionBaseline, RunMode } from './primitives.ts'
export type { Vec3 } from './nav.ts'

export type DeathType =
  | 'decapitate'
  | 'pipe_crush'
  | 'electrocute'
  | 'bisect'
  | 'crush'
  | 'explode'
  | 'fall_smash'
  | 'drown'

export type Activity =
  | 'idle'
  | 'walk'
  | 'run'
  | 'interact'
  | 'wave'
  | 'toast'
  | 'smoke'
  | 'mop'
  | 'panic'
  | 'sick'
  | 'soiled'
  | 'look_up'
  | 'lean'

export type ViewLayerMode = 'auto' | 'exterior' | '2f' | '1f'

export type FloorColliderBox = {
  x: number
  y: number
  z: number
  hx: number
  hy: number
  hz: number
}

export type DeathOptions = {
  vel?: [number, number, number]
  impulse?: [number, number, number]
  sourcePos?: [number, number, number]
  colliders?: FloorColliderBox[]
  floorY?: number
  onRailingBreak?: () => void
  onHeadImpact?: (pos: [number, number, number]) => void
}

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

export type ModelArchetype = 'foreman' | 'passer' | 'office' | 'delivery' | 'police' | 'woman'

export type GameModel = ModelArchetype | 'mayor' | 'tycoon' | 'cleaner' | 'waiter'
export type Floor = 0 | 1 | 2
export type TrafficLightPhase = 'green' | 'red' | 'override'

export type GameVehicleState = {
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

export type GameZoneDef = {
  id: string
  name: string
  x: number
  z: number
  w: number
  d: number
  minY?: number
  maxY?: number
  floor?: Floor
}
export type DeviceDef = {
  id: DeviceId
  name: string
  zone: string
  pos: Vec3
  floor?: Floor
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
  activity?: Activity
  follow?: string
  facePos?: Vec3
  label: string
}
export type GlobalPhaseActorOverride = {
  schedule?: ScheduleStop[]
  losScale?: number
  speedScale?: number
  priority?: 'P2' | 'P4'
  label?: string
  interruptCondition?: boolean
}
export type GlobalPhaseDef = {
  id: string
  name: string
  description: string
  duration: number // Ticks, or 0 to stay active until level end.
  losScale?: number
  actors: Record<string, GlobalPhaseActorOverride>
}
export type ActiveGlobalPhase = {
  id: string
  name: string
  description: string
  startedAt: number
  endsAt: number // Infinity for a permanent phase.
  causeEventId: number
}
export type OpportunityClue = {
  id: string
  targetType: 'actor' | 'device'
  targetId: string
  text: string
  phase?: string
  requiresNotUsed?: DeviceId
}
export type ActorDef = {
  id: string
  name: string
  role: string
  target: boolean
  model?: GameModel
  job?: 'electrician' | 'barista' | 'driver' | 'security' | 'cleaner'
  speed: number
  startNode: string
  safeNode: string
  sickNode?: string
  soiledNode?: string
  fallbackNode: string
  schedule: ScheduleStop[]
}
export type GameLevel = {
  format: number
  level: string
  name: string
  revision: number
  rules: number
  seed: number
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  zones: GameZoneDef[]
  blockers: SightBlocker[]
  nodes: NavNode[]
  edges: NavEdge[]
  devices: DeviceDef[]
  links: LinkDef[]
  actors: ActorDef[]
  phases?: GlobalPhaseDef[]
  clues?: OpportunityClue[]
  primitives?: PrimitivePropDef[]
  propSlots?: PropSlotDef[]
  baselines?: RegressionBaseline[]
}

export type TriggerSpec =
  | { kind: 'timed' }
  | { kind: 'enter'; actor: string; zone: string }
  | { kind: 'event'; source: string; event: string }

export type GamePlan = {
  device: DeviceId
  delay: number
  trigger: TriggerSpec
  keep?: number
}

export type OrderStatus = 'waiting' | 'scheduled' | 'started' | 'completed' | 'cancelled' | 'rejected'

export type GameOrder = GamePlan & {
  id: number
  due?: number
  cause?: number
  status: OrderStatus
  reason?: string
  startedTick?: number
  effectTick?: number
}

export type GameEvent = {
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

export type Priority = 'P0' | 'P1' | 'P2' | 'P2B' | 'P3' | 'P4'

export type ConditionKind = 'sick' | 'soiled'
export type ActorConditionState = {
  kind: ConditionKind
  node: string
  dwellLeft: number
  arrived: boolean
  causeEventId: number
  label: string
}

export type GameActorState<M extends GameModel = GameModel> = {
  def: ActorDef
  modelType: M
  activity: Activity
  vel: Vec3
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
  /** Tick-based slide toward a contact point. */
  slip?: { progress: number; duration: number; from: Vec3; to: Vec3; causeEventId: number }
  /** Active panic state (L4 witness -> flee) */
  panic?: { calmLeft: number; causeEventId: number }
  /** P2 dispatch, including travel and time spent at the station. */
  job?: { slot: string; node: string; dwellLeft: number; arrived: boolean; causeEventId: number }
  /** P2B condition, including travel and recovery. */
  condition?: ActorConditionState
  /** Active investigation state (P3) */
  investigate?: { node: string; dwellLeft: number; arrived: boolean; clueId: number }
  /** Follow repath timer */
  followTimer: number
  /** Human-readable intent & reroute reason for HUD / Reaper Vision */
  intentLabel: string
  rerouteReason: string
  /** Death details */
  death?: {
    tick: number
    type: DeathType
    accident: number
    parents: number[]
    pos: Vec3
    impulse?: Vec3
    sourcePos?: Vec3
  }
}

export type GameDeviceRuntime = {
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

export type GameCameraRequest = {
  tick: number
  victims: string[]
  pos: Vec3
  deathType: DeathType
  multi: boolean
  accident: number
  label: string
}

export type RunOptions = {
  seed?: number
  mode?: RunMode
}

export type ZoneDef = GameZoneDef

/** Shared read surface for the planner, HUD, clock and replay tools. */
export interface GameSimulation {
  readonly level: GameLevel
  readonly seed: number
  readonly mode: RunMode
  readonly graph: NavGraph
  readonly zones: ReadonlyMap<string, GameZoneDef>
  readonly actors: ReadonlyMap<string, GameActorState>
  readonly actorList: readonly GameActorState[]
  readonly devices: ReadonlyMap<string, GameDeviceRuntime>
  readonly slots: ReadonlyMap<string, string>
  readonly publicObstacles: ReadonlySet<string>
  readonly dead: ReadonlySet<string>
  readonly vehicles: readonly GameVehicleState[]
  readonly next: number
  readonly last: number
  readonly queue: readonly GameOrder[]
  readonly orderLog: readonly GameOrder[]
  readonly opening: GamePlan[]
  readonly inputs: readonly { tick: number; plans: GamePlan[] }[]
  readonly events: readonly GameEvent[]
  readonly activePhase: ActiveGlobalPhase | null
  readonly phaseHistory: readonly string[]
  readonly cameraRequests: readonly GameCameraRequest[]
  readonly casualties: number
  readonly targetsDead: number
  readonly targetsTotal: number
  readonly rank: 'S' | 'A' | 'B' | null
  readonly lost: boolean
  readonly chainTick?: number
  readonly witnessFlight?: GameEvent
  readonly trafficLightPhase: TrafficLightPhase
  readonly truckSweepStart: number
  readonly truckSweepUntil: number
  readonly truckX: number
  step(): void
  draft(): GamePlan[]
  submit(plans: GamePlan[]): void
  dismissOrderLog(orderId: number): void
  getIntentPath(actorId: string): Vec3[]
  getOpportunityClue(targetType: 'actor' | 'device', targetId: string): string
  insideZone(actorId: string, zoneId: string): boolean
  deviceUnavailable(id: DeviceId, checkRequires?: boolean): string
  exportBaseline(name?: string): RegressionBaseline
}
