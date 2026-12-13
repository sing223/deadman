import { Clock, Simulation } from './sim.ts'
import { preset, type Quality } from './effects.ts'
import type { world } from './world.ts'

type Mode = 'crowd' | 'branch' | 'shot'
const modes: Mode[] = ['crowd', 'branch', 'shot']
export function laboratory(scene: ReturnType<typeof world>) {
  document.body.classList.add('lab')
  const controls = document.createElement('section')
  controls.id = 'lab'
  controls.innerHTML = `<strong>性能测试</strong>
    <select aria-label="场景"><option>13 人全图</option><option>2 倍速改道</option><option>地板机关特写</option></select>
    <select aria-label="画质"><option>标准画质</option><option>低画质</option></select>
    <button>返回谜题</button><output></output>`
  document.body.append(controls)
  const [type, quality] = controls.querySelectorAll('select')
  const output = controls.querySelector('output')!
  controls.querySelector('button')!.onclick = () => {
    location.search = ''
  }
  let sim: Simulation, clock: Clock, mode: Mode
  let end = false,
    rounds = 0,
    start = 0,
    last = 0,
    frames = 0,
    hud = 0
  let sample:
    | {
        warm: number
        duration: number
        from: number
        rows: number[][]
        events: unknown[]
        done: (value: unknown) => void
      }
    | undefined
  function reset(now: number) {
    scene.release()
    end = false
    sim = new Simulation()
    clock = new Clock()
    clock.speed = mode === 'crowd' ? 1 : 2
    clock.cinematic = mode === 'shot'
    if (clock.cinematic) sim.submit([{ action: 'DEVICE', delay: 180 }])
    else scene.stress.update(0, mode === 'branch')
    clock.resume(now)
  }
  function setup(m: Mode, low: boolean, override: Partial<Quality> = {}) {
    mode = m
    type.selectedIndex = modes.indexOf(m)
    quality.selectedIndex = Number(low)
    Object.assign(scene.quality, preset(low), override)
    scene.reset()
    start = last = hud = performance.now()
    frames = rounds = 0
    reset(start)
  }
  function frame(now: number) {
    if (now < last) {
      requestAnimationFrame(frame)
      return
    }
    if (end) reset(now)
    scene.stress.beginFrame()
    const before = sim.next
    const inShot = !!clock.shot
    clock.advance(
      now,
      sim,
      mode === 'shot' ? undefined : (t) => scene.stress.update(t, mode === 'branch'),
    )
    const phase = clock.shot ? (inShot ? 2 : 1) : inShot ? 3 : 0
    if (phase === 1) {
      rounds++
      sample?.events.push({
        round: rounds,
        steps: sim.events,
        rank: sim.rank,
        casualties: sim.casualties,
      })
    }
    scene.render(sim, clock, false, now, mode === 'shot' ? 'play' : mode)
    end = !!sim.rank && !clock.shot
    const d = scene.stats()
    frames++
    if (now - hud >= 500) {
      output.textContent = `${((frames * 1000) / (now - hud)).toFixed(1)} FPS　${d.actors} 人　${d.calls} 次绘制　${d.active} 活跃刚体　${clock.backlog} 欠步`
      hud = now
      frames = 0
    }
    if (sample && now - start >= sample.warm) {
      if (!sample.from) sample.from = now
      else {
        sample.rows.push([
          now - sample.from,
          now - last,
          sim.next - before,
          clock.backlog,
          d.pathMs,
          d.calls,
          d.triangles,
          d.active,
          d.bodies,
          d.branches,
          d.particles,
          phase,
          d.actors,
          d.geometries,
          d.textures,
          d.staticCalls,
        ])
        if (now - sample.from >= sample.duration) {
          sample.done({
            resolution: [d.width, d.height],
            quality: { ...scene.quality },
            mode,
            rounds,
            columns: [
              'elapsedMs',
              'frameMs',
              'steps',
              'debt',
              'pathMs',
              'calls',
              'triangles',
              'active',
              'bodies',
              'branches',
              'particles',
              'phase',
              'actors',
              'geometries',
              'textures',
              'staticCalls',
            ],
            rows: sample.rows,
            events: sample.events,
          })
          sample = undefined
        }
      }
    }
    last = now
    requestAnimationFrame(frame)
  }
  type.onchange = quality.onchange = () => setup(modes[type.selectedIndex], !!quality.selectedIndex)
  setup('crowd', false)
  // Only the isolated lab exposes this timed recorder to the measurement script.
  Object.assign(window, {
    measure: (m: Mode, low: boolean, warm: number, duration: number, override: Partial<Quality>) => {
      setup(m, low, override)
      return new Promise((done) => {
        sample = { warm, duration, from: 0, rows: [], events: [], done }
      })
    },
  })
  requestAnimationFrame(frame)
}
