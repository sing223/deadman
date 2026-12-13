import { BlockSimulation, createBlockLevel, fmtSec, type BlockPlan } from '../src/blockSim.ts'

import { openings } from '../src/blockPlans.ts'
export { timed, onEnter, onEvent, routeAPlans, routeBPlans } from '../src/blockPlans.ts'

export function runBlock(plans: BlockPlan[], maxTicks = 3000) {
  const sim = new BlockSimulation(createBlockLevel())
  sim.submit(plans)
  while (!sim.rank && sim.next < maxTicks) sim.step()
  return sim
}

export function deathOrder(sim: BlockSimulation) {
  return sim.events
    .filter((e) => e.kind === 'death')
    .map((e) => ({
      tick: e.tick,
      sec: fmtSec(e.tick),
      actor: e.source,
      target: sim.actors.get(e.source)!.def.target,
      type: e.deathType,
      parents: e.parents,
    }))
}

if (process.argv[1]?.endsWith('blockRecord.ts')) {
  for (const { title: name, plans } of openings) {
    const sim = runBlock(plans)
    console.log('\n=== ' + name + ' ===')
    console.log({
      rank: sim.rank,
      casualties: sim.casualties,
      finishedTick: sim.last,
      chainTick: sim.chainTick,
      finishedSec: fmtSec(sim.last),
      deaths: deathOrder(sim),
      witnesses: sim.events
        .filter((e) => e.kind === 'witness' || e.kind === 'fallback')
        .map((e) => ({ tick: e.tick, kind: e.kind, source: e.source, message: e.message })),
    })
  }
}
