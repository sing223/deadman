import type { BlockPlan, DeviceId } from './blockSim.ts'

export const timed = (device: DeviceId, delay: number): BlockPlan => ({
  device,
  delay,
  trigger: { kind: 'timed' },
})

export const onEnter = (device: DeviceId, actor: string, zone: string, delay = 0): BlockPlan => ({
  device,
  delay,
  trigger: { kind: 'enter', actor, zone },
})

export const onEvent = (device: DeviceId, source: string, event: string, delay = 0): BlockPlan => ({
  device,
  delay,
  trigger: { kind: 'event', source, event },
})

/**
 * Route A (T3 -> T1 -> T2, S-rank):
 * Uses independent schedules + multi-node causal chains:
 * - T3 bisected by SAW_GUARD + PAINT at Z_PAINT -> Z_SAW
 * - T1 decapitated by CLAMP + CRANE when T1 enters Z_GLASS
 * - T2 electrocuted by HYDRANT + POWERBOX when T2 enters Z_CORNER
 */
export const routeAPlans: BlockPlan[] = [
  timed('SAW_GUARD', 0),
  timed('PAINT', 150), // spills around 2.8s, right before T3 enters Z_PAINT (~4.1s), well before P5
  timed('CLAMP', 0),
  onEnter('CRANE', 'T1', 'Z_GLASS', 30),
  onEnter('HYDRANT', 'T2', 'Z_CORNER', 0),
  onEvent('POWERBOX', 'HYDRANT', 'activated', 12),
]

/**
 * Route B (T2 -> T1 -> T3, L4 Witness Chain + T3 Follow-Loss Fallback):
 * - T2 electrocuted at Z_CORNER while T1 has unobstructed LOS from plaza
 * - T1 witnesses T2's death (L4!), panics & sprints onto Z_ROAD -> TRAFFIC crushes T1
 * - T3 loses follow target T1, falls back to N_BUSH, loops back into Z_PAINT -> SAW_GUARD + PAINT bisects T3
 */
export const routeBPlans: BlockPlan[] = [
  onEnter('HYDRANT', 'T2', 'Z_CORNER', 60), // slight delay so T1 is clearly out in plaza with LOS
  onEvent('POWERBOX', 'HYDRANT', 'activated', 12),
  onEnter('TRAFFIC', 'T1', 'Z_ROAD', 0),
  onEvent('SAW_GUARD', 'T1', 'death', 0),
  onEvent('PAINT', 'T3', 'fallback', 480),
]

// Alternatives use independent schedules vs. follow loss, and glass vs. witness flight.
export const openings = [
  { title: 'A · 木工 → 工地 → 街角', plans: routeAPlans },
  { title: 'B · 目击恐慌 → 货车 → 记者回退', plans: routeBPlans },
  {
    title: 'C · 木工 → 目击恐慌 → 货车',
    plans: [...routeAPlans.slice(0, 2), ...routeBPlans.slice(0, 3)],
  },
  { title: 'D · 工地 → 街角 → 记者回退', plans: [...routeAPlans.slice(2), ...routeBPlans.slice(3)] },
]
