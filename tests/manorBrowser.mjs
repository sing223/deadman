import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const url = pathToFileURL('dist/DeadMan-M2.html').href + '?qa=1'
const out = process.argv[2] || process.env.QA_DIR || join(tmpdir(), 'DeadMan-Phase3-QA')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'msedge',
  args: ['--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (e) => errors.push(e.stack))
page.on('console', (m) => {
  if (['warning', 'error'].includes(m.type())) errors.push(m.text())
})
const state = () => page.evaluate(() => window.inspectManor())
const shot = (name) => page.screenshot({ path: join(out, 'manor-' + name + '.png') })
const click = (selector) => page.locator(selector).click()
const layer = (mode) =>
  page.waitForFunction((mode) => window.inspectManor().effectiveView === mode, mode)
const view = async (mode) => {
  await click(`[data-view="${mode}"]`)
  await page.waitForFunction((m) => window.inspectManor().viewMode === m, mode)
  if (mode !== 'auto') await layer(mode)
}
function budget(s) {
  assert.ok(
    s.staticCalls > 0 && s.staticCalls <= 24,
    `static draws ${s.staticCalls} in ${s.effectiveView}`,
  )
}
try {
  await page.goto(url)
  await page.waitForFunction(() => window.inspectManor?.().staticCalls > 0)
  assert.equal(page.url(), url)
  assert.equal(await page.title(), 'DEADMAN · 庄园夜宴')
  assert.equal(await page.locator('header h1').innerText(), '庄园夜宴')
  assert.equal(await page.locator('vite-error-overlay').count(), 0)
  const initial = await state()
  assert.equal(initial.level, 'manor-gala')
  assert.equal(initial.actors, 18)
  assert.equal(new Set(Object.values(initial.npcModels)).size, 10)
  assert.equal(initial.halos, 21)
  assert.equal(initial.visibleHalos.length, 9)
  assert.ok(initial.terraceVisible && initial.visibleHalos.includes('TERRACE_RAIL'))
  assert.equal(initial.conduitsVisible, true)
  assert.equal(initial.activePhase, null)
  assert.ok(await page.locator('#phase-banner').isHidden())
  assert.equal(initial.tick, -1)
  assert.equal(initial.lamps, 4)
  assert.equal(initial.moonColor, 0xb4ceff)
  assert.ok(initial.shadows)
  assert.match(
    await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundImage),
    /rgb\(10, 16, 30\)/,
  )
  assert.deepEqual(
    [initial.viewMode, initial.effectiveView, initial.zoom, initial.roofVisible],
    ['auto', 'exterior', 0.6, true],
  )
  budget(initial)
  await shot('exterior')
  assert.ok(initial.vision)
  await page.mouse.move(...initial.haloPoints.FIREWORKS_CONSOLE)
  const fireworkTip = '#device-tip[data-device="FIREWORKS_CONSOLE"][data-clue="1"]'
  await page.waitForSelector(fireworkTip + ':visible')
  assert.match(await page.locator(fireworkTip + ' .tip-clue').innerText(), /线索.*烟花高潮期/)

  // Aim two pixels below the projected neck pivot, inside the guard's torso.
  const [guardX, guardY] = initial.actorPoints.G2
  await page.mouse.move(guardX, guardY + 2)
  const guardClue = '#clue-bubble[data-target="G2"]:visible'
  await page.waitForSelector(guardClue)
  assert.match(await page.locator(guardClue).innerText(), /花园保安[\s\S]*烟花控制台/)
  await shot('clue-bubble')
  // Keep the pointer over the NPC so only the vision toggle can hide the clue & floor conduits.
  await page.locator('#vision').dispatchEvent('click')
  await page.waitForSelector('#clue-bubble', { state: 'hidden' })
  await page.waitForFunction(() => window.inspectManor().conduitsVisible === false)
  const hiddenVision = await state()
  assert.equal(hiddenVision.vision, false)
  assert.equal(hiddenVision.conduitsVisible, false)
  await page.mouse.move(40, 350)
  await shot('exterior-clean')
  await page.mouse.move(...initial.haloPoints.FIREWORKS_CONSOLE)
  await page.waitForSelector('#device-tip[data-device="FIREWORKS_CONSOLE"]:visible')
  assert.equal(await page.locator('#device-tip').getAttribute('data-clue'), null)
  assert.ok(await page.locator('#device-tip .tip-clue').isHidden())
  await click('#vision')
  await page.waitForFunction(() => window.inspectManor().conduitsVisible === true)
  assert.equal((await state()).conduitsVisible, true)
  await page.locator('#tag-G2').hover()
  await page.waitForSelector(guardClue)
  await click('#tag-G2')
  assert.match(await page.locator('#panel .clue-card').innerText(), /机会线索.*烟花控制台/)
  await click('#close')
  await page.mouse.click(...initial.haloPoints.TERRACE_RAIL)
  assert.equal(await page.locator('#panel h2').innerText(), '露台松动石栏')
  await click('#close')
  await page.mouse.click(...initial.haloPoints.CART_2F_CLEAN)
  assert.equal(await page.locator('#plan-form').count(), 0)
  await page.mouse.move(700, 400)
  await page.mouse.wheel(0, -210)
  await layer('2f')
  assert.equal((await state()).roofVisible, false)
  await page.evaluate(() => window.inspectManor().setZoom(1.12))
  await page.waitForFunction(() => window.inspectManor().haloPoints.GLASS_SCONCE[0] < 610)
  await page.mouse.move(60, 390)
  const upstairs = await state()
  budget(upstairs)
  assert.equal(upstairs.visibleHalos.length, 21)
  assert.ok(upstairs.terraceVisible && upstairs.visibleHalos.includes('TERRACE_RAIL'))
  assert.deepEqual(upstairs.walls, { north: true, south: false, east: false, west: true })
  await shot('interior-2f')
  await page.mouse.move(630, 410)
  await page.mouse.down()
  await page.mouse.move(670, 410)
  await page.mouse.up()
  await page.waitForFunction(() => window.inspectManor().walls.east)
  const straight = await state()
  budget(straight)
  assert.deepEqual(straight.walls, { north: true, south: false, east: true, west: true })
  await page.mouse.down()
  await page.mouse.move(630, 410)
  await page.mouse.up()
  await page.waitForFunction(() => !window.inspectManor().walls.east)
  await page.mouse.move(50, 350)
  await view('1f')
  const downstairs = await state()
  budget(downstairs)
  assert.equal(downstairs.floor2Visible, false)
  assert.equal(downstairs.visibleHalos.length, 16)
  assert.equal(downstairs.terraceVisible, false)
  assert.ok(!downstairs.visibleHalos.includes('TERRACE_RAIL'))
  await shot('interior-1f')
  await click('#vision')
  await page.waitForFunction(() => window.inspectManor().conduitsVisible === false)
  assert.equal((await state()).conduitsVisible, false)
  await shot('interior-1f-clean')
  await click('#vision')
  await page.waitForFunction(() => window.inspectManor().conduitsVisible === true)
  assert.equal((await state()).conduitsVisible, true)
  await page.mouse.click(...downstairs.haloPoints.SAW_GUARD)
  assert.equal(await page.locator('#panel h2').innerText(), '冰雕锯护罩')
  assert.equal(await page.locator('#ev-kind option[value="cart_tip"]').count(), 1)
  assert.equal(await page.locator('#ev-kind option[value="phase_start"]').count(), 1)
  for (const id of ['FIREWORKS', 'VIP_EVAC'])
    assert.equal(await page.locator(`#ev-source option[value="${id}"]`).count(), 1)
  await page.locator('#delay').focus()
  await page.keyboard.press('2')
  assert.equal((await state()).viewMode, '1f')
  await click('#close')
  await view('2f')
  assert.ok((await state()).floor2Visible)
  await view('exterior')
  assert.ok((await state()).roofVisible)
  await view('auto')
  await layer('2f')
  await page.keyboard.press('3')
  await layer('exterior')
  await page.keyboard.press('0')
  await layer('2f')
  await click('#vision')
  await page.waitForSelector('#m2-links path', { state: 'detached' })
  await page.keyboard.down('Tab')
  await page.waitForSelector('#m2-links path')
  await page.keyboard.up('Tab')
  await page.waitForSelector('#m2-links path', { state: 'detached' })
  await click('#vision')
  for (const id of ['T1', 'T2']) {
    const selector = `[data-follow="${id}"]`
    await click(selector)
    assert.equal((await state()).follow, id)
    await click(selector)
    assert.equal((await state()).follow, null)
  }
  await click('#home')
  await layer('exterior')
  await page.evaluate(() => window.inspectManor().setZoom(0.8))
  await layer('2f')
  for (const [id, pt] of Object.entries((await state()).haloPoints)) {
    await page.mouse.move(...pt)
    await page.waitForSelector(`#device-tip[data-device="${id}"]:visible`)
  }
  await click('#home')
  await click('#plans')
  assert.equal(await page.locator('[data-quick-dev] svg').count(), 21)
  for (const id of ['CART_W', 'GAS_VALVE']) {
    await click(`[data-quick-dev="${id}"]`)
    await click('#plan-form button[type=submit]')
  }
  await click('#close')
  const chips = page.locator('#timeline [data-idx]')
  await chips.first().dragTo(chips.last())
  assert.match(await chips.first().textContent(), /露台燃气阀/)
  await click('[data-move="0:1"]')
  assert.match(await chips.first().textContent(), /香槟推车/)
  await chips.first().click({ button: 'right' })
  assert.equal(await chips.count(), 1)
  await click('#tl-clear')
  assert.equal(await chips.count(), 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  await page.setViewportSize({ width: 1440, height: 900 })

  // Only advance wall time between rendered frames. All orders, clock steps,
  // Rapier effects and camera transitions still go through the production UI.
  await page.clock.install({ time: new Date('2026-12-14T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-12-14T00:00:04Z'))
  await page.reload()
  await page.waitForFunction(() => window.inspectManor, undefined, { polling: 50 })
  const press = (id) => page.locator('#' + id).dispatchEvent('click')
  const advance = async (ms) => {
    await page.clock.fastForward(ms)
    const s = await state()
    budget(s)
    return s
  }
  const advanceTo = async (tick) => {
    const start = await state()
    assert.equal(start.speed, 2)
    assert.equal(start.shot, 0)
    const s = await advance(Math.ceil(((tick - start.tick) * 1000) / 120))
    assert.equal(s.tick, tick)
    return s
  }
  await advance(50)
  await press('speeds button:nth-child(3)')
  const routes = [
    [
      'A',
      2,
      [
        [2500, 'fall_smash'],
        [2842, 'electrocute'],
      ],
      ['cart_tip', 'sprinkler', 'panic_spread'],
    ],
    [
      'B',
      2,
      [
        [887, 'decapitate'],
        [1097, 'electrocute'],
      ],
      ['rolling_head', 'cart_tip'],
    ],
    ['C', 3, [[4631, 'explode']], ['crash_block', 'reroute', 'cigar']],
    [
      'D',
      4,
      [
        [438, 'electrocute'],
        [1127, 'bisect'],
      ],
      ['wet', 'slip'],
    ],
    ['E', 3, [[1485, 'crush']], ['activated']],
    ['F', 2, [[713, 'fall_smash']], ['phase_start', 'effect'], ['fall_smash', 'crush']],
    [
      'G',
      4,
      [
        [1127, 'bisect'],
        [2100, 'drown'],
      ],
      ['champagne_serve', 'sick', 'wet'],
    ],
    ['H', 3, [[1493, 'crush']], ['phase_start', 'effect']],
  ]
  let memory
  for (let pass = 0; pass < 2; pass++)
    for (const [i, [letter, chipCount, shots, required, deaths]] of routes.entries()) {
      if (letter === 'B') {
        await page.evaluate(() => {
          const game = window.inspectManor()
          game.setZoom(0.87)
          game.setViewMode('2f')
        })
        await advance(50)
      }
      await press('tl-demo')
      await press('demo-' + i)
      assert.equal(await chips.count(), chipCount)
      const before = await state()
      await press('tl-commit')
      if (letter === 'F') {
        await advanceTo(650)
        const sky = await advanceTo(680)
        assert.deepEqual(sky.activePhase, { id: 'FIREWORKS', name: '烟花高潮期', endTick: 1512 })
        assert.ok(sky.particles > 0)
        const banner = page.locator('#phase-banner[data-phase="FIREWORKS"]:visible')
        assert.ok(await banner.isVisible())
        assert.match(await banner.innerText(), /烟花高潮期\s*剩余 13\.87s/)
        await shot('routeF-fireworks')
      } else if (letter === 'H') {
        const evac = await advanceTo(900)
        assert.deepEqual(evac.activePhase, { id: 'VIP_EVAC', name: 'VIP 紧急撤离期', endTick: Infinity })
        const banner = page.locator('#phase-banner[data-phase="VIP_EVAC"]:visible')
        assert.ok(await banner.isVisible())
        assert.match(await banner.innerText(), /VIP 紧急撤离期\s*持续生效/)
      }
      for (const [tick, type] of shots) {
        if (letter === 'G' && type === 'drown') {
          await advanceTo(1520)
          assert.equal(await page.locator('.t-chip.condition[data-follow="T1"] em').innerText(), '腹痛')
        }
        const s = await advanceTo(tick)
        assert.equal(s.shotType, type)
        assert.ok(await page.locator('#phase-banner').isHidden())
        if (letter === 'F') {
          const aerial = await advance(1330)
          assert.ok(aerial.terraceRailBroken && aerial.terraceVisible && aerial.roofVisible)
          assert.equal(aerial.effectiveView, 'exterior')
          assert.equal(aerial.railingBroken, false)
          await shot('routeF-aerial')
          const impact = await advance(730)
          assert.ok(impact.shot > 0 && impact.headSmashedCount >= 1)
        } else if (type === 'fall_smash') {
          const launch = await advance(550)
          assert.ok(launch.floor2Visible && launch.railingBroken && !launch.roofVisible)
          await advance(780)
          await shot('routeA-plunge')
          const smashed = await advance(730)
          assert.ok(smashed.focus[1] < launch.focus[1] - 3)
          assert.ok(smashed.headSmashedCount >= 1 && smashed.marks > 0 && smashed.accessoryBodies > 0)
          await shot('routeA-fallsmash')
        } else if (type === 'decapitate') {
          const close = await advance(1110)
          assert.equal(close.effectiveView, '1f')
          assert.ok(close.particles > 0)
          await shot('routeB-decap')
        } else if (type === 'explode') {
          const blast = await advance(978)
          assert.ok(blast.marks > 0 && blast.particles >= 220)
          await shot('routeC-explode')
        } else if (type === 'electrocute' && letter === 'D') {
          await advance(1050)
          await shot('routeD-xray')
        } else if (type === 'drown' && letter === 'G') {
          const dunk = await advance(1450)
          assert.equal(dunk.effectiveView, '1f')
          assert.equal(dunk.roofVisible, false)
          assert.equal(dunk.walls.south, false)
          assert.ok(dunk.focus[0] < -16 && dunk.accessoryBodies > 0)
          await shot('routeG-restroom')
        } else if (letter === 'H') {
          const crash = await advance(794)
          assert.equal(crash.effectiveView, 'exterior')
          await shot('routeH-evac')
        } else if (type === 'crush') {
          const impact = await advance(794)
          assert.ok(Math.abs(impact.chandelierY - 0.72) < 0.01)
          await shot('routeE-chandelier')
        } else await advance(1110)
        if (letter === 'B' && type === 'decapitate') {
          await page.keyboard.press('Escape')
          await advance(25)
        } else await advance(Math.ceil((await state()).shot * 1000) + 2)
        const restored = await state()
        assert.equal(restored.shot, 0)
        assert.equal(restored.viewMode, before.viewMode)
        assert.equal(restored.zoom, before.zoom)
        assert.equal(restored.effectiveView, before.effectiveView)
        assert.deepEqual(restored.focus, before.focus)
      }
      const result = await state()
      assert.equal(await page.locator('#panel .grade').innerText(), 'S')
      assert.deepEqual(
        [result.rank, result.casualties, result.targetsDead, result.lost],
        ['S', 0, 2, false],
      )
      assert.deepEqual(
        result.events.filter((e) => e.kind === 'death').map((e) => e.deathType),
        deaths ?? (shots.length === 2 ? shots.map((x) => x[1]) : [shots[0][1], shots[0][1]]),
      )
      for (const kind of required)
        assert.ok(
          result.events.some((e) => e.kind === kind),
          kind,
        )
      if (letter === 'A') {
        assert.ok(result.railingBroken && result.headSmashedCount >= 1 && result.accessoryBodies > 0)
        await shot('routeA-result')
      }
      if (letter === 'E')
        assert.ok(
          result.events.some(
            (e) => e.kind === 'effect' && e.source === 'CHANDELIER_DROP' && e.affected.length === 2,
          ),
        )
      if (letter === 'E') assert.ok(Math.abs(result.chandelierY - 0.72) < 0.01)
      console.log(
        letter,
        'S',
        result.tick,
        'casualties',
        result.casualties,
        'accessories',
        result.accessoryBodies,
      )
      await press('blank')
      const clean = await advance(50)
      assert.deepEqual([clean.tick, clean.railingBroken, clean.headSmashedCount], [-1, false, 0])
      assert.equal(clean.terraceRailBroken, false)
      assert.equal(clean.activePhase, null)
      assert.ok(await page.locator('#phase-banner').isHidden())
      assert.deepEqual(
        [
          clean.bodies,
          clean.joints,
          clean.colliders,
          clean.accessoryBodies,
          clean.marks,
          clean.particles,
        ],
        [0, 0, 0, 0, 0, 0],
      )
      assert.equal(clean.effects.length, 0)
      assert.equal(clean.halos, 21)
      // First visits upload previously hidden meshes (e.g. the crash hazards).
      // Repeat every route after all eight have exercised their distinct effects.
      console.log('reset', clean.geometries, clean.textures)
      if (pass || i === routes.length - 1) {
        memory ??= [clean.geometries, clean.textures]
        assert.deepEqual([clean.geometries, clean.textures], memory)
      }
    }
  await press('settings')
  assert.match(await page.locator('label:has(#simple)').innerText(), /触电防闪烁平滑模式/)
  await press('simple')
  await press('save')
  assert.equal((await advance(50)).lamps, 1)
  await page.clock.resume()
  await click('nav a[href*="level=block"]')
  await page.waitForFunction(() => window.inspectBlock)
  assert.equal(new URL(page.url()).searchParams.get('level'), 'block')
  assert.equal(await page.title(), 'DEADMAN · 街角工地与咖啡馆')
  assert.equal(await page.evaluate(() => window.inspectBlock().actors), 13)
  // Verify bidirectional switch BACK to Manor Gala from Block!
  await click('nav a[href*="level=manor"]')
  await page.waitForFunction(() => window.inspectManor)
  assert.equal(new URL(page.url()).searchParams.get('level'), 'manor')
  assert.equal(await page.title(), 'DEADMAN · 庄园夜宴')
  // Verify embedded Level Editor on Manor Gala (?level=manor&editor=1&qa=1)
  await click('nav a[href*="editor=1"]')
  await page.waitForFunction(() => window.inspectEditor && window.inspectManor && window.inspectManor().staticCalls > 0)
  const ed0 = await page.evaluate(() => window.inspectEditor())
  assert.equal(ed0.playtesting, false)
  assert.equal(ed0.issues.filter((i) => i.severity === 'error').length, 0)
  await page.locator('#editor-dock [data-tool="nav-node"]').click()
  await page.mouse.click(720, 440)
  await page.waitForFunction((n) => window.inspectEditor().nodes === n, ed0.nodes + 1)
  await page.locator('#editor-dock [data-tool="place-prop"]').click()
  await page.mouse.click(760, 460)
  await page.waitForFunction((n) => window.inspectEditor().primitives === n, ed0.primitives + 1)
  await shot('editor')
  await page.locator('#ed-playtest').click()
  await page.waitForFunction(() => window.inspectEditor().playtesting === true)
  await page.locator('#ed-bind-baseline').click()
  await page.waitForFunction(() => window.inspectEditor().baselines === 1)
  await page.locator('#ed-playtest').click()
  await page.waitForFunction(() => window.inspectEditor().playtesting === false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS Manor Gala',
    browser.version(),
    'staticCalls',
    initial.staticCalls,
    upstairs.staticCalls,
    downstairs.staticCalls,
    'straight',
    straight.staticCalls,
    'resources',
    memory,
    'screenshots',
    out,
  )
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
