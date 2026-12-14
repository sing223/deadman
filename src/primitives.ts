// Deterministic physics/element primitives, seeded prop-slot resolution, and live level schema diagnostics.
import type { NavEdge, NavNode, SightBlocker, Vec3 } from './nav.ts'

export type PrimitiveKind = 'rolling' | 'surface' | 'domino' | 'noise'

export type SurfaceTag = 'wet' | 'oil' | 'ice' | 'fire' | 'electric' | 'sprinkler'

export type PrimitivePropDef = {
  id: string
  name: string
  kind: PrimitiveKind
  pos: Vec3
  zone?: string
  prepare: number
  consumable: boolean
  cooldown: number
  description: string
  /** Rolling primitive: direction [dx, dz], travel speed m/s, radius m, max distance m, lethal? */
  rolling?: {
    dir: [number, number]
    speed: number
    radius: number
    maxDist: number
    lethal: boolean
  }
  /** Surface/element primitive: patch size [w, d], initial tags, duration ticks, explosive gas? */
  surface?: {
    w: number
    d: number
    tags: SurfaceTag[]
    duration: number
    explosive?: boolean
    sprinklerDelay?: number
  }
  /** Domino/fall primitive: fall impact box, obstacleId closed on collapse, optional next domino id */
  domino?: {
    fallX: number
    fallZ: number
    fallW: number
    fallD: number
    obstacleId: string
    nextDominoId?: string
  }
  /** Noise distraction primitive: hearing radius m, target nav node for P3 investigation, dwell ticks */
  noise?: {
    radius: number
    lureNode: string
    dwell: number
  }
}

export type PropSlotCandidate = {
  template: string
  weight: number
}

export type PropSlotDef = {
  id: string
  name: string
  pos: Vec3
  lureNode: string
  dir?: [number, number]
  obstacleId?: string
  candidates: PropSlotCandidate[]
}

export type RunMode = 'standard' | 'chaos' | 'daily'

export type RegressionBaseline = {
  id: string
  name: string
  seed: number
  mode: RunMode
  commands: { tick: number; plans: unknown[] }[]
  expected: {
    finishTick: number
    rank: 'S' | 'A' | 'B' | null
    casualties: number
    deaths: string[]
  }
}

/** Deterministic 32-bit seeded PRNG (Mulberry32). Pure, reproducible across platforms. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Daily deterministic seed based on local YYYYMMDD integer. */
export function dailySeed(date = new Date()): number {
  const y = date.getFullYear()
  const m = date.getMonth() + 1
  const d = date.getDate()
  return y * 10000 + m * 100 + d
}

