// Deterministic waypoint navigation, dynamic public roadblocks, per-NPC hazard avoidance, and 2D/3D LOS.
export type Vec3 = [number, number, number]

export type NavNode = {
  id: string
  pos: Vec3
  /** Optional hazard zone tag on this node so aware NPCs can avoid it */
  hazardZone?: string
}

export type NavEdge = {
  from: string
  to: string
  /** Optional physical obstacle tag that blocks this edge for ALL NPCs when active */
  obstacleId?: string
  /** Optional hazard zone tag if traversing this edge crosses a hazard */
  hazardZone?: string
}

export type SightBlocker = {
  id: string
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  minY?: number
  maxY?: number
}

export type NavGraph = {
  nodes: Map<string, NavNode>
  adj: Map<string, { to: string; dist: number; obstacleId?: string; hazardZone?: string }[]>
  blockers: SightBlocker[]
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function dist2(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2])
}

export function buildNavGraph(
  nodeList: NavNode[],
  edgeList: NavEdge[],
  blockers: SightBlocker[],
): NavGraph {
  const nodes = new Map<string, NavNode>()
  const adj = new Map<string, { to: string; dist: number; obstacleId?: string; hazardZone?: string }[]>()
  for (const n of nodeList) {
    if (nodes.has(n.id)) throw Error('重复导航节点: ' + n.id)
    nodes.set(n.id, n)
    adj.set(n.id, [])
  }
  for (const e of edgeList) {
    const a = nodes.get(e.from)
    const b = nodes.get(e.to)
    if (!a || !b) throw Error(`悬空导航边: ${e.from} -> ${e.to}`)
    const d = dist3(a.pos, b.pos)
    adj.get(e.from)!.push({ to: e.to, dist: d, obstacleId: e.obstacleId, hazardZone: e.hazardZone })
    adj.get(e.to)!.push({ to: e.from, dist: d, obstacleId: e.obstacleId, hazardZone: e.hazardZone })
  }
  // Sort adjacency lists deterministically by target id for reproducible tie-breaking
  for (const list of adj.values()) {
    list.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0))
  }
  return { nodes, adj, blockers }
}

export function nearestNode(graph: NavGraph, pos: Vec3, excludeBlocked?: Set<string>): string {
  let best = ''
  let bestDist = Infinity
  for (const [id, n] of graph.nodes) {
    if (excludeBlocked?.has(id)) continue
    const d = dist3(pos, n.pos)
    if (d < bestDist || (d === bestDist && id < best)) {
      bestDist = d
      best = id
    }
  }
  return best
}

export type PathOptions = {
  /** Active public physical obstacle IDs (affects ALL NPCs) */
  publicObstacles: ReadonlySet<string>
  /** Hazard zone IDs that THIS specific NPC knows about and avoids */
  knownHazards: ReadonlySet<string>
  /** Optional node IDs directly blocked as physical obstacles */
  blockedNodes?: ReadonlySet<string>
}

/**
 * Deterministic A* pathfinder.
 * - Physical obstacles (`publicObstacles`, `blockedNodes`) are strictly impassable for every NPC.
 * - Personal known hazards (`knownHazards`) are strongly avoided (strictly excluded first; only used as fallback if completely trapped).
 */
export function findPath(
  graph: NavGraph,
  startId: string,
  goalId: string,
  opts: PathOptions,
): string[] | null {
  if (!graph.nodes.has(startId) || !graph.nodes.has(goalId)) return null
  if (startId === goalId) return [startId]
  if (opts.blockedNodes?.has(goalId)) return null

  const runAStar = (avoidHazards: boolean): string[] | null => {
    const goalPos = graph.nodes.get(goalId)!.pos
    const gScore = new Map<string, number>([[startId, 0]])
    const fScore = new Map<string, number>([[startId, dist3(graph.nodes.get(startId)!.pos, goalPos)]])
    const cameFrom = new Map<string, string>()
    const open = new Set<string>([startId])
    const closed = new Set<string>()

    while (open.size > 0) {
      let current = ''
      let bestF = Infinity
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity
        if (f < bestF - 1e-9 || (Math.abs(f - bestF) <= 1e-9 && id < current)) {
          bestF = f
          current = id
        }
      }
      if (current === goalId) {
        const path: string[] = [current]
        let cur = current
        while (cameFrom.has(cur)) {
          cur = cameFrom.get(cur)!
          path.push(cur)
        }
        path.reverse()
        return path
      }
      open.delete(current)
      closed.add(current)

      const edges = graph.adj.get(current) ?? []
      for (const edge of edges) {
        if (closed.has(edge.to)) continue
        if (edge.obstacleId && opts.publicObstacles.has(edge.obstacleId)) continue
        if (opts.blockedNodes?.has(edge.to)) continue
        const targetNode = graph.nodes.get(edge.to)!
        if (avoidHazards) {
          if (edge.hazardZone && opts.knownHazards.has(edge.hazardZone)) continue
          if (
            edge.to !== goalId &&
            targetNode.hazardZone &&
            opts.knownHazards.has(targetNode.hazardZone)
          ) {
            continue
          }
          if (
            edge.to === goalId &&
            targetNode.hazardZone &&
            opts.knownHazards.has(targetNode.hazardZone)
          ) {
            continue
          }
        }
        const tentative = (gScore.get(current) ?? Infinity) + edge.dist
        if (tentative < (gScore.get(edge.to) ?? Infinity) - 1e-9) {
          cameFrom.set(edge.to, current)
          gScore.set(edge.to, tentative)
          fScore.set(edge.to, tentative + dist3(targetNode.pos, goalPos))
          open.add(edge.to)
        }
      }
    }
    return null
  }

  return runAStar(true)
}

/**
 * Clip the same segment interval against each slab, including height on stairs and balconies.
 */
function segmentIntersectsAABB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: SightBlocker,
  eyeY: number,
  dy: number,
): boolean {
  const dx = bx - ax
  const dz = bz - az
  let tmin = 0
  let tmax = 1

  if (Math.abs(dx) < 1e-9) {
    if (ax < box.minX || ax > box.maxX) return false
  } else {
    const inv = 1 / dx
    let t1 = (box.minX - ax) * inv
    let t2 = (box.maxX - ax) * inv
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return false
  }

  if (Math.abs(dz) < 1e-9) {
    if (az < box.minZ || az > box.maxZ) return false
  } else {
    const inv = 1 / dz
    let t1 = (box.minZ - az) * inv
    let t2 = (box.maxZ - az) * inv
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return false
  }

  if (dy === 0) return true // Horizontal sightlines already passed the eye-height check.
  const a = ((box.minY ?? -1) - eyeY) / dy
  const b = ((box.maxY ?? 100) - eyeY) / dy
  return Math.max(tmin, Math.min(a, b)) <= Math.min(tmax, Math.max(a, b))
}

/**
 * Check unobstructed line-of-sight between observer `from` and target `to` within `maxRange`.
 */
export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  blockers: readonly SightBlocker[],
  maxRange = 18,
): boolean {
  const dy = to[1] - from[1]
  const d = dy === 0 ? dist2(from, to) : dist3(from, to)
  if (d > maxRange) return false
  const eyeY = from[1] + 1.4
  for (const b of blockers) {
    if (dy === 0) {
      if (b.minY === undefined) {
        if (d < 0.25 || (b.maxY !== undefined && b.maxY < eyeY)) continue
      } else if (eyeY < b.minY || eyeY > (b.maxY ?? 100)) continue
    }
    if (segmentIntersectsAABB(from[0], from[2], to[0], to[2], b, eyeY, dy)) return false
  }
  return true
}
