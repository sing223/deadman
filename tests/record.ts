import { Simulation, schedule, type Plan } from '../src/sim.ts'
export const device = (delay: number, when?: string): Plan => ({ action: 'DEVICE', delay, when })
export const bell: Plan = { action: 'BELL', delay: 0 }
export function run(plans: Plan[], variant = false) {
  const s = new Simulation(schedule(variant))
  s.submit(plans)
  for (let i = 0; i < 440 && !s.rank; i++) s.step()
  return s
}
export function windows(variant = false, ring = false) {
  const values = []
  for (let t = 0; t <= 360; t += 6) {
    const s = run(ring ? [bell, device(t)] : [device(t)], variant)
    if (s.rank && !s.casualties) values.push(t / 60)
  }
  return values
}
if (import.meta.main) {
  const cases = {
    F1: [device(162)],
    F2: [device(180)],
    F3: [bell, device(0, 'T1')],
    F4: [device(0, 'T1')],
    F4v: [device(0, 'T1')],
    F5: [device(204)],
  }
  for (const [id, plans] of Object.entries(cases)) {
    const s = run(plans, id === 'F4v')
    console.log(
      id,
      s.rank,
      [...s.dead],
      s.events.map((e) => e.tick + ' ' + e.source + ' ' + e.message).join(' / '),
    )
  }
  console.log(windows(), windows(true), windows(false, true))
}