/** Built-in catalog of reusable bonus primitive props for Prop Slots & Editor palette. */
export function instantiateTemplate(
  template: string,
  slot: { id: string; pos: Vec3; lureNode: string; dir?: [number, number]; obstacleId?: string },
): PrimitivePropDef {
  const id = `PROP_${slot.id}`
  const dir: [number, number] = slot.dir ?? [1, 0]
  switch (template) {
    case 'barrel':
      return {
        id,
        name: '滚动油桶',
        kind: 'rolling',
        pos: [...slot.pos] as Vec3,
        prepare: 12,
        consumable: true,
        cooldown: 0,
        description: '踢翻重型油桶沿箭头方向滚出，撞击 NPC 致死或引爆沿途机关。',
        rolling: { dir, speed: 6.4, radius: 0.65, maxDist: 8.5, lethal: true },
      }
    case 'oil_drum':
      return {
        id,
        name: '易燃油渍桶',
        kind: 'surface',
        pos: [...slot.pos] as Vec3,
        prepare: 12,
        consumable: true,
        cooldown: 0,
        description: '倾倒易燃油渍（打滑+易燃），遇电火花/明火引燃并触发烟感喷淋。',
        surface: { w: 2.8, d: 2.8, tags: ['oil'], duration: 480, sprinklerDelay: 36 },
      }
    case 'gas_can':
      return {
        id,
        name: '便携煤气罐',
        kind: 'surface',
        pos: [...slot.pos] as Vec3,
        prepare: 12,
        consumable: true,
        cooldown: 0,
        description: '引爆或受撞击后发生猛烈火焰爆炸，点燃周围油渍并触发烟感喷淋。',
        surface: { w: 3.0, d: 3.0, tags: ['fire'], duration: 240, explosive: true, sprinklerDelay: 30 },
      }
    case 'cryo_tank':
      return {
        id,
        name: '液氮冷气罐',
        kind: 'surface',
        pos: [...slot.pos] as Vec3,
        prepare: 12,
        consumable: true,
        cooldown: 0,
        description: '泄漏超低温液氮使地面结冰打滑并脆化经过者，撞击/滑倒即脆化碎裂。',
        surface: { w: 2.8, d: 2.8, tags: ['ice'], duration: 420 },
      }
    case 'domino_shelf':
      return {
        id,
        name: '失稳货架',
        kind: 'domino',
        pos: [...slot.pos] as Vec3,
        prepare: 18,
        consumable: true,
        cooldown: 0,
        description: '推倒重型货架压垮落点目标，并在倒塌后形成实体路障迫使 A* 重新绕路。',
        domino: {
          fallX: slot.pos[0] + dir[0] * 1.4,
          fallZ: slot.pos[2] + dir[1] * 1.4,
          fallW: 2.4,
          fallD: 2.4,
          obstacleId: slot.obstacleId || `OBS_${slot.id}`,
        },
      }
    case 'flowerpot':
    default:
      return {
        id,
        name: '易碎花盆',
        kind: 'noise',
        pos: [...slot.pos] as Vec3,
        prepare: 6,
        consumable: true,
        cooldown: 0,
        description: '砸落制造清脆声响（非致命），将半径内附近 NPC 拉入 P3 调查状态。',
        noise: { radius: 8.5, lureNode: slot.lureNode, dwell: 120 },
      }
  }
}

/**
 * Deterministically resolve optional Prop Slots from `seed`.
 * - Standard mode: returns empty array so classic backbone routes keep exact 100% baseline ticks.
 * - Chaos / Daily mode: picks weighted bonus props deterministically using `mulberry32(seed)`.
 */
export function resolvePropSlots(
  slots: readonly PropSlotDef[] | undefined,
  seed: number,
  mode: RunMode,
): PrimitivePropDef[] {
  if (!slots?.length || mode === 'standard') return []
  const rand = mulberry32((seed ^ 0x9e3779b9) >>> 0)
  const spawned: PrimitivePropDef[] = []
  for (const slot of slots) {
    if (!slot.candidates.length) continue
    const totalWeight = slot.candidates.reduce((sum, c) => sum + Math.max(0, c.weight), 0)
    if (totalWeight <= 0) continue
    let roll = rand() * totalWeight
    let chosen = slot.candidates[0].template
    for (const c of slot.candidates) {
      roll -= Math.max(0, c.weight)
      if (roll <= 0) {
        chosen = c.template
        break
      }
    }
    if (chosen === 'none') continue
    spawned.push(instantiateTemplate(chosen, slot))
  }
  return spawned
}

export type SchemaIssue = {
  severity: 'error' | 'warning'
  code: 'dangling' | 'cycle' | 'isolated' | 'duplicate' | 'invalid'
  target: string
  message: string
}

export type DiagnosableLevel = {
  level: string
  format: number
  revision: number
  seed: number
  zones: { id: string; w: number; d: number }[]
  blockers: SightBlocker[]
  nodes: NavNode[]
  edges: NavEdge[]
  devices: { id: string; zone: string; prepare: number; cooldown: number; requires?: string }[]
  links: { from: string; to: string; label: string }[]
  actors: {
    id: string
    target: boolean
    speed: number
    startNode: string
    safeNode: string
    fallbackNode: string
    schedule: { node: string; dwell: number; follow?: string }[]
  }[]
  primitives?: PrimitivePropDef[]
  propSlots?: PropSlotDef[]
}

