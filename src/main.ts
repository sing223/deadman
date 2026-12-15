import './style.css'
import R from '@dimforge/rapier3d-compat'
import { preset } from './effects.ts'
import { laboratory } from './lab.ts'
import { startBlockMode, startManorMode } from './blockUi.ts'
import {
  createIcons,
  Crosshair,
  UserRound,
  BellRing,
  Layers,
  RotateCcw,
  Settings2,
  CircleHelp,
  Eye,
  Mouse,
  Play,
  Pause,
  ListOrdered,
  LocateFixed,
  Pencil,
  X,
  Trash2,
} from 'lucide'
import { Clock, Simulation, schedule, seconds, names, type Plan, type Action } from './sim.ts'
import { world } from './world.ts'

const icons = {
  Crosshair,
  UserRound,
  BellRing,
  Layers,
  RotateCcw,
  Settings2,
  CircleHelp,
  Eye,
  Mouse,
  Play,
  Pause,
  ListOrdered,
  LocateFixed,
  Pencil,
  X,
  Trash2,
}

function startCafeMode(isLab: boolean) {
  const paint = () => createIcons({ icons })
  const $ = (id: string) => document.getElementById(id)!
  const on = (id: string, fn: () => void) => {
    $(id).onclick = fn
  }
  const dialog = document.querySelector('dialog')!
  const panel = $('panel')
  const title = (name: string) =>
    `<div class="row"><h2>${name}</h2><button class="small" id="close" aria-label="关闭"><i data-lucide="x"></i></button></div>`
  const button = (id: string, text: string, primary = false) =>
    `<button class="wide ${primary ? 'primary' : ''}" id="${id}">${text}</button>`
  let sim = new Simulation(),
    clock = new Clock(),
    variant = false
  let draft: Plan[] = [],
    changed = false,
    vision = true,
    tab = false,
    page = '',
    previous = '',
    notice = ''
  let lastEvents = 0,
    wasShot = false,
    shownResult = false
  const scene = world(sim, (id) => {
    if (!isLab) select(id)
  })
  const prepare = (a: Action) => (a === 'DEVICE' ? sim.level.device.prepare : 0)
  const actionInfo = (a: Action) =>
    a === 'DEVICE'
      ? `Z 区 · 一次性 · 准备 ${seconds(prepare(a))} 秒<br>生效时影响区内所有角色，落空也会消耗机关。`
      : `T1 · 一次性 · 立即生效<br>在 ${seconds(sim.level.bell.before)} 秒前响铃，目标会改道取餐。`
  function describe(p: Plan) {
    const kept = sim.queue.find((o) => o.id === p.keep)
    if (p.when && kept?.due === undefined) {
      const a = sim.route(p.when)
      const wait = sim.inside(p.when) ? '等待下次进入' : sim.last >= a.leave ? '已离场' : '等待进入 Z 区'
      return p.when + ' ' + wait + ' · 延时 ' + seconds(p.delay) + ' 秒'
    }
    const due = kept?.due ?? sim.next + p.delay
    return (
      (p.when ? p.when + ' 已进区 · ' : '') +
      seconds(due - sim.next) +
      ' 秒后启动 · ' +
      seconds(due + prepare(p.action)) +
      ' 秒生效'
    )
  }
  function hide() {
    panel.hidden = true
    panel.replaceChildren()
    page = ''
  }
  dialog.onclose = () => {
    if (!dialog.open) dialog.replaceChildren()
  }
  function show(id: string, content: string) {
    page = id
    panel.hidden = false
    panel.innerHTML = content
    on('close', hide)
    paint()
  }
  function modal(name: string, content: string) {
    pause()
    dialog.innerHTML = title(name).replace('id="close"', 'id="dismiss"') + content
    on('dismiss', () => dialog.close())
    if (!dialog.open) dialog.showModal()
    paint()
  }
  function pause() {
    if (clock.paused) return
    clock.pause()
    draft = sim.draft()
    changed = false
    if (page === 'queue') queue()
  }
  function resume(commit: boolean) {
    if (commit) {
      try {
        sim.submit(draft)
      } catch (e) {
        notice = (e as Error).message
        queue()
        return
      }
    }
    changed = false
    notice = ''
    hide()
    clock.resume(performance.now())
  }
  function toggle() {
    if (!clock.paused) {
      pause()
      return
    }
    if (changed) {
      modal(
        '有未提交的计划',
        button('confirm', '提交并继续', true) +
          button('discard', '放弃改动并继续') +
          button('back', '返回编辑'),
      )
      on('confirm', () => {
        dialog.close()
        resume(true)
      })
      on('discard', () => {
        dialog.close()
        resume(false)
      })
      on('back', () => dialog.close())
    } else resume(false)
  }
  function select(id: string) {
    if (clock.shot || dialog.open) return
    if (!id) {
      hide()
      return
    }
    if (sim.rank) {
      result()
      return
    }
    if (id === 'T1' || id === 'N1') {
      const a = sim.route(id)
      show(
        id,
        title(a.target ? '目标 · T1' : '路人 · N1') +
          `<p>${a.target ? '包工头 · 唯一目标' : '行人 · 波及会影响评级'}</p><div id="intent"></div>
         <p>预计在 ${seconds(a.enter)} 至 ${seconds(a.leave)} 秒经过 Z 区。</p><small>只能观察角色，请点击场景中的黄色标记操作机关。</small>`,
      )
      return
    }
    if (id !== 'DEVICE' && id !== 'BELL') return
    const reason = sim.unavailable(id)
    if (reason) {
      show(id, title(names[id]) + '<p>' + actionInfo(id) + '</p><div class="note">' + reason + '</div>')
      return
    }
    if (clock.paused) {
      editor(id)
      return
    }
    sim.submit([...sim.draft(), { action: id, delay: 0 }])
    notice = names[id] + ' · 已下令'
    hide()
  }
  function editor(action: Action, index = -1) {
    const p = draft[index] ?? { action, delay: 0 }
    const locked = sim.queue.find((o) => o.id === p.keep)
    const delay = locked?.due === undefined ? p.delay : Math.round((locked.due - sim.next) / 6) * 6
    show(
      'edit',
      title(names[action]) +
        `<p>${actionInfo(action)}</p>
      <form><label>触发条件<select id="when"><option value="">定时启动</option>
      <option value="T1">目标 T1 进入 Z 区</option><option value="N1">路人 N1 进入 Z 区</option></select></label>
      <label>延时（秒）<input id="delay" type="number" min="0" required step="0.1" value="${seconds(delay)}"></label>
      <div class="note" id="prediction"></div>
      <button class="wide primary" type="submit">${index < 0 ? '加入计划' : '保存修改'}</button></form>
      ${button('view', '返回行动计划')}`,
    )
    const when = $('when') as HTMLSelectElement,
      input = $('delay') as HTMLInputElement
    when.value = locked?.due === undefined ? (p.when ?? '') : ''
    function read(): Plan {
      return { action, delay: Math.round(input.valueAsNumber * 60), when: when.value || undefined }
    }
    const predict = () => {
      $('prediction').textContent = input.validity.valid ? describe(read()) : '请按 0.1 秒递增'
    }
    when.onchange = input.oninput = predict
    predict()
    panel.querySelector('form')!.onsubmit = (e) => {
      e.preventDefault()
      draft.splice(index < 0 ? draft.length : index, index < 0 ? 0 : 1, read())
      changed = true
      notice = ''
      queue()
    }
    on('view', queue)
  }
  function report() {
    return (
      '<details><summary>事件记录 · ' +
      sim.events.length +
      '</summary>' +
      sim.events
        .map(
          (e) =>
            `<small>第 ${e.tick} 步 · ${names[e.source as Action] ?? e.source}　${e.message} ${e.kind === 'effect' ? e.affected.join('、') : ''}</small>`,
        )
        .join('') +
      '</details>'
    )
  }
  function queue() {
    const list = clock.paused ? draft : sim.draft()
    show(
      'queue',
      title('行动计划') +
        `<p>${changed ? '草稿未提交' : clock.paused ? '点击黄色标记添加预约' : '执行中 · 暂停后可编辑'}</p>` +
        list
          .map(
            (
              p,
              i,
            ) => `<div class="row item"><div>${i + 1}. ${names[p.action]}<small id="due${i}">${describe(p)}</small></div>
        ${
          clock.paused
            ? `<button class="small" aria-label="修改" id="edit${i}"><i data-lucide="pencil"></i></button>
        <button class="small" aria-label="删除" id="del${i}"><i data-lucide="trash-2"></i></button>`
            : ''
        }</div>`,
          )
          .join('') +
        (clock.paused ? button('addD', '预约地板机关') + button('addB', '预约取餐铃') : '') +
        (notice ? '<p class="note">' + notice + '</p>' : '') +
        (changed
          ? button('commit', '提交并继续', true) + button('undo', '放弃本次改动')
          : button('switch', clock.paused ? '继续运行' : '暂停编排', true)) +
        report(),
    )
    if (clock.paused) {
      for (const a of ['DEVICE', 'BELL'] as const) {
        const key = a === 'DEVICE' ? 'addD' : 'addB'
        if (sim.unavailable(a)) {
          $(key).textContent = names[a] + ' · ' + sim.unavailable(a)
          ;($(key) as HTMLButtonElement).disabled = true
        } else on(key, () => editor(a))
      }
      list.forEach((p, i) => {
        on('edit' + i, () => editor(p.action, i))
        on('del' + i, () => {
          draft.splice(i, 1)
          changed = true
          queue()
        })
      })
    }
    if (changed) {
      on('commit', () => resume(true))
      on('undo', () => {
        draft = sim.draft()
        changed = false
        notice = ''
        queue()
      })
    } else on('switch', toggle)
  }
  function retry(keep: boolean) {
    previous =
      sim.effect !== undefined
        ? '上局 ' +
          seconds(sim.effect) +
          ' 秒生效 · ' +
          (sim.rank ? sim.rank + ' 级，波及 ' + sim.casualties + ' 人' : '未通关')
        : ''
    draft = keep ? structuredClone(sim.opening) : []
    changed = draft.length > 0
    sim = new Simulation(schedule(variant))
    const { speed, cinematic } = clock
    clock = Object.assign(new Clock(), { speed, cinematic })
    lastEvents = 0
    wasShot = shownResult = false
    notice = ''
    scene.release()
    scene.reset()
    dialog.close()
    hide()
    if (changed) queue()
  }
  function retryButtons() {
    if (sim.opening.length) on('reuse', () => retry(true))
    on('blank', () => retry(false))
  }
  const retryOptions = () =>
    button('blank', '空白重试', true) + (sim.opening.length ? button('reuse', '沿用草稿') : '')
  function result() {
    shownResult = true
    const rank = sim.rank
    const detail =
      rank === 'S'
        ? '取餐铃改变路线，目标进区触发地板机关。'
        : rank
          ? '目标已完成。' + (sim.casualties ? '路人同时处在 Z 区。' : '没有触发取餐改道连锁。')
          : sim.effect === undefined
            ? '目标即将离区，机关已来不及生效。'
            : sim.casualties
              ? '只波及了路人，目标不在 Z 区。'
              : '机关落空，生效时 Z 区内无人。'
    show(
      'result',
      title(rank ? '通关 · ' + (rank === 'S' ? '手术刀死神' : '精密意外') : '已无已知机会') +
        (rank ? '<div class="grade">' + rank + '</div>' : '') +
        '<p>' +
        detail +
        '</p>' +
        `<b>目标 ${sim.dead.has('T1') ? 1 : 0} / 1　波及 ${sim.casualties} 人</b>` +
        (sim.effect !== undefined
          ? `<small>第 ${sim.effect} 步 · ${seconds(sim.effect)} 秒生效</small>`
          : '') +
        report() +
        retryOptions(),
    )
    retryButtons()
  }
  on('restart', () => {
    modal(
      '重新开始',
      button('newRun', '空白重试', true) + (sim.opening.length ? button('copyRun', '沿用草稿') : ''),
    )
    on('newRun', () => retry(false))
    if (sim.opening.length) on('copyRun', () => retry(true))
  })
  on('settings', () => {
    modal(
      '设置',
      `<label><input type="checkbox" id="cinema">目标完成时播放特写</label>
      <label>画质<select id="quality"><option>标准画质</option><option>低画质</option></select></label>
      <label><input type="checkbox" id="shadows">动态阴影</label>
      <label><input type="checkbox" id="particles">碎片与地面留痕</label>
      <label><input type="checkbox" id="shake">镜头震动</label>
      <label><input type="checkbox" id="simple">简化演出</label>
      <label>路人日程<select id="schedule"><option>基准 · 3.2 秒离区</option><option>变体 · 3.6 秒离区</option></select></label>
      <small>切换日程将从第 0 步重新开始。</small>` +
        button('save', '保存', true) +
        button('manorLink', '进入庄园夜宴（新关卡）') +
        button('blockLink', '进入 M2 完整街区') +
        button('labLink', '进入 13 人压力测试'),
    )
    const cine = $('cinema') as HTMLInputElement,
      level = $('schedule') as HTMLSelectElement
    const quality = $('quality') as HTMLSelectElement
    const fields = ['shadows', 'particles', 'shake', 'simple'] as const
    function fill(values: typeof scene.quality) {
      for (const key of fields) ($(key) as HTMLInputElement).checked = values[key]
    }
    quality.selectedIndex = Number(scene.quality.simple)
    fill(scene.quality)
    quality.onchange = () => fill(preset(!!quality.selectedIndex))
    on('manorLink', () => {
      location.search = '?level=manor'
    })
    on('blockLink', () => {
      location.search = '?level=block'
    })
    on('labLink', () => {
      location.search = '?lab=1'
    })
    cine.checked = clock.cinematic
    level.selectedIndex = Number(variant)
    on('save', () => {
      for (const key of fields) scene.quality[key] = ($(key) as HTMLInputElement).checked
      clock.cinematic = cine.checked
      if (!cine.checked) clock.skip()
      if (variant !== !!level.selectedIndex) {
        variant = !variant
        retry(false)
        previous = ''
      }
      dialog.close()
    })
  })
  on('help', () =>
    modal(
      '操作说明',
      `<p>让地板机关在目标 T1 经过 Z 区时生效。尽量避开路人 N1，利用取餐铃改道和进区连锁可获得 S 级。</p>
    <p>暂停时点黄色标记预约，运行中点击立即启动。点击角色查看预计经过时间。虚线表示当前方向，路线可能改变。</p>
    <p>左键拖动旋转，滚轮缩放，中键或 WASD 平移。空格暂停或继续，按住 Tab 查看意向，Esc 跳过特写。</p><small>DEADMAN　M1B · 体素咖啡馆 0.2.0</small>`,
    ),
  )
  on('vision', () => {
    vision = !vision
  })
  on('home', scene.reset)
  on('plans', () => {
    if (sim.rank) result()
    else if (page === 'queue') hide()
    else queue()
  })
  on('play', () => {
    if (sim.rank && !clock.shot) result()
    else toggle()
  })
  on('skip', () => clock.skip())
  const speeds = document.querySelectorAll<HTMLButtonElement>('#speeds button')
  speeds.forEach(
    (b, i) =>
      (b.onclick = () => {
        clock.speed = [0.5, 1, 2][i]
      }),
  )
  for (const id of ['DEVICE', 'BELL', 'T1', 'N1']) on(id, () => select(id))
  document.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button')
    if (e.detail && button) button.blur()
  })
  document.addEventListener('keydown', (e) => {
    if (isLab || dialog.open || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'Escape') {
      if (clock.shot) clock.skip()
      else hide()
      return
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    if (e.code === 'Tab') tab = true
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) $('play').click()
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) scene.keys.add(e.code)
  })
  document.addEventListener('keyup', (e) => {
    scene.keys.delete(e.code)
    if (e.code === 'Tab') tab = false
  })
  window.addEventListener('blur', () => {
    scene.keys.clear()
    tab = false
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  paint()
  function set(id: string, value: string) {
    const node = $(id)
    if (node && node.textContent !== value) node.textContent = value
  }
  function update(now: number) {
    clock.advance(now, sim)
    const shot = !!clock.shot
    document.body.classList.toggle('cinematic', shot)
    if (shot && !wasShot) hide()
    wasShot = shot
    if (!shot && !shownResult && (sim.rank || sim.lost)) result()
    $('overlay').hidden = shot
    $('shot').hidden = !shot
    $('vision').classList.toggle('on', vision || tab)
    speeds.forEach((b, i) => b.classList.toggle('active', clock.speed === [0.5, 1, 2][i]))
    const finished = sim.rank && !shot,
      playing = !clock.paused && !finished
    if ($('play').dataset.playing !== String(playing)) {
      $('play').dataset.playing = String(playing)
      $('play').innerHTML = '<i data-lucide="' + (playing ? 'pause' : 'play') + '"></i>'
      paint()
    }
    const n = Math.max(0, sim.last)
    set(
      'counter',
      String(Math.floor(n / 3600)).padStart(2, '0') +
        ':' +
        (Math.floor((n % 3600) / 6) / 10).toFixed(1).padStart(4, '0'),
    )
    set('status', finished ? '已通关' : clock.paused ? '已暂停' : shot ? '特写中' : '运行中')
    set('count', String(clock.paused ? draft.length : sim.queue.length))
    if (lastEvents !== sim.events.length) {
      lastEvents = sim.events.length
      const last = sim.events.at(-1)!
      notice = last.kind === 'reject' ? last.message : sim.bell ? '取餐铃已响 · T1 改道取餐' : ''
      if (page === 'queue') queue()
    }
    if (page === 'queue' && !clock.paused) sim.draft().forEach((p, i) => set('due' + i, describe(p)))
    if (page === 'T1' || page === 'N1') {
      const a = sim.route(page)
      set(
        'intent',
        sim.dead.has(page)
          ? '已死亡'
          : n >= a.leave
            ? '下一站 · 街道出口'
            : sim.inside(page)
              ? '正在 Z 区'
              : sim.bell && a.target
                ? '取餐铃响 · 改道取餐后进入 Z 区'
                : '下一站 · Z 区',
      )
    }
    $('DEVICE').classList.toggle('used', sim.started !== undefined)
    $('BELL').classList.toggle('used', !!sim.unavailable('BELL'))
    for (const action of ['DEVICE', 'BELL'] as const) {
      const reason = sim.unavailable(action)
      const tip = actionInfo(action).replace('<br>', ' · ') + ' ' + (reason || '就绪')
      if ($(action).title !== tip) $(action).title = tip
    }
    const preparing = sim.started !== undefined && sim.effect === undefined
    set(
      'hint',
      shot
        ? ''
        : finished
          ? '已通关 · ' + sim.rank + ' 级'
          : sim.lost
            ? '已无已知机会 · 点击右上角重试'
            : preparing
              ? '地板机关准备中 · ' + seconds(sim.started! + prepare('DEVICE') - sim.next) + ' 秒后生效'
              : changed
                ? '计划未提交 · 按空格确认'
                : notice ||
                  (clock.paused
                    ? previous || '点击黄色标记预约行动，按空格开始'
                    : '点击黄色标记立即启动 · 空格暂停'),
    )
    scene.render(sim, clock, vision || tab, now)
    requestAnimationFrame(update)
  }

  if (isLab) laboratory(scene)
  else requestAnimationFrame(update)
  if (new URLSearchParams(location.search).has('qa')) {
    Object.assign(window, {
      inspectRun: () => ({
        ...scene.stats(),
        pose: scene.poseSnapshot(),
        tick: sim.last,
        rank: sim.rank,
        events: sim.events,
      }),
    })
  }
}

const params = new URLSearchParams(location.search)
const isLab = params.get('lab') === '1'
const level = params.get('level')
const isBlock =
  level === 'block' ||
  (level !== 'manor' && (params.get('editor') === '1' || params.get('mode') === 'chaos'))

R.init()
  .then(() => {
    if (isLab || level === 'cafe') startCafeMode(isLab)
    else if (isBlock) startBlockMode()
    else startManorMode()
  })
  .catch((e) => {
    console.error(e)
    const hint = document.getElementById('hint')
    if (hint) hint.textContent = '物理模块未能加载，请刷新重试'
  })
