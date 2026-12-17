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
  Zap,
  Droplets,
  Wrench,
  TrafficCone,
  PaintBucket,
  ShieldOff,
  Scissors,
  Construction,
  ArrowUp,
  ArrowDown,
  Lock,
  AlertTriangle,
  Wine,
  Flame,
  Car,
  SprayCan,
  ShoppingCart,
  LampCeiling,
  Pin,
  Gem,
  Martini,
  Waves,
  Fuel,
  CirclePower,
  Flower2,
  Sparkles,
  FlaskConical,
  Bath,
  SlidersVertical,
} from 'lucide'
import {
  BlockClock,
  BlockSimulation,
  createBlockLevel,
  fmtSec,
  rankTitle,
  type BlockLevel,
  type BlockPlan,
  type CloseUpMode,
  type DeviceId,
  type TriggerSpec,
} from './blockSim.ts'
import { dailySeed, type RunMode } from './primitives.ts'
import { attachLevelEditor } from './editor.ts'
import { createBlockWorld } from './blockWorld.ts'
import { openings as blockOpenings } from './blockPlans.ts'
import { openings as manorOpenings } from './manorPlans.ts'
import { ManorSimulation, createManorLevel } from './manorSim.ts'
import { createManorWorld } from './manorWorld.ts'
import type { ViewLayerMode } from './simInterface.ts'
import { preset } from './effects.ts'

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
  Zap,
  Droplets,
  Wrench,
  TrafficCone,
  PaintBucket,
  ShieldOff,
  Scissors,
  Construction,
  ArrowUp,
  ArrowDown,
  Lock,
  AlertTriangle,
  Wine,
  Flame,
  Car,
  SprayCan,
  ShoppingCart,
  LampCeiling,
  Pin,
  Gem,
  Martini,
  Waves,
  Fuel,
  CirclePower,
  Flower2,
  Sparkles,
  FlaskConical,
  Bath,
  SlidersVertical,
}

const deviceIcon: Record<string, string> = {
  CLAMP: 'wrench',
  CRANE: 'layers',
  HYDRANT: 'droplets',
  POWERBOX: 'zap',
  SAW_GUARD: 'shield-off',
  PAINT: 'paint-bucket',
  TRAFFIC: 'traffic-cone',
  BARRICADE: 'construction',
  CHANDELIER_PIN: 'pin',
  CHANDELIER_DROP: 'lamp-ceiling',
  GLASS_SCONCE: 'gem',
  CART_2F_CLEAN: 'spray-can',
  CART_W: 'martini',
  CART_E: 'shopping-cart',
  MAIN_BREAKER: 'zap',
  WINE_SPILL: 'droplets',
  FOUNTAIN_VALVE: 'waves',
  GARDEN_POWER: 'circle-power',
  GAS_VALVE: 'fuel',
  GRILL_IGNITE: 'flame',
  GARDEN_ALARM: 'bell-ring',
  GATE_OIL: 'droplets',
  GATE_OVERRIDE: 'car',
  TERRACE_RAIL: 'construction',
  FIREWORKS_CONSOLE: 'sparkles',
  EMETIC_VALVE: 'flask-conical',
  RESTROOM_TRAP: 'bath',
  STAGE_CONSOLE: 'sliders-vertical',
}
const manorEvents: Record<string, string> = {
  activated: '机关生效',
  death: '角色死亡',
  panic_spread: '恐慌传播',
  witness: '目击事故',
  cart_tip: '推车倾倒',
  crash_block: '车祸封路',
  sprinkler: '喷淋灭火',
  rolling_head: '头颅滚动',
  dry: '清理积水',
  job: '职业响应',
  job_done: '完成工作',
  sick: '腹痛发作',
  soiled: '衣物弄脏',
  condition_done: '恢复日常',
  phase_start: '全局阶段开始',
  phase_end: '全局阶段结束',
  champagne_serve: '递送香槟',
  stage_glitch: '舞台故障',
  wet: '形成积水',
  fire: '起火',
  cigar: '雪茄引燃',
  effect: '事故发生',
}
const iconForDevice = (id: string, kind?: string) =>
  deviceIcon[id] ??
  (kind === 'rolling'
    ? 'traffic-cone'
    : kind === 'surface'
      ? 'droplets'
      : kind === 'domino'
        ? 'layers'
        : kind === 'noise'
          ? 'bell-ring'
          : 'wrench')

const CLEAR_KEY = 'deadman.cleared.block-construction-cafe'
function isChaosUnlocked(): boolean {
  try {
    return localStorage.getItem(CLEAR_KEY) === '1'
  } catch {
    return false
  }
}
function markLevelCleared() {
  try {
    localStorage.setItem(CLEAR_KEY, '1')
  } catch {
    // Storage unavailable (ADR-008): continue session safely
  }
}

const priorityLabel: Record<string, string> = {
  P0: '已死亡',
  P1: '恐慌逃离',
  P2: '职业响应',
  P2B: '处理个人状况',
  P3: '调查异常',
  P4: '日常巡逻',
}

const modelLabel: Record<string, string> = {
  mayor: '市长',
  tycoon: '企业家',
  cleaner: '清洁工',
  waiter: '侍者',
  foreman: '包工头',
  office: '上班族',
  delivery: '外卖员',
  police: '警察',
  woman: '女人',
  passer: '路人',
}

const paint = () => createIcons({ icons })
const $ = (id: string) => document.getElementById(id)!

