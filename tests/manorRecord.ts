import { ManorSimulation } from '../src/manorSim.ts'
import { openings } from '../src/manorPlans.ts'
import type { GamePlan } from '../src/simInterface.ts'
import { fmtSec } from '../src/simCore.ts'

export function runManor(plans: GamePlan[], maxTicks = 5000) {
  const sim = new ManorSimulation()
  sim.submit(plans)
  while (!sim.rank && sim.next < maxTicks) sim.step()
  return sim
}

export function deathOrder(sim: ManorSimulation) {
  return sim.events.filter((e) => e.kind === 'death').map((e) => [e.tick, e.source, e.deathType])
}

if (process.argv[1]?.endsWith('manorRecord.ts')) {
  for (const { title, plans } of openings) {
    const sim = runManor(plans)
    console.log('\n=== ' + title + ' ===')
    const causes = new Set(sim.events.flatMap((e) => e.parents))
    for (const e of sim.events) {
      if (['submit', 'schedule', 'enter'].includes(e.kind) && !causes.has(e.id)) continue
      const parents = e.parents.length ? ' <- ' + e.parents.map((id) => '#' + id).join(',') : ''
      const details = e.deathType ?? e.message
      console.log(`t=${e.tick} #${e.id} ${e.kind} ${e.source} ${details}${parents}`)
    }
    const targets = sim.events.filter((e) => e.kind === 'death' && sim.actors.get(e.source)?.def.target)
    for (const death of targets) {
      const witnesses = sim.events.filter((e) => e.kind === 'witness' && e.parents.includes(death.id))
      const effect = sim.events[death.accident! - 1]
      console.log(
        `${death.source}@${death.tick} ${effect.source} / ${effect.zone} ${death.deathType} witnesses=${witnesses.length}`,
      )
    }
    console.log(
      `rank=${sim.rank} casualties=${sim.casualties} finishedTick=${sim.last} (${fmtSec(sim.last)}s)`,
    )
    if (sim.rank !== 'S' || sim.casualties !== 0) process.exitCode = 1
  }
}
