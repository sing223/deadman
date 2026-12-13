// Recompute acceptance values from the per-frame files; never rely on a rounded mean alone.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const dir = process.argv[2] || 'bench/0.2.0'
const read = (name) => readFileSync(join(dir, name))
const env = JSON.parse(read('environment.json'))
const summary = JSON.parse(read('summary.json'))
const baseline = JSON.parse(read('retry.json'))
assert.equal(baseline.build, env.build)
assert.equal(baseline.rows.length, 10)
assert.equal(env.runs, 3)
assert.equal(env.warm, 10000)
assert.equal(env.sample, 60000)
assert.equal(summary.length, 18)
for (const { after } of baseline.rows) {
  for (const key of [
    'actors',
    'active',
    'bodies',
    'colliders',
    'joints',
    'particles',
    'marks',
    'geometries',
    'textures',
    'JSEventListeners',
  ]) {
    assert.equal(after[key], baseline.base[key], key)
  }
}
const results = []
const spikes = []
const within = (a, b) => assert.ok(Math.abs(a - b) < 0.00051, a + ' differs from ' + b)
let count = 0
for (const mode of ['crowd', 'branch', 'shot']) {
  for (const quality of ['standard', 'low']) {
    let total = 0,
      elapsed = 0,
      steps = 0,
      exceed = 0,
      maxPath = 0,
      path = 0,
      records = 0,
      cycles = 0
    const runs = []
    for (let rep = 1; rep <= env.runs; rep++) {
      const name = [mode, quality, rep].join('-')
      const {
        rows,
        resolution,
        events,
        quality: settings,
      } = JSON.parse(gunzipSync(read(name + '.json.gz')))
      assert.deepEqual(resolution, [1920, 1080])
      assert.equal(settings.shadows, quality === 'standard')
      const entry = summary.find((x) => x.name === name)
      assert.ok(entry)
      runs.push(entry)
      const ms = rows.map((row) => row[1]).sort((a, b) => a - b)
      assert.equal(entry.frames, rows.length)
      const duration = rows.at(-1)[0]
      assert.ok(duration >= env.sample)
      within(entry.elapsed, duration)
      within(entry.fps, (rows.length * 1000) / duration)
      within(entry.p95, ms[Math.ceil(rows.length * 0.95) - 1])
      within(entry.p99, ms[Math.ceil(rows.length * 0.99) - 1])
      assert.equal(ms.filter((n) => n > 50).length, entry.over50)
      for (const row of rows) {
        if (row[1] > 50) spikes.push({ name, ms: row[1], time: row[0], phase: row[11] })
        assert.ok(row[15] > 0 && row[15] <= 30)
        assert.ok(row[10] <= 256)
        if (mode !== 'shot') assert.equal(row[12], 13)
        if (quality === 'low') assert.equal(row[10], 0)
        if (mode === 'branch') assert.ok(row[9] > 1)
        steps += row[2]
        path += row[4]
        maxPath = Math.max(maxPath, row[4])
      }
      if (mode === 'shot') {
        assert.ok(events.length && entry.active === 9 && entry.entry && entry.exit)
        for (const event of events) {
          assert.equal(event.rank, 'A')
          assert.equal(event.casualties, 0)
          assert.deepEqual(event.steps, baseline.events)
          records++
        }
        cycles += rows.filter((row) => row[11] === 3).length
      }
      total += rows.length
      elapsed += duration
      exceed += entry.over50
    }
    count += total
    const max = (key) => Math.max(...runs.map((r) => r[key]))
    const rate = (steps * 1000) / elapsed
    if (mode === 'branch') assert.ok(Math.abs(rate - 120) < 0.1)
    results.push({
      mode,
      quality,
      total,
      fps: ((total * 1000) / elapsed).toFixed(2),
      p95: max('p95'),
      p99: max('p99'),
      max: max('max'),
      over50: exceed,
      calls: max('callsMax'),
      static: max('staticMax'),
      debt: max('debt'),
      stepsPerSecond: rate.toFixed(3),
      maxPath,
      pathPerStep: (path / steps).toFixed(4),
      records,
      cycles,
      entry: max('entry'),
      exit: max('exit'),
    })
  }
}
console.table(results)
console.log({
  count,
  spikes,
  withinThresholds: results.every((row) => row.p95 <= 18 && row.p99 <= 33.3),
})
