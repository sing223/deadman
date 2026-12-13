import cafe from './cafe.json' with { type: 'json' }

export type Level = typeof cafe
export function validate(level: Level) {
  const error = (field: string) => {
    throw Error(level.level + ' 配置错误 / ' + field)
  }
  const tick = (n: number) => Number.isSafeInteger(n) && n >= 0
  const { actors, bell, device, variant, zone } = level
  if (level.revision !== 1 || level.rules !== 1 || !tick(level.seed)) error('version/seed')
  if (!actors.some((a) => a.target)) error('actors.target')
  const ids = new Set<string>()
  for (const a of actors) {
    if (!a.id || ids.has(a.id)) error(a.id + '.id')
    ids.add(a.id)
    if (!tick(a.enter) || !a.enter || !tick(a.leave) || a.leave <= a.enter) error(a.id + '.enter/leave')
    if (![a.start, a.end, a.lane].every(Number.isFinite)) error(a.id + '.path')
  }
  const base = actors.find((a) => a.id === bell.actor)
  if (
    !base?.target ||
    !tick(bell.before) ||
    bell.before > base.enter ||
    !tick(bell.enter) ||
    bell.enter <= bell.before ||
    !tick(bell.leave) ||
    bell.leave <= bell.enter
  )
    error('bell')
  const passer = actors.find((a) => a.id === variant.actor)
  if (!passer || !tick(variant.leave) || variant.leave <= passer.enter) error('variant')
  if (device.zone !== zone.id || !tick(device.prepare) || !(zone.size > 0)) error('device.zone/prepare')
  return level
}
export function schedule(variant = false) {
  const level = structuredClone(validate(cafe))
  if (variant) level.actors.find((a) => a.id === level.variant.actor)!.leave = level.variant.leave
  return level
}

export type Action = 'BELL' | 'DEVICE'
export type Plan = { action: Action; delay: number; when?: string; keep?: number }
export type Order = Plan & { id: number; due?: number; cause?: number }
export type Entry = {
  id: number
  tick: number
  kind: string
  source: string
  affected: string[]
  parents: number[]
  message: string
  accident?: number
}
export const names = { BELL: '取餐铃', DEVICE: '地板机关' }
export const hz = 60
export const seconds = (ticks: number) => (ticks / hz).toFixed(ticks % 6 ? 2 : 1)

