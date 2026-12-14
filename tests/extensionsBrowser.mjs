import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const file = 'dist/DeadMan-M2.html'
const outDir = process.argv[2] || process.env.QA_DIR || tmpdir()
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'msedge',
  args: ['--enable-unsafe-swiftshader'],
})
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
p.setDefaultTimeout(12000)

const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) errors.push(m.text())
})

try {
  // 1. Verify ?editor=1&qa=1 embedded level editor
  await p.goto(pathToFileURL(file).href + '?editor=1&qa=1')
  await p.waitForFunction(() => window.inspectEditor && window.inspectBlock)
  const ed0 = await p.evaluate(() => window.inspectEditor())
  assert.equal(ed0.playtesting, false)
  assert.equal(
    ed0.issues.filter((i) => i.severity === 'error').length,
    0,
    'editor initial schema should have 0 errors',
  )

  // Place an isolated nav node -> real-time schema validator flags isolated warning immediately!
  await p.locator('#editor-dock [data-tool="nav-node"]').click()
  await p.mouse.click(720, 460)
  await p.waitForTimeout(150)
  const ed1 = await p.evaluate(() => window.inspectEditor())
  assert.equal(ed1.nodes, ed0.nodes + 1)
  assert.ok(ed1.issues.some((i) => i.code === 'isolated'), 'isolated nav node must be flagged live')

  // Place a rolling barrel primitive prop
  await p.locator('#editor-dock [data-tool="place-prop"]').click()
  await p.mouse.click(780, 440)
  await p.waitForTimeout(150)
  const ed2 = await p.evaluate(() => window.inspectEditor())
  assert.equal(ed2.primitives, ed0.primitives + 1)

  // Real-time LOS ray tester (click two points -> produces clear/blocked ray!)
  await p.locator('#editor-dock [data-tool="los-test"]').click()
  await p.mouse.click(640, 430)
  await p.mouse.click(820, 480)
  await p.waitForTimeout(150)
  const ed3 = await p.evaluate(() => window.inspectEditor())
  assert.ok(ed3.losResult && typeof ed3.losResult.clear === 'boolean')
  await p.screenshot({ path: join(outDir, 'm2-editor.png') })

  // Enter playtest inside editor -> verify zero-sync-cost swap & return to edit!
  await p.locator('#ed-playtest').click()
  await p.waitForTimeout(200)
  assert.equal((await p.evaluate(() => window.inspectEditor())).playtesting, true)
  await p.locator('#ed-bind-baseline').click()
  await p.waitForTimeout(150)
  assert.equal((await p.evaluate(() => window.inspectEditor())).baselines, 1)
  await p.locator('#ed-playtest').click()
  await p.waitForTimeout(150)
  assert.equal((await p.evaluate(() => window.inspectEditor())).playtesting, false)

  // 2. Verify Chaos Seed Mode (?mode=chaos&seed=42&qa=1) spawns 5 seeded primitive props + halos!
  await p.goto(pathToFileURL(file).href + '?mode=chaos&seed=42&qa=1')
  await p.waitForFunction(() => window.inspectBlock && document.querySelector('#play')?.dataset.playing)
  const chaos = await p.evaluate(() => window.inspectBlock())
  assert.equal(chaos.mode, 'chaos')
  assert.equal(chaos.seed, 42)
  assert.equal(chaos.primitiveCount, 5, 'chaos seed 42 should spawn 5 bonus props')
  assert.equal(chaos.halos, 13, '8 core devices + 5 seeded bonus prop halos = 13')
  await p.screenshot({ path: join(outDir, 'm2-chaos.png') })

  assert.deepEqual(errors, [])
  console.log(
    'PASS M2 Extensions E2E:',
    'editor nodes=' + ed3.nodes,
    'primitives=' + ed3.primitives,
    'los=' + ed3.losResult.clear,
    'chaos halos=' + chaos.halos,
  )
} finally {
  if (errors.length) console.error('Extension E2E errors:', errors)
  await browser.close()
}