/**
 * Non-throwing real-time schema & graph diagnostician shared by the embedded `?editor=1` sidebar
 * and automated level validation tests.
 * Reports:
 * - Duplicate IDs & invalid parameters
 * - Dangling references (edges, devices, links, actors, prop slots)
 * - Dependency / domino trigger cycles
 * - Isolated or unreachable nav nodes
 */
export function diagnoseBlockLevel(level: DiagnosableLevel): SchemaIssue[] {
  const issues: SchemaIssue[] = []
  const add = (
    severity: SchemaIssue['severity'],
    code: SchemaIssue['code'],
    target: string,
    message: string,
  ) => issues.push({ severity, code, target, message })

  if (level.format !== 2 || !Number.isSafeInteger(level.revision) || level.revision < 1) {
    add('error', 'invalid', 'level', '关卡格式版本或修订号无效')
  }
  if (!level.actors.some((a) => a.target)) {
    add('error', 'invalid', 'actors', '关卡至少需要 1 名目标 NPC')
  }

  // 1. Nodes & Edges + Degree/Connectivity
  const nodeIds = new Set<string>()
  const adj = new Map<string, Set<string>>()
  for (const n of level.nodes) {
    if (!n.id || nodeIds.has(n.id)) add('error', 'duplicate', n.id || 'node', `重复或空路点 ID: ${n.id}`)
    else {
      nodeIds.add(n.id)
      adj.set(n.id, new Set())
    }
  }
  for (const e of level.edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) {
      add('error', 'dangling', `${e.from}->${e.to}`, `悬空路点连边: ${e.from} → ${e.to}`)
    } else if (e.from === e.to) {
      add('warning', 'invalid', e.from, `自环路点边: ${e.from}`)
    } else {
      adj.get(e.from)!.add(e.to)
      adj.get(e.to)!.add(e.from)
    }
  }

  // Detect isolated nodes (degree 0) or disconnected components from actor starts
  const reachable = new Set<string>()
  const queue: string[] = []
  for (const a of level.actors) {
    if (nodeIds.has(a.startNode) && !reachable.has(a.startNode)) {
      reachable.add(a.startNode)
      queue.push(a.startNode)
    }
  }
  while (queue.length) {
    const u = queue.shift()!
    for (const v of adj.get(u) ?? []) {
      if (!reachable.has(v)) {
        reachable.add(v)
        queue.push(v)
      }
    }
  }
  for (const id of nodeIds) {
    const deg = adj.get(id)?.size ?? 0
    if (deg === 0) {
      add('warning', 'isolated', id, `孤立路点 ${id}（无任何连接边）`)
    } else if (reachable.size > 0 && !reachable.has(id)) {
      add('warning', 'isolated', id, `不可达路点 ${id}（与角色起点不连通）`)
    }
  }

  // 2. Zones
  const zoneIds = new Set<string>()
  for (const z of level.zones) {
    if (!z.id || zoneIds.has(z.id)) add('error', 'duplicate', z.id || 'zone', `重复或空区域 ID: ${z.id}`)
    if (!(z.w > 0) || !(z.d > 0)) add('error', 'invalid', z.id, `区域尺寸必须大于 0: ${z.id}`)
    zoneIds.add(z.id)
  }

  // 3. Devices + Primitives + Dependency/Domino Cycles
  const devIds = new Set<string>()
  const depEdges = new Map<string, Set<string>>()
  for (const d of level.devices) {
    if (!d.id || devIds.has(d.id)) add('error', 'duplicate', d.id || 'device', `重复机关 ID: ${d.id}`)
    devIds.add(d.id)
    if (!zoneIds.has(d.zone)) add('error', 'dangling', d.id, `机关 ${d.id} 引用了不存在的区域 ${d.zone}`)
    if (d.prepare < 0 || d.cooldown < 0) add('error', 'invalid', d.id, `机关 ${d.id} 准备/冷却步数无效`)
  }
  for (const p of level.primitives ?? []) {
    if (!p.id || devIds.has(p.id)) add('error', 'duplicate', p.id || 'prop', `重复物理道具 ID: ${p.id}`)
    devIds.add(p.id)
    if (p.zone && !zoneIds.has(p.zone)) add('error', 'dangling', p.id, `道具 ${p.id} 引用不存在的区域 ${p.zone}`)
    if (p.kind === 'noise' && p.noise && !nodeIds.has(p.noise.lureNode)) {
      add('error', 'dangling', p.id, `声源诱饵 ${p.id} 的引诱路点 ${p.noise.lureNode} 不存在`)
    }
  }
  for (const d of level.devices) {
    if (d.requires) {
      if (!devIds.has(d.requires)) {
        add('error', 'dangling', d.id, `机关 ${d.id} 前置引用 ${d.requires} 不存在`)
      } else {
        if (!depEdges.has(d.requires)) depEdges.set(d.requires, new Set())
        depEdges.get(d.requires)!.add(d.id)
      }
    }
  }
  for (const p of level.primitives ?? []) {
    if (p.kind === 'domino' && p.domino?.nextDominoId) {
      const nextId = p.domino.nextDominoId
      if (!devIds.has(nextId)) {
        add('error', 'dangling', p.id, `多米诺 ${p.id} 指向不存在的后继 ${nextId}`)
      } else {
        if (!depEdges.has(p.id)) depEdges.set(p.id, new Set())
        depEdges.get(p.id)!.add(nextId)
      }
    }
  }
  for (const l of level.links) {
    if (!devIds.has(l.from) || !devIds.has(l.to)) {
      add('error', 'dangling', `${l.from}->${l.to}`, `悬空暗线连接: ${l.from} → ${l.to}`)
    } else if (l.from === l.to) {
      add('error', 'cycle', l.from, `暗线自循环: ${l.from} → ${l.to}`)
    }
  }

  // DFS cycle detection on requires / domino graph
  const color = new Map<string, 1 | 2>()
  const dfs = (u: string): boolean => {
    color.set(u, 1)
    for (const v of depEdges.get(u) ?? []) {
      const c = color.get(v)
      if (c === 1) {
        add('error', 'cycle', `${u}->${v}`, `检测到循环触发依赖: ${u} ↔ ${v}`)
        return true
      }
      if (!c) dfs(v)
    }
    color.set(u, 2)
    return false
  }
  for (const u of depEdges.keys()) if (!color.has(u)) dfs(u)

  // 4. Actors
  const actorIds = new Set<string>()
  for (const a of level.actors) {
    if (!a.id || actorIds.has(a.id)) add('error', 'duplicate', a.id || 'actor', `重复角色 ID: ${a.id}`)
    actorIds.add(a.id)
  }
  for (const a of level.actors) {
    for (const [label, nid] of [
      ['起点', a.startNode],
      ['安全点', a.safeNode],
      ['备用点', a.fallbackNode],
    ] as const) {
      if (!nodeIds.has(nid)) add('error', 'dangling', a.id, `角色 ${a.id} 的${label} ${nid} 不存在`)
    }
    for (const s of a.schedule) {
      if (!nodeIds.has(s.node)) add('error', 'dangling', a.id, `角色 ${a.id} 日程节点 ${s.node} 不存在`)
      if (s.follow && !actorIds.has(s.follow)) {
        add('error', 'dangling', a.id, `角色 ${a.id} 跟随对象 ${s.follow} 不存在`)
      }
    }
  }

  // 5. Prop Slots
  const slotIds = new Set<string>()
  for (const s of level.propSlots ?? []) {
    if (!s.id || slotIds.has(s.id)) add('error', 'duplicate', s.id || 'slot', `重复随机槽位 ID: ${s.id}`)
    slotIds.add(s.id)
    if (!nodeIds.has(s.lureNode)) add('error', 'dangling', s.id, `随机槽位 ${s.id} 引用不存在的路点 ${s.lureNode}`)
  }

  return issues
}
