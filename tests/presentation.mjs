// Complement the end-to-end retries with a fixed workload after warmup.
// Sample brightness separately; GPU readback must never enter the FPS benchmark.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
const out = process.env.RESULTS ?? 'bench/' + Date.now()
mkdirSync(out, { recursive: true })
const path = 'dist/DeadMan-M1B.html'
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu'] })
const p = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const cdp = await p.context().newCDPSession(p)
await cdp.send('Performance.enable')
async function checkpoint(iteration) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { metrics } = await cdp.send('Performance.getMetrics')
  const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage')
  return {
    iteration,
    usedSize,
    backingStorageSize,
    ...Object.fromEntries(
      metrics
        .filter((m) => ['Nodes', 'Documents', 'JSEventListeners'].includes(m.name))
        .map((m) => [m.name, m.value]),
    ),
  }
}
try {
  await p.goto(pathToFileURL(path).href + '?qa=1')
  await p.waitForFunction(() => window.inspectRun && document.querySelector('#play').dataset.playing)
  await p.locator('#speeds button').nth(2).click()
  await p.evaluate(() => {
    const el = (id) => document.getElementById(id)
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    const until = async (check) => {
      const start = performance.now()
      while (!check()) {
        if (performance.now() - start > 8000) throw Error('Timeout waiting for playback state')
        await frame()
      }
    }
    const begin = async (delay) => {
      el('DEVICE').click()
      el('delay').value = delay
      document.querySelector('#panel form').requestSubmit()
      el('commit').click()
      await until(() => !el('shot').hidden)
    }
    const reset = async () => {
      el('restart').click()
      el('newRun').click()
      await frame()
      await frame()
      const { marks, particles, active, bodies, joints, actors, tick } = window.inspectRun()
      if (marks || particles || active || bodies || joints || actors !== 2 || tick !== -1)
        throw Error('Reset incomplete')
    }
    window.replay = async () => {
      await begin('3')
      await until(() => window.inspectRun().active === 9)
      await reset()
    }
    window.brightness = async (simple) => {
      el('settings').click()
      el('quality').selectedIndex = Number(simple)
      el('quality').dispatchEvent(new Event('change'))
      el('save').click()
      await begin('2.7')
      const screen = document.querySelector('canvas')
      const sample = document.createElement('canvas')
      sample.width = 96
      sample.height = 54
      const ctx = sample.getContext('2d', { willReadFrequently: true })
      const samples = []
      while (!el('shot').hidden) {
        const time = await frame()
        ctx.fillStyle = '#202936'
        ctx.fillRect(0, 0, 96, 54)
        ctx.drawImage(screen, 0, 0, 96, 54)
        const data = ctx.getImageData(0, 0, 96, 54).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4)
          sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
        samples.push([time, sum / (96 * 54 * 255)])
        if (time - samples[0][0] > 7500) throw Error('Shot failed to return')
      }
      const state = window.inspectRun()
      await reset()
      return { simple, samples, events: state.events, rank: state.rank }
    }
  })
  const light = []
  for (const simple of [false, true]) {
    const pass = await p.evaluate((simple) => window.brightness(simple), simple)
    const series = pass.samples.map((s) => s[1])
    const maxDelta = Math.max(...series.slice(1).map((x, i) => Math.abs(x - series[i])))
    const range = Math.max(...series) - Math.min(...series)
    console.log('brightness', simple, series.length, range, maxDelta)
    assert.ok(series.length > 30 && range > 0.01)
    light.push({ ...pass, maxDelta, range })
  }
  assert.deepEqual(light[0].events, light[1].events)
  assert.equal(light[0].rank, light[1].rank)
  await p.evaluate(() => {
    document.getElementById('settings').click()
    const control = document.getElementById('quality')
    control.selectedIndex = 0
    control.dispatchEvent(new Event('change'))
    document.getElementById('save').click()
  })
  const heap = []
  for (let i = 1; i <= 25; i++) {
    await p.evaluate(() => window.replay())
    if (i % 5 === 0) {
      const row = await checkpoint(i)
      heap.push(row)
      console.log('checkpoint', row)
    }
  }
  assert.equal(new Set(heap.map((h) => h.JSEventListeners)).size, 1)
  assert.deepEqual(errors, [])
  const build = createHash('sha256').update(readFileSync(path)).digest('hex')
  writeFileSync(
    join(out, 'presentation.json'),
    JSON.stringify({ browser: browser.version(), build, light, heap, errors }),
  )
} finally {
  await browser.close()
}
