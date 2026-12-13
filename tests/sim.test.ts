import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulation, schedule, Clock } from '../src/sim.ts'
import { device, bell, run, windows } from './record.ts'

test('AT-02 pause, change speed and hide, retain due step', () => {
  for (const fps of [30, 60, 120]) {
    const s = new Simulation(),
      c = new Clock()
    s.submit([device(90)])
    c.resume(0)
    for (let i = 1; i <= fps / 2; i++) c.advance((i * 1000) / fps, s)
    assert.equal(s.last, 29)
    c.pause()
    c.speed = 2
    c.advance(50000, s)
    assert.equal(s.next, 30)
    s.submit([...s.draft(), bell])
    c.resume(50000)
    c.advance(50500, s)
    assert.equal(s.started, undefined)
    c.advance(50510, s)
    assert.equal(s.started, 90)
  }
})
test('AT-03 F1 F2 F5 boundaries', () => {
  const pending = new Simulation()
  pending.submit([device(204)])
  while (pending.next <= 228) {
    assert.equal(pending.lost, false)
    pending.step()
  }
  assert.equal(pending.lost, true)
  for (const [t, rank, hit] of [
    [162, 'A', ['T1', 'N1']],
    [180, 'A', ['T1']],
    [204, null, []],
  ] as const) {
    const s = run([device(t)])
    assert.deepEqual([s.started, s.effect, s.rank, [...s.dead], s.lost], [t, t + 24, rank, hit, !rank])
  }
})
test('AT-04 causal path, baseline and variant', () => {
  const s = run([bell, device(0, 'T1')])
  assert.deepEqual([s.started, s.effect, s.rank, s.casualties], [241, 265, 'S', 0])
  assert.equal(run([bell, device(240)]).rank, 'A')
  for (const v of [false, true]) {
    const f = run([device(0, 'T1')], v)
    assert.deepEqual([f.started, f.effect, f.rank, f.casualties], [181, 205, 'A', Number(v)])
  }
  assert.deepEqual(windows(), [2.8, 2.9, 3, 3.1, 3.2, 3.3])
  assert.deepEqual(windows(true), [3.2, 3.3])
  assert.deepEqual(
    windows(false, true),
    Array.from({ length: 15 }, (_, i) => (36 + i) / 10),
  )
})
test('AT-05 entry is an edge, one shot, delay from event', () => {
  const s = new Simulation()
  while (s.next <= 180) s.step()
  s.submit([device(0, 'T1')])
  while (s.next <= 240) s.step()
  assert.equal(s.started, undefined)
  assert.equal(run([device(60, 'T1')]).started, 240)
  assert.equal(run([device(0, 'T1')]).events.filter((e) => e.kind === 'schedule').length, 1)
})
test('AT-06 same-step contention, cancellation and atomic validation', () => {
  const s = run([device(180), device(180)])
  assert.equal(s.events.filter((e) => e.kind === 'start').length, 1)
  assert.match(s.events.find((e) => e.kind === 'reject')!.message, /#2 机关已使用/)
  const b = new Simulation()
  b.submit([device(180), device(180)])
  assert.throws(() => b.submit([bell, device(-6)]))
  assert.equal(b.queue.length, 2)
  b.submit(b.draft().slice(1))
  while (!b.rank && b.next < 250) b.step()
  assert.match(b.events.find((e) => e.kind === 'start')!.message, /#2/)
})
test('AT-07 close-up cannot change score, pause outranks skip', () => {
  for (const mode of ['off', 'skip', 'watch', 'extra']) {
    const l = schedule()
    if (mode === 'extra') l.actors.push({ ...l.actors[0], id: 'T2', enter: 400, leave: 450 })
    const s = new Simulation(l),
      c = new Clock()
    c.cinematic = mode !== 'off'
    c.speed = 2
    s.submit([device(180)])
    c.resume(0)
    c.advance(1710, s)
    assert.equal(!!c.shot, mode !== 'off')
    if (mode === 'extra') {
      c.pause()
      c.skip()
      c.advance(4000, s)
      assert.equal(s.last, 204)
      c.resume(4000)
      c.advance(4500, s)
      assert.equal(s.last, 264)
    } else {
      if (mode === 'skip') c.skip()
      c.advance(6000, s)
      assert.deepEqual([s.rank, s.last, c.shot], ['A', 204, 0])
    }
  }
})
test('AT-08 only opening orders are retained, retry is idle', () => {
  const s = new Simulation()
  s.submit([device(204)])
  s.step()
  s.submit([...s.draft(), { ...bell, delay: 240 }])
  while (s.next < 260) s.step()
  assert.equal(s.lost, true)
  assert.equal(s.opening.length, 1)
  const b = new Simulation(s.level)
  assert.deepEqual([b.next, b.queue, b.bell, b.started], [0, [], undefined, undefined])
  assert.throws(() => new Simulation({ ...s.level, actors: [...s.level.actors, s.level.actors[0]] }))
})
