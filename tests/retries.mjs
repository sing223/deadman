import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const path = 'dist/DeadMan-M1B.html'
const out = process.env.RESULTS ?? 'bench/' + Date.now()
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu'] })
const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
p.setDefaultTimeout(9000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (e) => {
  if (['error', 'warning'].includes(e.type())) errors.push(e.text())
})
const cdp = await p.context().newCDPSession(p)
await cdp.send('Performance.enable')
const click = (id) => p.locator('#' + id).click()
const snapshot = (name) => p.screenshot({ path: join(process.env.QA_DIR ?? tmpdir(), name + '.png') })
const state = () => p.evaluate(() => window.inspectRun())
const rows = []
async function resources() {
  await cdp.send('HeapProfiler.collectGarbage')
  const { metrics } = await cdp.send('Performance.getMetrics')
  const stats = await state()
  const { pose, events, ...summary } = stats
  return {
    ...summary,
    ...Object.fromEntries(
      metrics
        .filter((m) => ['Nodes', 'JSEventListeners', 'JSHeapUsedSize', 'Documents'].includes(m.name))
        .map((m) => [m.name, m.value]),
    ),
  }
}
async function plan(delay = '3') {
  await click('DEVICE')
  await p.fill('#delay', delay)
  await p.locator('form button').click()
  await click('commit')
}
async function blank() {
  await click('restart')
  await click('newRun')
  await p.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await p.waitForFunction(() => window.inspectRun().tick === -1 && !window.inspectRun().bodies)
  const { pose } = await state()
  const deltas = pose.flat(2).map((v, i) => Math.abs(v - initial.flat(2)[i]))
  assert.ok(Math.max(...deltas) < 1e-6, 'stale pose, max error ' + Math.max(...deltas))
  const stats = await resources()
  assert.deepEqual(
    [
      stats.actors,
      stats.active,
      stats.bodies,
      stats.joints,
      stats.colliders,
      stats.marks,
      stats.particles,
    ],
    [2, 0, 0, 0, 0, 0, 0],
  )
  return stats
}
async function waitFall() {
  await p.waitForFunction(() => window.inspectRun().active > 0)
  await p.waitForTimeout(320)
  await p.keyboard.press('Space')
  await p.locator('#status', { hasText: '已暂停' }).waitFor()
  return state()
}
let initial
try {
  await p.goto(pathToFileURL(path).href + '?qa=1')
  await p.waitForFunction(() => window.inspectRun && document.querySelector('#play').dataset.playing)
  initial = (await state()).pose
  await snapshot('m1b')
  await p.locator('#speeds button').nth(2).click()
  await plan()
  const reference = await waitFall()
  assert.equal(reference.tick, 204)
  assert.equal(reference.rank, 'A')
  assert.equal(reference.marks, 1)
  assert.equal(reference.active, 9)
  await snapshot('m1b-impact')
  const base = await blank()
  for (const setting of [
    'standard',
    'low',
    'no-shadow',
    'no-particles',
    'no-shake',
    'no-shot',
    'simple',
    'low',
    'standard',
    'standard',
  ]) {
    await click('settings')
    await p.selectOption('#quality', { index: setting === 'low' ? 1 : 0 })
    // Selecting the already selected preset need not fire change.
    for (const key of ['particles', 'shake', 'shadows', 'simple', 'cinema']) {
      const value =
        key === 'cinema'
          ? setting !== 'no-shot'
          : key === 'simple'
            ? ['simple', 'low'].includes(setting)
            : !['low', 'no-' + (key === 'shadows' ? 'shadow' : key)].includes(setting)
      await p.locator('#' + key).setChecked(value)
    }
    await click('save')
    await plan()
    if (setting === 'no-shot') await p.locator('#panel .grade').waitFor()
    else await waitFall()
    const { pose, events, ...during } = await state()
    assert.equal(during.rank, reference.rank)
    assert.deepEqual(events, reference.events)
    assert.equal(during.bodies, setting === 'no-shot' ? 0 : 9)
    assert.equal(during.marks, Number(!['no-particles', 'low'].includes(setting)))
    if (setting === 'low' && rows.length === 1) await snapshot('m1b-low')
    if (rows.length % 2 && setting !== 'no-shot') {
      await click('skip')
      await p.locator('#panel .grade').waitFor()
      assert.equal((await state()).bodies, 0)
    }
    const after = await blank()
    assert.deepEqual(
      [after.geometries, after.textures, after.JSEventListeners],
      [base.geometries, base.textures, base.JSEventListeners],
    )
    rows.push({ setting, during, after })
    console.log(
      setting,
      'calls',
      during.calls,
      'listeners',
      after.JSEventListeners,
      'heap',
      after.JSHeapUsedSize,
    )
  }
  await plan('2.7')
  const pair = await waitFall()
  assert.equal(pair.active, 18)
  assert.equal(pair.tick, 186)
  await snapshot('m1b-pair')
  await blank()
  assert.deepEqual(errors, [])
  const report = {
    browser: browser.version(),
    build: createHash('sha256').update(readFileSync(path)).digest('hex'),
    base,
    events: reference.events,
    rows,
    pair: { bodies: pair.bodies, joints: pair.joints, tick: pair.tick },
    errors,
  }
  writeFileSync(join(out, 'retry.json'), JSON.stringify(report, null, 2))
  await click('settings')
  await click('labLink')
  await p.locator('#lab').waitFor()
  await p.selectOption('#lab select:first-of-type', { index: 1 })
  await p.waitForTimeout(740)
  await snapshot('m1b-branch')
  await p.locator('#lab button').click()
  await p.locator('#play[data-playing]').waitFor()
  console.log('PASS AT-09/10, 10 retries, F1, lab round trip')
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