export function startBlockMode() {
  startGameMode('block')
}
export function startManorMode() {
  startGameMode('manor')
}
export function startGameMode(mode: 'manor' | 'block') {
  const isManor = mode === 'manor'
  const openings = isManor ? manorOpenings : blockOpenings
  const name = isManor ? '庄园夜宴' : '街角工地与咖啡馆'
  document.body.classList.add('m2')
  document.body.classList.toggle('manor', isManor)
  document.title = 'DEADMAN · ' + name
  const h1 = document.querySelector('header h1')
  if (h1) h1.textContent = name
  const objSpan = document.querySelector('#objective span')
  if (objSpan)
    objSpan.textContent = isManor
      ? '消灭腐败市长与黑心企业家（2 名目标），利用功能 NPC 与恐慌连锁制造意外'
      : '消灭全部 3 名目标，编排连锁意外并控制附带伤亡'

  const search = new URLSearchParams(location.search)
  const editorMode = search.get('editor') === '1'
  let activeLevel: BlockLevel = isManor ? createManorLevel() : createBlockLevel()
  let runMode: RunMode = isManor
    ? 'standard'
    : search.get('mode') === 'chaos'
      ? 'chaos'
      : search.get('mode') === 'daily'
        ? 'daily'
        : 'standard'
  let runSeed = isManor
    ? activeLevel.seed
    : runMode === 'daily'
      ? dailySeed()
      : search.has('seed') && Number.isSafeInteger(Number(search.get('seed')))
        ? Math.max(1, Number(search.get('seed')))
        : runMode === 'chaos'
          ? 42
          : activeLevel.seed
  let playtesting = !editorMode

  const newSimulation = () =>
    isManor
      ? new ManorSimulation(activeLevel)
      : new BlockSimulation(activeLevel, { seed: runSeed, mode: runMode })
  let sim = newSimulation()
  let clock = new BlockClock()
  let draft: BlockPlan[] = []
  let changed = false
  let vision = true
  let tab = false
  let page = ''
  let notice = ''
  let previous = ''
  let lastEvents = 0
  let wasShot = false
  let shownResult = false
  let dragIdx = -1

  const dialog = document.querySelector('dialog')!
  const panel = $('panel')
  const overlay = $('overlay')
  const svg = $('routes') as unknown as SVGSVGElement

  // Prepare SVG overlay layers & amber arrow marker
  svg.innerHTML = `
    <defs>
      <marker id="red" markerWidth="5" markerHeight="5" refX="4" refY="2" orient="auto">
        <path fill="#fa4946" d="M0 0L4 2L0 4L1 2Z" />
      </marker>
      <marker id="blue" markerWidth="5" markerHeight="5" refX="4" refY="2" orient="auto">
        <path fill="#38bcd0" d="M0 0L4 2L0 4L1 2Z" />
      </marker>
      <marker id="amber" markerWidth="5" markerHeight="5" refX="4" refY="2" orient="auto">
        <path fill="#ff9f1c" d="M0 0L4 2L0 4L1 2Z" />
      </marker>
    </defs>
    <g id="m2-paths" fill="none" stroke-dasharray="7 5"></g>
    <g id="m2-links"></g>
  `

  // Remove M1A static tags and populate M2 dynamic tags
  overlay.querySelectorAll('.tag').forEach((n) => n.remove())
  const tagRoot = document.createElement('div')
  tagRoot.id = 'm2-tags'
  overlay.append(tagRoot)

  const tooltip = document.createElement('div')
  tooltip.id = 'device-tip'
  tooltip.setAttribute('role', 'tooltip')
  tooltip.hidden = true
  tooltip.innerHTML = '<strong></strong><span></span><div></div><div class="tip-clue"></div>'
  const clueBubble = document.createElement('div')
  clueBubble.id = 'clue-bubble'
  clueBubble.setAttribute('role', 'tooltip')
  clueBubble.hidden = true
  clueBubble.innerHTML = '<strong></strong><div></div>'
  overlay.append(tooltip, clueBubble)
  document
    .querySelector('canvas')!
    .setAttribute('aria-label', (isManor ? '庄园' : '街区') + '三维场景，可在行动计划中选择机关')
  for (const a of sim.actorList) {
    const btn = document.createElement('button')
    btn.className = 'tag person ' + (a.def.target ? 'target-tag' : a.def.job ? 'job-tag' : 'npc-tag')
    btn.id = 'tag-' + a.def.id
    btn.dataset.tag = a.def.id
    btn.setAttribute('aria-label', a.def.id + ' ' + a.def.name)
    btn.innerHTML = `<i data-lucide="${a.def.target ? 'crosshair' : 'user-round'}"></i><b>${a.def.id}</b> ${a.def.name}`
    btn.onclick = () => select(a.def.id)
    if (isManor) {
      btn.onpointerenter = () => manor?.setHoveredTag(a.def.id)
      btn.onpointerleave = () => manor?.setHoveredTag('')
    }
    tagRoot.append(btn)
  }

  // Create Target Follow Bar (top center)
  const targetBar = document.createElement('div')
  targetBar.id = 'target-bar'
  const phaseBanner = document.createElement('div')
  phaseBanner.id = 'phase-banner'
  phaseBanner.hidden = true
  phaseBanner.innerHTML = '<strong id="phase-name"></strong><span id="phase-time"></span>'
  document.body.append(targetBar, phaseBanner)

  // Create Bottom Timeline Dock (visible while paused or editing queue, AT-17!)
  const timeline = document.createElement('section')
  timeline.id = 'timeline'
  timeline.hidden = false
  document.body.append(timeline)

  const chain = document.createElement('div')
  chain.id = 'chain'
  chain.hidden = true
  document.body.append(chain)

  const world =
    sim instanceof ManorSimulation ? createManorWorld(sim, select) : createBlockWorld(sim, select)
  const manor = 'setViewMode' in world ? world : null
  const modes: ViewLayerMode[] = ['auto', '1f', '2f', 'exterior']
  const qa = search.get('qa') === '1' ? '&qa=1' : ''
  const levelSwitcher = `<div class="level-switch">切换关卡
     <a href="?level=manor${qa}" ${isManor && !editorMode ? 'aria-current="page"' : ''}>庄园夜宴</a>
     <a href="?level=block${qa}" ${!isManor && !editorMode ? 'aria-current="page"' : ''}>街角工地与咖啡馆</a>
     <a href="?level=${isManor ? 'manor' : 'block'}&editor=1${qa}" ${editorMode ? 'aria-current="page"' : ''}>关卡编辑器</a></div>`
  document.querySelector('nav')!.insertAdjacentHTML('afterbegin', levelSwitcher)
  if (manor) {
    $('tools').insertAdjacentHTML(
      'afterbegin',
      `<div id="view-switcher" role="group" aria-label="楼层视图">
      <button data-view="auto">自动 (0) <span id="view-badge"></span></button>
      <button data-view="exterior">外景 (3)</button>
      <button data-view="2f">2F (2)</button>
      <button data-view="1f">1F (1)</button>
    </div>`,
    )
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => {
      b.onclick = () => manor.setViewMode(b.dataset.view as ViewLayerMode)
    })
    if (editorMode) {
      manor.setZoom(0.86)
      manor.setViewMode('2f')
    }
  }
  let lastMode: ViewLayerMode | undefined

  const titleBar = (name: string) =>
    `<div class="row"><h2>${name}</h2><button class="small" id="close" aria-label="关闭"><i data-lucide="x"></i></button></div>`
  const btnHtml = (id: string, text: string, primary = false) =>
    `<button class="wide ${primary ? 'primary' : ''}" id="${id}">${text}</button>`
  const on = (id: string, fn: () => void) => {
    const el = document.getElementById(id)
    if (el) el.onclick = fn
  }

  function hide() {
    panel.hidden = true
    panel.replaceChildren()
    page = ''
  }

  dialog.onclose = () => {
    if (!dialog.open) dialog.replaceChildren()
  }

  function show(id: string, html: string) {
    page = id
    panel.hidden = false
    panel.innerHTML = html
    if (id === 'edit') panel.scrollTop = 0
    on('close', hide)
    paint()
  }

  function modal(name: string, html: string) {
    pause()
    dialog.innerHTML = titleBar(name).replace('id="close"', 'id="dismiss"') + html
    on('dismiss', () => dialog.close())
    if (!dialog.open) dialog.showModal()
    paint()
  }

  function describePlan(p: BlockPlan): string {
    const dev = sim.devices.get(p.device)!.def
    const kept = sim.queue.find((o) => o.id === p.keep)
    if (p.trigger.kind === 'enter' && kept?.due === undefined) {
      const inside = sim.insideZone(p.trigger.actor, p.trigger.zone)
      const zName = sim.zones.get(p.trigger.zone)?.name ?? p.trigger.zone
      return `${p.trigger.actor} ${inside ? '等待下次进入' : '进入'} ${zName} +${fmtSec(p.delay)}s`
    }
    if (p.trigger.kind === 'event' && kept?.due === undefined) {
      const evMap: Record<string, string> = isManor
        ? manorEvents
        : {
            activated: '生效',
            death: '死亡',
            fallback: '回退',
          }
      return `${p.trigger.source} ${evMap[p.trigger.event] ?? p.trigger.event} +${fmtSec(p.delay)}s`
    }
    const due = kept?.due ?? sim.next + p.delay
    return `T+${fmtSec(Math.max(0, due - sim.next))}s 启动 · ${fmtSec(due + dev.prepare)}s 生效`
  }

  function renderTargetBar() {
    const follow = world.getFollow()
    const targets = sim.actorList.filter((a) => a.def.target)
    targetBar.innerHTML =
      targets
        .map((a) => {
          const dead = sim.dead.has(a.def.id)
          const panic = !dead && a.priority === 'P1'
          const condition = !dead && a.priority === 'P2B' && a.condition
          const active = follow === a.def.id
          let badge = dead ? '已完成' : panic ? '恐慌' : active ? '跟随中' : '存活'
          if (condition) badge = condition.kind === 'sick' ? '腹痛' : '清理'
          return `<button class="t-chip ${dead ? 'dead' : ''} ${panic ? 'panic' : ''} ${condition ? 'condition' : ''} ${active ? 'following' : ''}" data-follow="${a.def.id}" title="点击锁定或取消跟随 ${a.def.name}">
            <i data-lucide="crosshair"></i>
            <b>${a.def.id}</b>
            <span>${a.def.name}</span>
            <em>${badge}</em>
          </button>`
        })
        .join('') +
      `<div class="cas-pill">目标 <b>${sim.targetsDead}/${sim.targetsTotal}</b> · 波及 <b>${sim.casualties}</b> 人${
        sim.mode !== 'standard'
          ? ` · <span class="seed-tag">${sim.mode === 'daily' ? '每日' : '混沌'} #${sim.seed}</span>`
          : ''
      }</div>`
    targetBar.querySelectorAll<HTMLButtonElement>('[data-follow]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.follow!
        if (sim.dead.has(id)) {
          select(id)
          return
        }
        world.setFollow(world.getFollow() === id ? null : id)
        renderTargetBar()
      }
    })
    paint()
  }

  function renderTimeline() {
    if (clock.shot > 0 || sim.rank) {
      timeline.hidden = true
      return
    }
    const list = clock.paused ? draft : sim.draft()
    const lockedItems = sim.orderLog
      .filter((o) => o.status === 'started' || o.status === 'completed')
      .slice(-4)
    const invalidItems = sim.orderLog.filter((o) => o.status === 'rejected').slice(-3)

    if (!clock.paused && list.length === 0 && invalidItems.length === 0) {
      timeline.hidden = true
      return
    }
    timeline.hidden = false

    const chips = list
      .map((p, i) => {
        const dev = sim.devices.get(p.device)!.def
        const isTimed = p.trigger.kind === 'timed'
        const trigText =
          p.trigger.kind === 'timed'
            ? `T+${fmtSec(p.delay)}s`
            : p.trigger.kind === 'enter'
              ? `${p.trigger.actor}→${p.trigger.zone.replace('Z_', '')} +${fmtSec(p.delay)}s`
              : `${p.trigger.source}:${p.trigger.event} +${fmtSec(p.delay)}s`
        return `<div class="tl-chip" draggable="${clock.paused}" data-idx="${i}" title="拖动调整顺序 · 右键删除 · 点击编辑">
          <div class="tl-head">
            <span class="tl-seq">#${i + 1}</span>
            <strong>${dev.name}</strong>
            ${
              clock.paused
                ? `<span class="tl-acts">
                    <button type="button" class="mini" data-move="${i}:-1" aria-label="前移" ${i === 0 ? 'disabled' : ''}>◀</button>
                    <button type="button" class="mini" data-move="${i}:1" aria-label="后移" ${i === list.length - 1 ? 'disabled' : ''}>▶</button>
                    <button type="button" class="mini" data-nudge="${i}:-6" aria-label="减0.1秒">−0.1</button>
                    <button type="button" class="mini" data-nudge="${i}:6" aria-label="加0.1秒">+0.1</button>
                    <button type="button" class="mini del" data-del="${i}" aria-label="删除">×</button>
                  </span>`
                : ''
            }
          </div>
          <small class="${isTimed ? 'timed' : 'cond'}">${trigText}</small>
        </div>`
      })
      .join('')

    const startedHtml = lockedItems
      .map((o) => {
        const dev = sim.devices.get(o.device)!.def
        return `<div class="tl-chip locked" title="已启动的动作不可撤销">
          <div class="tl-head"><i data-lucide="lock"></i><strong>${dev.name}</strong></div>
          <small>${o.status === 'completed' ? `第 ${o.effectTick} 步生效` : '已启动 · 不可撤销'}</small>
        </div>`
      })
      .join('')

    const invalidHtml = invalidItems
      .map((o) => {
        const dev = sim.devices.get(o.device)!.def
        return `<div class="tl-chip invalid" title="${o.reason ?? '已失效'}">
          <div class="tl-head">
            <i data-lucide="alert-triangle"></i><strong>${dev.name}</strong>
            <button type="button" class="mini del" data-dismiss="${o.id}" aria-label="移除失效项">×</button>
          </div>
          <small>${o.reason ?? '已失效'}</small>
        </div>`
      })
      .join('')

    timeline.innerHTML = `
      <div class="tl-bar-head">
        <span><b>预约时间轴</b> ${changed ? '· 草稿未提交' : clock.paused ? '· 拖动重排 / 右键单删' : '· 执行中'}</span>
        <div class="tl-bar-btns">
          ${clock.paused && sim.last < 0 && !draft.length ? '<button type="button" id="tl-demo">演示方案</button>' : ''}
          ${clock.paused && draft.length ? '<button type="button" id="tl-clear">清空草稿</button>' : ''}
          ${clock.paused && changed ? '<button type="button" class="primary" id="tl-commit">提交并继续</button>' : ''}
        </div>
      </div>
      <div class="tl-track">
        ${startedHtml}
        ${chips || (clock.paused ? '<span class="tl-empty">点击场景光圈添加预约（支持定时 / 进区 / 事件连锁）</span>' : '')}
        ${invalidHtml}
      </div>
    `

    on('tl-demo', () => {
      show(
        'demo',
        titleBar('载入开局草稿') +
          '<p>选择路线后可调整预约。点击「提交并继续」开始。</p>' +
          openings.map((o, i) => btnHtml('demo-' + i, o.title, i === 1)).join('') +
          (isManor
            ? '<small>按 2 查看观礼台，按 1 单独查看宴会厅。特写结束后会恢复当前视角。</small>'
            : '<small>想快速看完四种特写，可依次体验 A 和 C。B 和 C 都需要包工头亲眼看到中介触电后的现场。</small>'),
      )
      openings.forEach((o, i) =>
        on('demo-' + i, () => {
          draft = structuredClone(o.plans)
          changed = true
          hide()
          renderTimeline()
        }),
      )
    })
    on('tl-clear', () => {
      draft = []
      changed = true
      notice = '已清空草稿'
      renderTimeline()
      if (page === 'queue') queuePanel()
    })
    on('tl-commit', () => resume(true))

    timeline.querySelectorAll<HTMLElement>('.tl-chip[data-idx]').forEach((el) => {
      const idx = Number(el.dataset.idx)
      el.ondragstart = () => {
        dragIdx = idx
        el.classList.add('dragging')
      }
      el.ondragend = () => {
        dragIdx = -1
        el.classList.remove('dragging')
      }
      el.ondragover = (e) => {
        e.preventDefault()
      }
      el.ondrop = (e) => {
        e.preventDefault()
        if (!clock.paused || dragIdx < 0 || dragIdx === idx) return
        const [moved] = draft.splice(dragIdx, 1)
        draft.splice(idx, 0, moved)
        changed = true
        renderTimeline()
        if (page === 'queue') queuePanel()
      }
      el.oncontextmenu = (e) => {
        e.preventDefault()
        if (!clock.paused) return
        draft.splice(idx, 1)
        changed = true
        renderTimeline()
        if (page === 'queue') queuePanel()
      }
      el.onclick = (e) => {
        if ((e.target as Element).closest('button')) return
        if (clock.paused) editor(draft[idx].device, idx)
      }
    })

    timeline.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation()
        const [iStr, deltaStr] = b.dataset.move!.split(':')
        const i = Number(iStr)
        const j = i + Number(deltaStr)
        if (j < 0 || j >= draft.length) return
        const [moved] = draft.splice(i, 1)
        draft.splice(j, 0, moved)
        changed = true
        renderTimeline()
        if (page === 'queue') queuePanel()
      }
    })

    timeline.querySelectorAll<HTMLButtonElement>('[data-nudge]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation()
        const [iStr, deltaStr] = b.dataset.nudge!.split(':')
        const i = Number(iStr)
        const d = Number(deltaStr)
        const nextDelay = Math.max(0, draft[i].delay + d)
        if (nextDelay === draft[i].delay) return
        draft[i] = {
          device: draft[i].device,
          delay: nextDelay,
          trigger: structuredClone(draft[i].trigger),
        }
        changed = true
        renderTimeline()
        if (page === 'queue') queuePanel()
      }
    })

    timeline.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation()
        draft.splice(Number(b.dataset.del), 1)
        changed = true
        renderTimeline()
        if (page === 'queue') queuePanel()
      }
    })

    timeline.querySelectorAll<HTMLButtonElement>('[data-dismiss]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation()
        sim.dismissOrderLog(Number(b.dataset.dismiss))
        renderTimeline()
      }
    })

    paint()
  }

  function pause() {
    if (clock.paused) return
    clock.pause()
    draft = sim.draft()
    changed = false
    renderTimeline()
    if (page === 'queue') queuePanel()
  }

  function resume(commit: boolean) {
    if (commit) {
      try {
        sim.submit(draft)
      } catch (e) {
        notice = (e as Error).message
        queuePanel()
        return
      }
    } else {
      draft = sim.draft()
    }
    changed = false
    notice = ''
    hide()
    clock.resume(performance.now())
    renderTimeline()
  }

  function toggle() {
    if (!clock.paused) {
      pause()
      return
    }
    if (changed) {
      modal(
        '有未提交的计划',
        btnHtml('confirm', '提交并继续', true) +
          btnHtml('discard', '放弃改动并继续') +
          btnHtml('back', '返回编辑'),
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
    } else {
      resume(false)
    }
  }

  function select(id: string) {
    if (clock.shot > 0 || dialog.open) return
    if (!id) {
      hide()
      return
    }
    if (sim.rank) {
      resultPanel()
      return
    }
    if (sim.actors.has(id)) {
      const a = sim.actors.get(id)!
      const dead = sim.dead.has(id)
      const isFollowing = world.getFollow() === id
      show(
        'actor:' + id,
        titleBar(
          `${a.def.target ? '目标' : a.def.job ? '职业角色' : '路人'} · ${a.def.id} ${a.def.name}`,
        ) +
          `<p>状态：<b>${priorityLabel[a.priority]}</b> · 外观：<b>${modelLabel[a.modelType] ?? a.modelType}</b></p>
          <p id="actor-intent">当前意向：${a.intentLabel}</p>
          ${isManor ? '<div class="clue-card" hidden><b>机会线索</b>：<span id="actor-clue"></span></div>' : ''}
          ${a.rerouteReason ? `<div class="note">改道原因：${a.rerouteReason}</div>` : ''}
          ${a.heldSlot ? `<small>占用站位：${a.heldSlot}</small>` : ''}
          ${a.knownHazards.size ? `<small>已知危险区：${[...a.knownHazards].join('、')}</small>` : ''}
          <small>只能观察或跟随 NPC，请点击场景光圈安排意外。</small>` +
          (!dead
            ? btnHtml('followBtn', isFollowing ? '取消镜头跟随' : '锁定镜头跟随', !isFollowing)
            : ''),
      )
      if (isManor) updateActorClue(id)
      if (!dead) {
        on('followBtn', () => {
          world.setFollow(world.getFollow() === id ? null : id)
          renderTargetBar()
          select(id)
        })
      }
      return
    }
    if (sim.devices.has(id as DeviceId)) {
      const devId = id as DeviceId
      const d = sim.devices.get(devId)!
      const reason = sim.deviceUnavailable(devId, !clock.paused)
      if (!clock.paused) {
        if (reason) {
          show(
            devId,
            titleBar(d.def.name) + `<p>${d.def.description}</p><div class="note">${reason}</div>`,
          )
          return
        }
        try {
          sim.submit([...sim.draft(), { device: devId, delay: 0, trigger: { kind: 'timed' } }])
          notice = `${d.def.name} · 已立即下令`
          hide()
          renderTimeline()
        } catch (e) {
          notice = (e as Error).message
        }
        return
      }
      if (d.def.consumable && d.used) {
        show(
          devId,
          titleBar(d.def.name) + `<p>${d.def.description}</p><div class="note">机关已消耗</div>`,
        )
        return
      }
      editor(devId)
    }
  }

  function updateActorClue(id: string) {
    const clue = sim.getOpportunityClue('actor', id)
    setText('actor-clue', clue)
    $('actor-clue').parentElement!.hidden = !clue
  }

  function editor(deviceId: DeviceId, index = -1) {
    const dev = sim.devices.get(deviceId)!.def
    const existing = draft[index] ?? { device: deviceId, delay: 0, trigger: { kind: 'timed' as const } }
    const kind = existing.trigger.kind
    const enterActor = existing.trigger.kind === 'enter' ? existing.trigger.actor : 'T1'
    const enterZone = existing.trigger.kind === 'enter' ? existing.trigger.zone : dev.zone
    const evSource =
      existing.trigger.kind === 'event'
        ? existing.trigger.source
        : isManor
          ? 'FOUNTAIN_VALVE'
          : 'HYDRANT'
    const evKind = existing.trigger.kind === 'event' ? existing.trigger.event : 'activated'

    const actorOpts = sim.actorList
      .filter((a) => !sim.dead.has(a.def.id))
      .map(
        (a) =>
          `<option value="${a.def.id}" ${a.def.id === enterActor ? 'selected' : ''}>${a.def.id} ${a.def.name}</option>`,
      )
      .join('')
    const zoneOpts = sim.level.zones
      .map(
        (z) =>
          `<option value="${z.id}" ${z.id === enterZone ? 'selected' : ''}>${z.name} (${z.id})</option>`,
      )
      .join('')
    const sourceOpts = [
      ...[...sim.devices.values()]
        .map((rt) => rt.def)
        .filter((d) => d.id !== deviceId)
        .map(
          (d) =>
            `<option value="${d.id}" ${d.id === evSource ? 'selected' : ''}>机关 · ${d.name} (${d.id})</option>`,
        ),
      ...sim.actorList
        .filter((a) => isManor || a.def.target)
        .map(
          (a) =>
            `<option value="${a.def.id}" ${a.def.id === evSource ? 'selected' : ''}>角色 · ${a.def.id} ${a.def.name}</option>`,
        ),
      ...(sim.level.phases ?? []).map(
        (p) =>
          `<option value="${p.id}" ${p.id === evSource ? 'selected' : ''}>阶段 · ${p.name} (${p.id})</option>`,
      ),
    ].join('')

    show(
      'edit',
      titleBar(dev.name) +
        `<p>${dev.description}</p>
        <small>准备 ${fmtSec(dev.prepare)} 秒 · ${dev.consumable ? '一次性消耗' : `可重复（冷却 ${fmtSec(dev.cooldown)} 秒）`}${dev.requires ? ' · 前置：' + sim.devices.get(dev.requires)!.def.name : ''}</small>
        <form id="plan-form">
          <label>触发方式
            <select id="trig-kind">
              <option value="timed" ${kind === 'timed' ? 'selected' : ''}>定时启动</option>
              <option value="enter" ${kind === 'enter' ? 'selected' : ''}>指定角色进入区域</option>
              <option value="event" ${kind === 'event' ? 'selected' : ''}>指定事件发生后</option>
            </select>
          </label>
          <div id="enter-fields" ${kind === 'enter' ? '' : 'hidden'}>
            <label>监测角色<select id="enter-actor">${actorOpts}</select></label>
            <label>目标区域<select id="enter-zone">${zoneOpts}</select></label>
          </div>
          <div id="event-fields" ${kind === 'event' ? '' : 'hidden'}>
            <label>事件来源<select id="ev-source">${sourceOpts}</select></label>
            <label>事件类型
              <select id="ev-kind">
                ${
                  isManor
                    ? Object.entries(manorEvents)
                        .map(
                          ([key, label]) =>
                            `<option value="${key}" ${key === evKind ? 'selected' : ''}>${label} (${key})</option>`,
                        )
                        .join('')
                    : `
                <option value="activated" ${evKind === 'activated' ? 'selected' : ''}>机关生效 (activated)</option>
                <option value="death" ${evKind === 'death' ? 'selected' : ''}>目标死亡 (death)</option>
                <option value="fallback" ${evKind === 'fallback' ? 'selected' : ''}>失去跟随回退 (fallback)</option>`
                }
              </select>
            </label>
          </div>
          <label>延时（秒，0.1 秒步进）
            <input id="delay" type="number" min="0" step="0.1" required value="${fmtSec(existing.delay)}">
          </label>
          <div class="note" id="prediction"></div>
          <button class="wide primary" type="submit">${index < 0 ? '加入预约计划' : '保存修改'}</button>
        </form>` +
        btnHtml('view', '查看完整计划'),
    )

    const trigSel = $('trig-kind') as HTMLSelectElement
    const enterFields = $('enter-fields')
    const eventFields = $('event-fields')
    const delayInput = $('delay') as HTMLInputElement

    function readPlan(): BlockPlan {
      const k = trigSel.value as TriggerSpec['kind']
      const delay = Math.max(0, Math.round(delayInput.valueAsNumber * 60))
      const trigger: TriggerSpec =
        k === 'enter'
          ? {
              kind: 'enter',
              actor: ($('enter-actor') as HTMLSelectElement).value,
              zone: ($('enter-zone') as HTMLSelectElement).value,
            }
          : k === 'event'
            ? {
                kind: 'event',
                source: ($('ev-source') as HTMLSelectElement).value,
                event: ($('ev-kind') as HTMLSelectElement).value,
              }
            : { kind: 'timed' }
      return { device: deviceId, delay, trigger }
    }

    const syncForm = () => {
      enterFields.hidden = trigSel.value !== 'enter'
      eventFields.hidden = trigSel.value !== 'event'
      $('prediction').textContent = delayInput.validity.valid
        ? describePlan(readPlan())
        : '请以 0.1 秒为单位输入非负延时'
    }
    trigSel.onchange =
      delayInput.oninput =
      ($('enter-actor') as HTMLSelectElement).onchange =
      ($('enter-zone') as HTMLSelectElement).onchange =
      ($('ev-source') as HTMLSelectElement).onchange =
      ($('ev-kind') as HTMLSelectElement).onchange =
        syncForm
    syncForm()

    panel.querySelector('form')!.onsubmit = (e) => {
      e.preventDefault()
      const nextPlan = readPlan()
      if (nextPlan.delay % 6 !== 0) {
        $('prediction').textContent = '请以 0.1 秒为单位输入延时'
        return
      }
      draft.splice(index < 0 ? draft.length : index, index < 0 ? 0 : 1, nextPlan)
      changed = true
      notice = ''
      renderTimeline()
      queuePanel()
    }
    on('view', queuePanel)
  }

  function eventReportHtml() {
    return (
      `<details><summary>因果事件记录 · ${sim.events.length}</summary>` +
      sim.events
        .slice(-50)
        .map(
          (e) =>
            `<small>第 ${e.tick} 步 (${fmtSec(e.tick)}s) · ${e.source} ${e.message}${e.parents.length ? ' ← #' + e.parents.join(',#') : ''}</small>`,
        )
        .join('') +
      '</details>'
    )
  }

  function queuePanel() {
    const list = clock.paused ? draft : sim.draft()
    const shortcuts = [...sim.devices.values()]
      .map((rt) => {
        const d = rt.def
        const unavailable = sim.deviceUnavailable(d.id, !clock.paused)
        const planned = list.some((p) => p.device === d.id)
        return `<button type="button" data-quick-dev="${d.id}" class="${planned ? 'planned' : ''}"
        title="${unavailable || d.description}" ${rt.used && d.consumable ? 'disabled' : ''}>
        <i data-lucide="${iconForDevice(d.id, d.primitive?.kind)}"></i>${d.name}</button>`
      })
      .join('')
    show(
      'queue',
      titleBar('行动计划与预约') +
        `<h3>快速选择机关</h3><div class="quick-grid">${shortcuts}</div>` +
        `<p>${changed ? '草稿尚未提交，按空格或点击下方按钮确认。' : clock.paused ? '暂停编排中：点击场景机关或下方列表编辑。' : '执行中 · 按空格暂停后编辑'}</p>` +
        list
          .map((p, i) => {
            const dev = sim.devices.get(p.device)!.def
            return `<div class="row item"><div><b>${i + 1}. ${dev.name}</b><small>${describePlan(p)}</small></div>
              ${
                clock.paused
                  ? `<button class="small" aria-label="修改" id="edit${i}"><i data-lucide="pencil"></i></button>
                     <button class="small" aria-label="删除" id="del${i}"><i data-lucide="trash-2"></i></button>`
                  : ''
              }</div>`
          })
          .join('') +
        (notice ? `<p class="note">${notice}</p>` : '') +
        (clock.paused && draft.length ? btnHtml('clearDraft', '清空草稿') : '') +
        (changed
          ? btnHtml('commit', '提交并继续', true) + btnHtml('undo', '放弃本次改动')
          : btnHtml('switch', clock.paused ? '继续运行' : '暂停编排', true)) +
        eventReportHtml(),
    )
    panel.querySelectorAll<HTMLButtonElement>('[data-quick-dev]').forEach((b) => {
      b.onclick = () => {
        select(b.dataset.quickDev!)
        if (clock.paused) $('trig-kind')?.focus({ preventScroll: true })
      }
    })
    if (clock.paused) {
      list.forEach((p, i) => {
        on('edit' + i, () => editor(p.device, i))
        on('del' + i, () => {
          draft.splice(i, 1)
          changed = true
          renderTimeline()
          queuePanel()
        })
      })
      on('clearDraft', () => {
        draft = []
        changed = true
        renderTimeline()
        queuePanel()
      })
    }
    if (changed) {
      on('commit', () => resume(true))
      on('undo', () => {
        draft = sim.draft()
        changed = false
        notice = ''
        renderTimeline()
        queuePanel()
      })
    } else {
      on('switch', toggle)
    }
  }

  function rebuildSim(keepOpening: boolean, nextLevel: BlockLevel = activeLevel) {
    previous = sim.rank
      ? `上局 ${sim.rank} 级 · ${rankTitle(sim.rank)}（波及 ${sim.casualties} 人）`
      : ''
    activeLevel = structuredClone(nextLevel)
    draft = keepOpening ? structuredClone(sim.opening) : []
    changed = draft.length > 0
    sim = newSimulation()
    const { speed, closeUpMode } = clock
    clock = new BlockClock()
    clock.speed = speed
    clock.closeUpMode = closeUpMode
    lastEvents = 0
    wasShot = shownResult = false
    notice = ''
    world.release()
    if (manor && sim instanceof ManorSimulation) manor.syncPrimitives(sim)
    else if (!('setViewMode' in world) && sim instanceof BlockSimulation) world.syncPrimitives(sim)
    world.resetCamera()
    if (manor && editorMode && !playtesting) {
      manor.setZoom(0.86)
      manor.setViewMode('2f')
    }
    dialog.close()
    hide()
    renderTargetBar()
    renderTimeline()
    if (changed) queuePanel()
  }

  function retry(keepOpening: boolean) {
    rebuildSim(keepOpening, activeLevel)
  }

  function resultPanel() {
    shownResult = true
    const rank = sim.rank
    if (rank && !isManor) markLevelCleared()
    const titleText = rank ? `通关 · ${rankTitle(rank)}` : '已无已知机会'
    const summary = rank
      ? rank === 'S'
        ? '全部目标完成，零非目标伤亡，并触发有效多节点连锁！'
        : rank === 'A'
          ? `全部目标完成（波及 ${sim.casualties} 名非目标）。零波及且触发有效多节点连锁可达 S 级。`
          : `全部目标完成，但波及 ${sim.casualties} 名非目标，进入混乱收割评级。`
      : '仍有存活目标的已配置机会均已永久耗尽，且当前无待生效的关联事件。'

    show(
      'result',
      titleBar(titleText) +
        (rank ? `<div class="grade">${rank}</div>` : '') +
        `<p>${summary}</p>` +
        (sim.chainTick !== undefined
          ? isManor
            ? '<p class="note">恐慌连锁 · 目标在逃离途中遇难</p>'
            : '<p class="note">目击恐慌驱动的二段连锁<br>T2 触电 → T1 逃上斑马线 → 货车命中</p>'
          : '') +
        `<b>目标 ${sim.targetsDead} / ${sim.targetsTotal}　波及 ${sim.casualties} 人</b>` +
        `<small>结束于第 ${sim.last} 步（${fmtSec(Math.max(0, sim.last))} 秒）</small>` +
        eventReportHtml() +
        btnHtml('blank', '空白重试', true) +
        (sim.opening.length ? btnHtml('reuse', '沿用开局草稿') : ''),
    )
    on('blank', () => retry(false))
    if (sim.opening.length) on('reuse', () => retry(true))
  }

  // ---- Top Navigation & Control Wiring ----
  on('restart', () => {
    modal(
      '重新开始',
      btnHtml('newRun', '空白重试', true) +
        (sim.opening.length ? btnHtml('copyRun', '沿用开局草稿') : ''),
    )
    on('newRun', () => retry(false))
    if (sim.opening.length) on('copyRun', () => retry(true))
  })

  on('settings', () => {
    const unlocked = isChaosUnlocked() || runMode !== 'standard'
    modal(
      '设置',
      `<label>特写模式
        <select id="closeup-mode">
          <option value="targets">仅目标</option>
          <option value="major">目标及大型连锁</option>
          <option value="off">关闭特写</option>
        </select>
      </label>
      <label>画质预设
        <select id="quality"><option value="std">标准画质</option><option value="low">低画质</option></select>
      </label>
      <label><input type="checkbox" id="shadows">动态阴影</label>
      <label><input type="checkbox" id="particles">碎片与地面留痕</label>
      <label><input type="checkbox" id="shake">镜头震动</label>
      <label><input type="checkbox" id="simple">简化演出${isManor ? '（含触电防闪烁平滑模式）' : ''}</label>
      <hr>
      ${levelSwitcher}
      <div ${isManor ? 'hidden' : ''}>
      <label>局制与道具种子（${unlocked ? '已解锁随机模式' : '通关标准局后解锁混沌/每日种子'}）
        <select id="run-mode">
          <option value="standard" ${runMode === 'standard' ? 'selected' : ''}>标准局（固定 Seed 1 · 经典解谜）</option>
          <option value="chaos" ${runMode === 'chaos' ? 'selected' : ''}>混沌种子局（按 Seed 刷新随机道具槽）</option>
          <option value="daily" ${runMode === 'daily' ? 'selected' : ''}>每日种子局（今日 ${dailySeed()}）</option>
        </select>
      </label>
      <label id="seed-row" ${runMode === 'chaos' ? '' : 'hidden'}>关卡种子（整数，重试保留同局随机道具）
        <input id="run-seed" type="number" min="1" step="1" value="${runSeed}">
      </label>
      </div>
      <hr>
      <label>切换场景
        <select id="scene-select">
          <option value="manor" ${isManor && !editorMode ? 'selected' : ''}>庄园夜宴（双层内外景新关卡）</option>
          <option value="manor-editor" ${isManor && editorMode ? 'selected' : ''}>庄园夜宴 · 内嵌关卡编辑器</option>
          <option value="block" ${!isManor && !editorMode ? 'selected' : ''}>M2 街角工地与咖啡馆（完整街区）</option>
          <option value="block-editor" ${!isManor && editorMode ? 'selected' : ''}>街角工地 · 内嵌关卡编辑器</option>
          <option value="cafe">M1B 街角咖啡馆（灰盒回归）</option>
          <option value="lab">M1B 13 人压力测试</option>
        </select>
      </label>` + btnHtml('save', '保存设置', true),
    )
    const modeSel = $('closeup-mode') as HTMLSelectElement
    const qualSel = $('quality') as HTMLSelectElement
    const runModeSel = $('run-mode') as HTMLSelectElement
    const seedRow = $('seed-row')
    const seedInput = $('run-seed') as HTMLInputElement
    const sceneSel = $('scene-select') as HTMLSelectElement
    const fields = ['shadows', 'particles', 'shake', 'simple'] as const
    const fill = (vals: typeof world.quality) => {
      for (const f of fields) ($(f) as HTMLInputElement).checked = vals[f]
    }
    modeSel.value = clock.closeUpMode
    qualSel.value = world.quality.simple ? 'low' : 'std'
    fill(world.quality)
    qualSel.onchange = () => fill(preset(qualSel.value === 'low'))
    runModeSel.onchange = () => {
      seedRow.hidden = runModeSel.value !== 'chaos'
    }
    const currentScene = isManor
      ? editorMode
        ? 'manor-editor'
        : 'manor'
      : editorMode
        ? 'block-editor'
        : 'block'
    on('save', () => {
      for (const f of fields) world.quality[f] = ($(f) as HTMLInputElement).checked
      clock.closeUpMode = modeSel.value as CloseUpMode
      if (clock.closeUpMode === 'off') clock.skip()
      if (sceneSel.value !== currentScene) {
        if (sceneSel.value === 'manor') location.search = `?level=manor${qa}`
        else if (sceneSel.value === 'manor-editor') location.search = `?level=manor&editor=1${qa}`
        else if (sceneSel.value === 'block') location.search = `?level=block${qa}`
        else if (sceneSel.value === 'block-editor') location.search = `?level=block&editor=1${qa}`
        else if (sceneSel.value === 'cafe') location.search = '?level=cafe'
        else if (sceneSel.value === 'lab') location.search = '?lab=1'
        return
      }
      if (isManor) {
        dialog.close()
        return
      }
      const nextMode = runModeSel.value as RunMode
      const nextSeed =
        nextMode === 'standard'
          ? activeLevel.seed
          : nextMode === 'daily'
            ? dailySeed()
            : Math.max(1, Math.floor(seedInput.valueAsNumber || 42))
      if (nextMode !== runMode || nextSeed !== runSeed) {
        runMode = nextMode
        runSeed = nextSeed
        rebuildSim(false, activeLevel)
        return
      }
      dialog.close()
    })
  })

  on('help', () =>
    modal(
      isManor ? '操作说明 · 庄园夜宴' : '操作说明 · M2 街区 Demo',
      isManor
        ? `<p>消灭市长和企业家。触发有效连锁并避免波及其他宾客即可获得 S 级。</p>
      <p>滚轮放大可进入庄园。按 1 查看宴会厅，2 查看回廊，3 查看外景，0 恢复自动切换。</p>
      <p>开启死神视野，悬停在角色、姓名牌或机关上查看机会线索气泡。留意顶部的烟花高潮与 VIP 撤离阶段提示，抓住目标改道的时机。</p>
      <p>暂停时点击光圈编排行动，或在时间轴载入演示方案。空格暂停或继续，Esc 跳过特写。</p>
      <p>按住 Tab 查看路线，点击目标跟随。左键旋转镜头，中键或 WASD 平移。</p>`
        : `<p><b>目标</b>：消灭黑心包工头 (T1)、房产中介 (T2)、偷拍记者 (T3)。全部目标死亡即通关；非目标伤亡仅影响评级（零波及+有效连锁为 S 级）。</p>
       <p><b>编排</b>：暂停时点击场景光圈添加定时、进区或事件触发预约。在底部时间轴拖动重排、微调延时、右键单删或清空草稿。</p>
       <p><b>视野与跟随</b>：按住 Tab 或点击视野按钮显示全部 NPC 意向线与暗线关联；点击顶部目标头像锁定镜头跟随。</p>
       <p><b>镜头</b>：左键拖动旋转，滚轮缩放，中键或 WASD 平移，空格暂停/继续，Esc 跳过特写。</p>
       <p><b>演示方案</b>　空白开局时在时间轴载入草稿，点「提交并继续」。A 展示三种人物特写，B 和 C 可观察目击恐慌与货车连锁。设置中可关闭特写或减少碎片。</p>
       <small>DEADMAN M2 · 街角工地与咖啡馆 0.3.1</small>`,
    ),
  )

  on('vision', () => {
    vision = !vision
  })
  on('home', () => {
    world.resetCamera()
    renderTargetBar()
  })
  on('plans', () => {
    if (sim.rank) resultPanel()
    else if (page === 'queue') hide()
    else queuePanel()
  })
  on('play', () => {
    if (sim.rank && clock.shot <= 0) resultPanel()
    else toggle()
  })
  on('skip', () => clock.skip())

  const speeds = document.querySelectorAll<HTMLButtonElement>('#speeds button')
  speeds.forEach((b, i) => {
    b.onclick = () => {
      clock.speed = [0.5, 1, 2][i]
    }
  })

  document.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('button')
    if (e.detail && button) button.blur()
  })
  document.addEventListener('keydown', (e) => {
    if (dialog.open || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'Escape') {
      if (clock.shot > 0) clock.skip()
      else hide()
      return
    }
    if (e.code === 'Tab') {
      if (e.repeat) e.preventDefault()
      tab = true
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
    if (manor && !clock.shot && /^Digit[0-3]$/.test(e.code))
      manor.setViewMode(modes[Number(e.code.slice(-1))])
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (!e.repeat) $('play').click()
    }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) world.keys.add(e.code)
  })
  document.addEventListener('keyup', (e) => {
    world.keys.delete(e.code)
    if (e.code === 'Tab') tab = false
  })
  window.addEventListener('blur', () => {
    world.keys.clear()
    tab = false
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })

  function setText(id: string, val: string) {
    const el = document.getElementById(id)
    if (el && el.textContent !== val) el.textContent = val
  }

  renderTargetBar()
  renderTimeline()
  paint()

  function frame(now: number) {
    clock.advance(now, sim)
    const shot = clock.shot > 0
    document.body.classList.toggle('cinematic', shot)
    if (shot && !wasShot) {
      hide()
      renderTimeline()
    }
    if (!shot && wasShot) {
      renderTimeline()
    }
    wasShot = shot

    const phase = sim.activePhase
    phaseBanner.hidden = !phase || shot
    if (phaseBanner.dataset.phase !== phase?.id) {
      if (phase) {
        phaseBanner.dataset.phase = phase.id
        setText('phase-name', phase.name)
      } else delete phaseBanner.dataset.phase
    }
    if (phase && !shot) {
      setText(
        'phase-time',
        phase.endsAt === Infinity ? '持续生效' : `剩余 ${fmtSec(phase.endsAt - sim.last)}s`,
      )
    }

    if (!shot && !shownResult && (sim.rank || sim.lost)) resultPanel()

    const witness = sim instanceof BlockSimulation ? sim.witnessFlight : undefined
    const escaping = witness && !sim.dead.has('T1') && sim.actors.get('T1')!.moving
    chain.hidden = shot || !escaping
    if (escaping) {
      setText(
        'chain',
        sim.insideZone('T1', 'Z_ROAD')
          ? sim.truckSweepStart >= witness.tick && sim.last <= sim.truckSweepUntil
            ? '红灯亮起 · 货车驶向斑马线'
            : 'T1 冲上斑马线'
          : 'T1 目击 T2 触电焦尸 · 正逃向马路',
      )
    }
    overlay.hidden = shot
    $('shot').hidden = !shot
    if (shot && clock.activeShot) {
      const shotBox = $('shot')
      const txt = `${clock.activeShot.label} `
      if (shotBox.firstChild?.nodeType === Node.TEXT_NODE) {
        if (shotBox.firstChild.textContent !== txt) shotBox.firstChild.textContent = txt
      }
    }

    $('vision').classList.toggle('on', vision || tab)
    speeds.forEach((b, i) => b.classList.toggle('active', clock.speed === [0.5, 1, 2][i]))

    const finished = !!sim.rank && !shot
    const playing = !clock.paused && !finished
    if ($('play').dataset.playing !== String(playing)) {
      $('play').dataset.playing = String(playing)
      $('play').innerHTML = `<i data-lucide="${playing ? 'pause' : 'play'}"></i>`
      paint()
    }

    const n = Math.max(0, sim.last)
    setText(
      'counter',
      String(Math.floor(n / 3600)).padStart(2, '0') +
        ':' +
        (Math.floor((n % 3600) / 6) / 10).toFixed(1).padStart(4, '0'),
    )
    setText('status', finished ? '已通关' : clock.paused ? '已暂停' : shot ? '特写中' : '运行中')
    setText('count', String(clock.paused ? draft.length : sim.queue.length))

    if (lastEvents !== sim.events.length) {
      lastEvents = sim.events.length
      const lastEv = sim.events[sim.events.length - 1]
      if (
        lastEv.kind === 'reject' ||
        lastEv.kind === 'witness' ||
        lastEv.kind === 'fallback' ||
        lastEv.kind === 'activated'
      ) {
        notice = lastEv.message
      }
      renderTargetBar()
      renderTimeline()
      if (page === 'queue') queuePanel()
      if (isManor && page.startsWith('actor:')) updateActorClue(page.slice(6))
    }

    if (page.startsWith('actor:')) {
      const aid = page.slice(6)
      const a = sim.actors.get(aid)
      if (a) setText('actor-intent', '当前意向：' + a.intentLabel)
    }

    const showHint =
      !shot && timeline.hidden && (!!notice || changed || finished || sim.lost || !clock.paused)
    $('hint').hidden = !showHint
    setText(
      'hint',
      shot
        ? ''
        : finished
          ? `已通关 · ${sim.rank} 级（${rankTitle(sim.rank!)}）`
          : sim.lost
            ? '已无已知机会 · 点击右上角重试'
            : changed
              ? '预约草稿未提交 · 按空格确认'
              : notice ||
                (clock.paused
                  ? previous || '点击场景光圈预约行动，按住 Tab 查看暗线，空格开始'
                  : '点击机关立即触发 · 空格暂停编排'),
    )

    if (manor && sim instanceof ManorSimulation) {
      manor.render(sim, clock, vision || tab, now, svg, tagRoot, draft, tooltip, clueBubble)
      setText('view-badge', manor.getEffectiveView() === 'exterior' ? '外立面' : '内景')
      if (lastMode !== manor.getViewMode()) {
        lastMode = manor.getViewMode()
        document
          .querySelectorAll<HTMLButtonElement>('[data-view]')
          .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === lastMode)))
      }
    } else if (!('setViewMode' in world) && sim instanceof BlockSimulation) {
      world.render(sim, clock, vision || tab, now, svg, tagRoot, draft, tooltip)
    }
    requestAnimationFrame(frame)
  }

  // Mount embedded ?editor=1 toolchain sharing the exact Three.js renderer & simulator for BOTH Block and Manor!
  if (editorMode) {
    attachLevelEditor({
      getLevel: () => activeLevel,
      setLevel: (next) => {
        activeLevel = structuredClone(next)
        if (!playtesting) {
          sim = newSimulation()
          if (manor && sim instanceof ManorSimulation) manor.syncPrimitives(sim)
          else if (!('setViewMode' in world) && sim instanceof BlockSimulation) world.syncPrimitives(sim)
        }
      },
      getSim: () => sim,
      world,
      onEnterPlaytest: (level) => {
        playtesting = true
        rebuildSim(false, level)
      },
      onExitPlaytest: () => {
        playtesting = false
        pause()
        rebuildSim(false, activeLevel)
      },
      isPlaytesting: () => playtesting,
    })
  }

  if (search.has('qa') && (!isManor || qa)) {
    Object.assign(window, {
      [isManor ? 'inspectManor' : 'inspectBlock']: () => ({
        ...world.stats(),
        ...(manor && sim instanceof ManorSimulation
          ? {
              level: sim.level.level,
              railingBroken: sim.railingBroken,
              terraceRailBroken: sim.terraceRailBroken,
              activePhase: sim.activePhase
                ? { id: sim.activePhase.id, name: sim.activePhase.name, endTick: sim.activePhase.endsAt }
                : null,
              vision: vision || tab,
              setZoom: manor.setZoom,
              setViewMode: manor.setViewMode,
              speed: clock.speed,
              shotType: clock.activeShot?.deathType,
            }
          : {}),
        seed: sim.seed,
        mode: sim.mode,
        tick: sim.last,
        chainTick: sim.chainTick,
        shot: clock.shot,
        truckX: sim.truckX,
        trafficLightPhase: sim.trafficLightPhase,
        vehicles: sim.vehicles.map((v) => ({ id: v.id, x: v.x, z: v.z, lane: v.lane, speed: v.speed })),
        rank: sim.rank,
        casualties: sim.casualties,
        targetsDead: sim.targetsDead,
        lost: sim.lost,
        follow: world.getFollow(),
        queue: sim.queue.map((o) => ({ id: o.id, device: o.device, due: o.due, status: o.status })),
        events: structuredClone(sim.events),
      }),
    })
  }

  requestAnimationFrame(frame)
}
