import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const file = 'dist/DeadMan-M2.html'
const url = process.env.DEMO_URL || pathToFileURL(file).href + '?level=block&qa=1'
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

const shot = (name) => p.screenshot({ path: join(outDir, name + '.png') })
const state = () => p.evaluate(() => window.inspectBlock())

async function quickSelect(device) {
  const button = p.locator(`[data-quick-dev="${device}"]`)
  if (!(await button.count())) await p.locator('#plans').click()
  assert.equal(await p.locator('[data-quick-dev]').count(), 8)
  await button.click()
}
async function addTimed(device, sec) {
  await quickSelect(device)
  await p.selectOption('#trig-kind', 'timed')
  await p.fill('#delay', sec)
  await p.locator('#plan-form button[type="submit"]').click()
}
async function addEnter(device, actor, zone, sec) {
  await quickSelect(device)
  await p.selectOption('#trig-kind', 'enter')
  await p.selectOption('#enter-actor', actor)
  await p.selectOption('#enter-zone', zone)
  await p.fill('#delay', sec)
  await p.locator('#plan-form button[type="submit"]').click()
}
async function addEvent(device, source, event, sec) {
  await quickSelect(device)
  await p.selectOption('#trig-kind', 'event')
  await p.selectOption('#ev-source', source)
  await p.selectOption('#ev-kind', event)
  await p.fill('#delay', sec)
  await p.locator('#plan-form button[type="submit"]').click()
}