export class Simulation {
  readonly level: Level
  next = 0
  queue: Order[] = []
  opening: Plan[] = []
  inputs: { tick: number; plans: Plan[] }[] = []
  events: Entry[] = []
  dead = new Set<string>()
  rank: 'S' | 'A' | 'B' | null = null
  bell?: number
  started?: number
  effect?: number
  private serial = 0
  private origin?: number
  constructor(level = schedule()) {
    this.level = validate(level)
  }
  get last() {
    return this.next - 1
  }
  get casualties() {
    return this.level.actors.filter((a) => !a.target && this.dead.has(a.id)).length
  }
  get lost() {
    const pending =
      this.started !== undefined || this.queue.some((o) => o.action === 'DEVICE' && o.due !== undefined)
    return (
      !this.rank &&
      (this.effect !== undefined ||
        (!pending &&
          this.level.actors.some(
            (a) =>
              a.target &&
              !this.dead.has(a.id) &&
              this.next + this.level.device.prepare >= this.route(a.id).leave &&
              !(a.id === this.level.bell.actor && this.next < this.level.bell.before && !this.bell),
          )))
    )
  }
  route(id: string) {
    const a = this.level.actors.find((a) => a.id === id)!
    return this.bell && id === this.level.bell.actor ? { ...a, ...this.level.bell } : a
  }
  inside(id: string, t = this.last) {
    const r = this.route(id)
    return !this.dead.has(id) && t >= r.enter && t < r.leave
  }
  unavailable(action: Action) {
    if (action === 'DEVICE')
      return this.started === undefined
        ? ''
        : this.effect === undefined
          ? '准备中，无法撤销'
          : '机关已使用'
    return this.bell ? '取餐铃已使用' : this.next >= this.level.bell.before ? '已过分岔口' : ''
  }
  private log(
    kind: string,
    source: string,
    message: string,
    affected: string[] = [],
    parents: number[] = [],
    accident?: number,
  ) {
    const id = this.events.length + 1
    this.events.push({ id, tick: this.next, kind, source, affected, parents, message, accident })
    return id
  }
  draft(): Plan[] {
    return this.queue.map((o) => ({ action: o.action, delay: o.delay, when: o.when, keep: o.id }))
  }
  // Unmodified orders retain their absolute due step and event ancestry.
  submit(plans: Plan[]) {
    if (this.rank) throw Error('本局已结束')
    let seq = this.serial
    const kept = new Set<number>()
    const orders = plans.map((p) => {
      if (p.keep !== undefined) {
        const o = this.queue.find((o) => o.id === p.keep)
        if (!o || kept.has(o.id) || o.action !== p.action || o.delay !== p.delay || o.when !== p.when)
          throw Error('预约已变化')
        kept.add(o.id)
        return o
      }
      if (
        !(p.action === 'BELL' || p.action === 'DEVICE') ||
        !Number.isSafeInteger(p.delay) ||
        p.delay < 0 ||
        p.delay % 6 ||
        !Number.isSafeInteger(this.next + p.delay)
      )
        throw Error('请以 0.1 秒为单位设置非负延时')
      if (
        p.when !== undefined &&
        !this.level.actors.some((a) => a.id === p.when && !this.dead.has(a.id))
      )
        throw Error('角色不可用')
      if (this.unavailable(p.action)) throw Error(this.unavailable(p.action))
      return { ...p, id: ++seq, due: p.when ? undefined : this.next + p.delay }
    })
    for (const o of this.queue) if (!kept.has(o.id)) this.log('cancel', o.action, '已取消 #' + o.id)
    for (const o of orders)
      if (!kept.has(o.id))
        this.log(
          'submit',
          o.action,
          '#' +
            o.id +
            ' ' +
            (o.when ? o.when + ' 进区后 ' + seconds(o.delay) + ' 秒' : '排期第 ' + o.due + ' 步'),
        )
    this.serial = seq
    this.queue = orders
    this.inputs.push({ tick: this.next, plans: structuredClone(plans) })
    if (!this.next) this.opening = orders.map(({ action, delay, when }) => ({ action, delay, when }))
  }
  private start(o: Order) {
    const reason = this.unavailable(o.action)
    if (reason) {
      this.log('reject', o.action, '#' + o.id + ' ' + (o.action === 'DEVICE' ? '机关已使用' : reason))
      return
    }
    const event = this.log('start', o.action, '#' + o.id + ' 启动', [], o.cause ? [o.cause] : [])
    if (o.action === 'BELL') {
      this.bell = this.log('turn', 'BELL', '取餐铃使目标改道', [this.level.bell.actor], [event])
    } else {
      this.started = this.next
      this.origin = event
    }
  }
  private resolve() {
    this.effect = this.next
    const hit = this.level.actors.filter((a) => this.inside(a.id, this.next))
    const accident = this.origin!
    const result = this.log(
      'effect',
      'DEVICE',
      hit.length ? '机关生效' : '区域无人，机关落空',
      hit.map((a) => a.id),
      [accident],
      accident,
    )
    for (const a of hit) {
      this.dead.add(a.id)
      this.log('death', 'DEVICE', a.target ? '目标完成' : '波及路人', [a.id], [result], accident)
    }
    if (this.level.actors.every((a) => !a.target || this.dead.has(a.id))) {
      const trigger = this.events[accident - 1].parents[0]
      const chain = !!this.bell && this.events[trigger - 1]?.parents.includes(this.bell)
      this.rank = this.casualties >= 2 ? 'B' : !this.casualties && chain ? 'S' : 'A'
      this.log(
        'finish',
        'Z',
        this.rank + ' 级 · ' + (chain ? '取餐改道连锁' : '无连锁'),
        [],
        [result],
        accident,
      )
    }
  }
  step() {
    if (this.rank) return
    const t = this.next
    for (const o of this.queue) if (o.due === t) this.start(o)
    this.queue = this.queue.filter((o) => o.due !== t)
    const entrants = this.level.actors.filter((a) => this.inside(a.id, t) && !this.inside(a.id, t - 1))
    if (this.started !== undefined && t === this.started + this.level.device.prepare) this.resolve()
    for (const { id } of entrants) {
      const parent = this.bell && id === this.level.bell.actor ? [this.bell] : []
      const e = this.log('enter', id, id + ' 进入 Z 区', [id], parent)
      if (!this.rank)
        for (const o of this.queue)
          if (o.when === id && o.due === undefined) {
            o.due = t + Math.max(1, o.delay)
            o.cause = e
            this.log('schedule', o.action, '#' + o.id + ' 排期第 ' + o.due + ' 步', [], [e])
          }
    }
    if (!this.rank)
      this.queue = this.queue.filter((o) => {
        if (o.due !== undefined || !o.when || (!this.dead.has(o.when) && t < this.route(o.when).leave))
          return true
        this.log('reject', o.action, '#' + o.id + ' ' + o.when + ' 已离场或死亡')
        return false
      })
    this.next++
  }
}

export class Clock {
  paused = true
  speed = 1
  cinematic = true
  shot = 0
  private debt = 0
  get backlog() {
    return Math.max(0, Math.floor(this.debt))
  }
  private stamp?: number
  pause() {
    this.paused = true
    this.stamp = undefined
  }
  resume(now: number) {
    this.paused = false
    this.stamp = now
  }
  skip() {
    this.shot = 0
  }
  advance(now: number, sim: Simulation, afterStep?: (tick: number) => void) {
    if (this.paused || this.stamp === undefined) return
    const dt = Math.max(0, now - this.stamp) / 1000
    this.stamp = now
    if (!sim.rank) this.debt += dt * hz * (this.shot ? 0.18 : this.speed)
    this.shot = Math.max(0, this.shot - dt)
    while (!sim.rank && this.debt >= 1 - 1e-9) {
      const n = sim.dead.size
      sim.step()
      afterStep?.(sim.last)
      this.debt--
      if (sim.rank) this.debt = 0
      if (
        this.cinematic &&
        sim.dead.size > n &&
        sim.level.actors.some((a) => a.target && sim.dead.has(a.id))
      )
        this.shot = 2.8
    }
  }
}
