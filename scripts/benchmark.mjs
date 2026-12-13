import { chromium } from 'playwright'
import { cpus, platform, release } from 'node:os'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const path = 'dist/DeadMan-M1B.html'
const sample = Number(process.env.SECONDS_PER_RUN ?? 60) * 1000
const warm = Number(process.env.WARMUP ?? 10) * 1000
const runs = Number(process.env.RUNS ?? 3)
const out = process.env.RESULTS ?? 'bench/' + Date.now()
mkdirSync(out, { recursive: true })
const save = (name, data) => writeFileSync(out + '/' + name, JSON.stringify(data, null, 2))
const b = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu'] })
const errors = []
try {
  const page = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(pathToFileURL(path).href + '?lab=1')
  await page.waitForFunction(() => !!window.measure)
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  })
  const env = {
    date: new Date().toISOString(),
    platform: platform() + ' ' + release(),
    cpu: cpus()[0].model,
    gpu,
    browser: 'Headless Edge ' + b.version(),
    hz: process.env.DISPLAY_HZ || 'unknown',
    driver: process.env.DRIVER || 'unknown',
    build: createHash('sha256').update(readFileSync(path)).digest('hex'),
    version: '0.2.0',
    level: 'cafe-graybox',
    revision: 1,
    rules: 1,
    seed: 1,
    warm,
    sample,
    runs,
  }
  console.log(out, env)
  save('environment.json', env)
  let canonical
  const summaries = []
  for (const mode of ['crowd', 'branch', 'shot']) {
    for (let rep = 1; rep <= runs; rep++)
      for (const setting of ['standard', 'low']) {
        const name = mode + '-' + setting + '-' + rep
        const data = await page.evaluate(
          ([mode, low, warm, sample]) => window.measure(mode, low, warm, sample, {}),
          [mode, setting === 'low', warm, sample],
        )
        writeFileSync(out + '/' + name + '.json.gz', gzipSync(JSON.stringify(data)))
        assert.deepEqual(errors, [])
        assert.deepEqual(data.resolution, [1920, 1080])
        if (mode === 'shot') {
          assert.ok(data.events.length)
          for (const e of data.events) {
            canonical ??= e.steps
            assert.deepEqual(e.steps, canonical)
            assert.equal(e.rank, 'A')
            assert.equal(e.casualties, 0)
            assert.equal(e.steps.at(-1).tick, 204)
          }
        }
        const sum = summary(name, data.rows)
        summaries.push(sum)
        console.log(name, JSON.stringify(sum))
        save('summary.json', summaries)
      }
  }
} finally {
  await b.close()
}

function summary(name, rows) {
  const count = rows.length
  const total = rows.at(-1)[0]
  const ms = rows.map((row) => row[1]).sort((a, b) => a - b)
  const pct = (p) => ms[Math.ceil(count * p) - 1]
  const sum = (i) => rows.reduce((s, row) => s + row[i], 0)
  const max = (i) => Math.max(...rows.map((row) => row[i]))
  // A phase boundary affects the interval ending just after it.
  const peak = (phase) =>
    Math.max(0, ...rows.flatMap((r, i) => (r[11] === phase ? [r[1], rows[i + 1]?.[1] ?? 0] : [])))
  const result = {
    name,
    frames: count,
    elapsed: total,
    fps: (count * 1000) / total,
    p95: pct(0.95),
    p99: pct(0.99),
    max: max(1),
    over50: ms.filter((n) => n > 50).length,
    stepsPerSecond: (sum(2) * 1000) / total,
    debt: max(3),
    cumulativeDebt: sum(3),
    pathTotal: sum(4),
    pathMax: max(4),
    callsMean: sum(5) / count,
    callsMax: max(5),
    staticMax: max(15),
    stepPeak: max(2),
    triangles: max(6),
    active: max(7),
    bodies: max(8),
    branchActors: max(9),
    particles: max(10),
    entry: peak(1),
    exit: peak(3),
    actors: max(12),
  }
  for (const key in result)
    if (typeof result[key] === 'number') result[key] = Number(result[key].toFixed(3))
  return result
}