try {
  await p.goto(url)
  await p.waitForFunction(() => window.inspectBlock && document.querySelector('#play')?.dataset.playing)
  assert.match(await p.title(), /街角工地与咖啡馆/)
  assert.equal(await p.locator('#status').textContent(), '已暂停')

  const init = await state()
  assert.equal(init.actors, 13, 'all 13 actors should be visible')
  assert.equal(init.tick, -1)
  assert.ok(
    (await p.locator('#m2-links path').count()) === 4,
    'Reaper Vision should show 4 hidden device links',
  )
  assert.equal(await p.locator('.dev-tag').count(), 0)
  assert.equal(init.halos, 8)
  assert.equal(Object.keys(init.haloPoints).length, 8)
  assert.equal(init.vehicleCount, 3, 'widened road must render 3 continuous vehicles')
  const modelValues = Object.values(init.npcModels)
  for (const arch of ['office', 'delivery', 'police', 'woman']) {
    assert.ok(modelValues.includes(arch), `rendered NPCs must include ${arch}`)
  }
  assert.ok(init.staticCalls > 0 && init.staticCalls <= 24)
  assert.ok(init.beams && init.dust && init.shadows && init.lamps === 2)
  assert.equal(await p.locator('#m2-links .link-caption rect').count(), 4)
  await shot('m2-block')
  const tip = p.getByRole('tooltip')
  for (const [id, point] of Object.entries(init.haloPoints)) {
    await p.mouse.move(...point)
    await p.waitForSelector(`#device-tip[data-device="${id}"]:visible`)
    assert.match(await tip.innerText(), /就绪 · 准备 [\d.]+ 秒/)
  }
  await p.mouse.move(90, 360)
  await tip.waitFor({ state: 'hidden' })
  const [x, y] = init.haloPoints.CLAMP
  await p.mouse.move(x - 14, y)
  await tip.waitFor()
  assert.match(await tip.innerText(), /捆扎卡扣/)
  await shot('m2-tooltip')
  await p.mouse.click(x - 14, y)
  await p.locator('#plan-form').waitFor()
  assert.equal(await p.locator('#panel h2').innerText(), '捆扎卡扣')
  await p.locator('#close').click()

  // 1. Toggle Reaper Vision off and back on
  await p.locator('#vision').click()
  await p.waitForTimeout(150)
  assert.equal(await p.locator('#m2-links path').count(), 0)
  await shot('m2-daylight')
  await p.keyboard.down('Tab')
  await p.waitForSelector('#m2-links path')
  await p.keyboard.up('Tab')
  await p.waitForSelector('#m2-links path', { state: 'detached' })
  await p.locator('#vision').click()
  await p.waitForSelector('#m2-links path')
  assert.equal(await p.locator('#m2-links path').count(), 4)

  // 2. Target follow chip toggles follow lock
  await p.locator('#target-bar [data-follow="T1"]').click()
  await p.waitForTimeout(100)
  assert.equal((await state()).follow, 'T1')
  await p.locator('#target-bar [data-follow="T1"]').click()
  await p.waitForTimeout(100)
  assert.equal((await state()).follow, null)
  await p.locator('#home').click()

  // 3. Timeline reorder, nudge, right-click single delete & clear draft (AT-17)
  await p.locator('#plans').click()
  await p.locator('[data-quick-dev="CLAMP"]').focus()
  await p.keyboard.press('Enter')
  await p.locator('#plan-form button[type="submit"]').click()
  await p.waitForFunction(() => window.inspectBlock().haloStates.CLAMP === '草稿')
  await addTimed('SAW_GUARD', '0')
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 2)
  // Reorder #1 after #2
  await p.locator('#timeline [data-move="0:1"]').click()
  assert.match(await p.locator('#timeline .tl-chip[data-idx="0"]').textContent(), /圆锯护罩/)
  // Right-click delete first item
  await p.locator('#timeline .tl-chip[data-idx="0"]').click({ button: 'right' })
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 1)
  // Clear draft
  await p.locator('#tl-clear').click()
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 0)

  // 4. Program full Route A (T3 -> T1 -> T2, S-rank) via UI!
  await p.locator('#speeds button').nth(2).click() // 2x speed
  await addTimed('SAW_GUARD', '0')
  await addTimed('PAINT', '2.5')
  await addTimed('CLAMP', '0')
  await addEnter('CRANE', 'T1', 'Z_GLASS', '0.5')
  await addEnter('HYDRANT', 'T2', 'Z_CORNER', '0')
  await addEvent('POWERBOX', 'HYDRANT', 'activated', '0.2')
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 6)
  assert.equal(Object.values((await state()).haloStates).filter((s) => s === '草稿').length, 6)
  await shot('m2-plan')

  // Commit & run
  await p.locator('#tl-commit').click()
  // Wait for first Kill-Cam close-up (T3 bisection!) and capture screenshot, then skip close-ups to finish swiftly
  await p.locator('#skip').waitFor({ timeout: 10000 })
  await p.waitForTimeout(450)
  await shot('m2-shot')
  await p.keyboard.press('Escape')

  // Wait for remaining 2 kills (skip any close-up that opens)
  for (let i = 0; i < 40; i++) {
    const s = await state()
    if (s.rank) break
    if (await p.locator('#skip').isVisible()) await p.keyboard.press('Escape')
    await p.waitForTimeout(250)
  }
  if (await p.locator('#skip').isVisible()) await p.keyboard.press('Escape')
  await p.locator('#panel .grade').waitFor({ timeout: 10000 })

  const finished = await state()
  assert.equal(finished.rank, 'S', 'Route A in browser must achieve S rank')
  assert.equal(finished.tick, 523)
  assert.equal(finished.targetsDead, 3)
  assert.equal(finished.casualties, 0)
  await shot('m2-result')

  // 5. Reuse opening draft -> paused at tick -1 with 6 draft orders!
  await p.locator('#reuse').click()
  await p.waitForFunction(
    () =>
      window.inspectBlock().tick === -1 && document.querySelector('#status').textContent === '已暂停',
  )
  assert.equal(await p.locator('#status').textContent(), '已暂停')
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 6)
  const afterReuse = await state()
  assert.equal(afterReuse.bodies, 0)
  assert.equal(afterReuse.marks, 0)

  // 6. Blank retry -> empty draft
  await p.locator('#restart').click()
  await p.locator('#newRun').click()
  await p.waitForFunction(
    () =>
      window.inspectBlock().tick === -1 && document.querySelector('#status').textContent === '已暂停',
  )
  assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), 0)

  // Real-time replay of C with all close-ups and the final frozen crossing.
  await p.setViewportSize({ width: 1920, height: 1080 })
  await p.locator('#tl-demo').click()
  await p.locator('#demo-2').click()
  await p.evaluate(() => {
    window.framesM2 = []
    function collect(time) {
      window.framesM2.push(time)
      if (!document.querySelector('#panel .grade')) requestAnimationFrame(collect)
    }
    requestAnimationFrame(collect)
  })
  await p.locator('#tl-commit').click()
  await p.locator('#panel .grade').waitFor({ timeout: 45000 })
  const live = await state()
  assert.equal(live.chainTick, 945)
  assert.equal(live.rank, 'S')
  const sample = await p.evaluate(() => window.framesM2)
  const intervals = sample
    .slice(1)
    .map((t, i) => t - sample[i])
    .sort((a, b) => a - b)
  console.log(
    'Route C real-time smoke test',
    browser.version(),
    live.width,
    live.height,
    'frames',
    sample.length,
    'fps',
    ((1000 * intervals.length) / (sample.at(-1) - sample[0])).toFixed(1),
    'p95 ms',
    intervals[Math.floor(0.95 * intervals.length)].toFixed(1),
    'over 50ms',
    intervals.filter((x) => x > 50).length,
  )
  await p.setViewportSize({ width: 1440, height: 900 })

  // Freeze between rendered frames for repeatable close-up evidence without
  // skipping the production clock, simulation, UI or WebGL pipeline.
  await p.clock.install({ time: new Date('2026-12-13T00:00:00Z') })
  await p.clock.pauseAt(new Date('2026-12-13T00:00:03Z'))
  await p.reload()
  await p.waitForFunction(() => window.inspectBlock, {}, { polling: 50 })
  const advance = async (ms) => {
    await p.clock.fastForward(ms)
    return state()
  }
  await advance(34)
  assert.equal(await p.locator('vite-error-overlay').count(), 0)
  const click = (id) => p.locator('#' + id).dispatchEvent('click')
  const demo = async (index) => {
    await click('tl-demo')
    await click('demo-' + index)
    assert.equal(await p.locator('#timeline .tl-chip[data-idx]').count(), [6, 5, 5, 6][index])
    await click('tl-commit')
  }
  const atShot = async (tick, type) => {
    const s = await state()
    const next = await advance(Math.ceil(((tick - s.tick) * 1000) / 60))
    assert.equal(next.effects.at(-1).type, type)
    assert.ok(next.shot > 2.7)
  }
  await demo(0)
  await atShot(227, 'bisect')
  const cut = await advance(1110)
  assert.equal(cut.effects[0].links, 6)
  assert.equal(cut.effects[0].broken, false)
  await shot('m2-cut')
  assert.equal((await advance(450)).effects[0].broken, true)
  await shot('m2-split')
  await advance(1270)
  await atShot(410, 'pipe_crush')
  const crushed = await advance(1490)
  assert.ok(crushed.effects[1].lowerScale < 0.2, 'pipe_crush must flatten lower body')
  assert.equal(crushed.effects[1].upperScale, 1, 'pipe_crush must keep chest-up intact')
  assert.ok(crushed.particles > 0, 'pipe_crush must spawn dust cloud and impact particles')
  await shot('m2-head')
  await advance(1350)
  await atShot(523, 'electrocute')
  await advance(1230)
  await shot('m2-electric')
  await advance(385)
  await shot('m2-ember')
  await advance(670)
  await shot('m2-char')
  assert.equal((await advance(600)).tick, 523)
  await click('blank')
  await advance(50)
  assert.deepEqual((await state()).effects, [])
  await demo(1)
  await atShot(582, 'electrocute')
  for (let i = 0; i < 15; i++) await advance(200)
  await advance(1380)
  await shot('m2-witness')
  await advance(1120)
  assert.ok(await p.locator('#chain').isVisible())
  await shot('m2-panic')
  await atShot(938, 'crush')
  assert.equal((await state()).chainTick, 938)
  await advance(580)
  await shot('m2-truck')
  await advance(280)
  await shot('m2-impact')
  assert.ok((await advance(1040)).effects[1].scaleY <= 0.101)
  await shot('m2-crush')
  await advance(960)
  await atShot(2525, 'bisect')
  const chain = await advance(2900)
  assert.equal(chain.rank, 'S')
  assert.equal(chain.casualties, 0)
  assert.match(await p.locator('#panel').textContent(), /二段连锁/)
  await shot('m2-chain')
  await click('blank')
  await advance(60)
  await p.setViewportSize({ width: 390, height: 844 })
  await advance(60)
  await shot('m2-mobile')
  assert.ok(await p.locator('#tl-demo').isVisible())
  await p.setViewportSize({ width: 1440, height: 900 })
  await click('settings')
  await click('particles')
  await click('save')
  const noDust = await advance(60)
  assert.ok(!noDust.dust && !noDust.beams && noDust.shadows && noDust.lamps === 2)
  await click('settings')
  await p.selectOption('#quality', 'low')
  await p.selectOption('#closeup-mode', 'off')
  await click('save')
  await demo(1)
  const low = await advance(43500)
  assert.ok(!low.shadows && !low.beams && !low.dust && low.lamps === 0)
  assert.equal(low.shot, 0)
  assert.equal(low.marks, 0)
  assert.equal(low.rank, chain.rank)
  assert.deepEqual(low.events, chain.events)
  assert.equal(low.tick, chain.tick)

  await click('blank')
  await advance(60)
  for (const [index, tick] of [
    [2, 945],
    [3, 2278],
  ]) {
    await demo(index)
    const result = await advance(43500)
    assert.equal(result.rank, 'S')
    assert.equal(result.tick, tick)
    assert.equal(result.casualties, 0)
    await click('blank')
    await advance(60)
    const reset = await state()
    assert.deepEqual(reset.effects, [])
    assert.equal(reset.marks, 0)
    assert.equal(reset.chainTick, undefined)
  }
  // Exercise real-time selection, effect expiry, cooldown and resource reuse.
  const [u, v] = (await state()).haloPoints.POWERBOX
  await click('play')
  await p.mouse.click(u, v)
  assert.equal((await advance(100)).haloStates.POWERBOX, '准备中')
  assert.equal((await advance(500)).haloStates.POWERBOX, '生效中')
  assert.equal((await advance(2100)).haloStates.POWERBOX, '冷却中')
  assert.equal((await advance(1000)).haloStates.POWERBOX, '就绪')
  await click('restart')
  await click('newRun')
  await advance(60)
  await click('settings')
  await p.selectOption('#quality', 'std')
  await click('save')
  let baseline
  for (let i = 0; i < 10; i++) {
    await demo(0)
    const running = await advance(700)
    assert.equal(running.haloStates.CLAMP, '已消耗')
    assert.equal(running.haloStates.PAINT, '已预约')
    const win = await advance(10000)
    assert.equal(win.tick, 523)
    assert.equal(win.rank, 'S')
    await click('blank')
    const r = await advance(60)
    assert.deepEqual(r.effects, [])
    assert.deepEqual([r.bodies, r.colliders, r.joints, r.marks, r.particles], [0, 0, 0, 0, 0])
    assert.equal(r.halos, 8)
    assert.ok(r.staticCalls <= 24)
    baseline ??= [r.geometries, r.textures]
    assert.deepEqual([r.geometries, r.textures], baseline)
  }
  console.log('10 retries, stable geometries/textures', baseline)
  assert.deepEqual(errors, [])
  console.log(
    'PASS M2 browser E2E:',
    '13 actors,',
    'calls=' + init.calls,
    'staticCalls=' + init.staticCalls,
    'A/B/C/D rank=S, B chain=' + chain.chainTick,
    'tick=' + finished.tick,
    'screenshots in ' + outDir,
  )
} finally {
  if (errors.length) console.error('Browser errors:', errors)
  await browser.close()
}
