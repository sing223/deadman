// Embedded ?editor=1 level toolchain sharing the exact Three.js renderer, nav.ts LOS, and live schema validator.
import * as T from 'three'
import { hasLineOfSight, nearestNode, buildNavGraph, type Vec3 } from './nav.ts'
import {
  BlockSimulation,
  validateBlockLevel,
  type BlockLevel,
  type DeviceId,
} from './blockSim.ts'
import { ManorSimulation, validateManorLevel } from './manorSim.ts'
import {
  diagnoseBlockLevel,
  instantiateTemplate,
  type RegressionBaseline,
  type SchemaIssue,
} from './primitives.ts'
import type { GameSimulation, ViewLayerMode } from './simInterface.ts'

export type EditorTool =
  | 'select'
  | 'place-blocker'
  | 'place-zone'
  | 'place-prop'
  | 'place-slot'
  | 'nav-node'
  | 'nav-edge'
  | 'los-test'
  | 'link'

export type EditorWorld = {
  scene: T.Scene
  raycastGround: (clientX: number, clientY: number, planeY?: number) => Vec3 | null
  setHoverInterceptor: (fn: ((ev: PointerEvent, worldPos: Vec3 | null) => void) | null) => void
  setClickInterceptor: (
    fn: ((ev: PointerEvent, worldPos: Vec3 | null, pickedId: string) => boolean) | null,
  ) => void
  setViewMode?: (mode: ViewLayerMode) => void
}

export type EditorHost = {
  getLevel: () => BlockLevel
  setLevel: (next: BlockLevel) => void
  getSim: () => GameSimulation
  world: EditorWorld
  onEnterPlaytest: (level: BlockLevel) => void
  onExitPlaytest: () => void
  isPlaytesting: () => boolean
}

export function attachLevelEditor(host: EditorHost) {
  document.body.classList.add('editor-mode')
  const isManor = host.getLevel().level === 'manor-gala'

  let tool: EditorTool = 'select'
  let snapStep = 0.5
  let editFloor: 0 | 2 = 0
  let propTemplate = 'barrel'
  let edgeObstacleTag = ''
  let linkFrom = ''
  let edgeFrom = ''
  let losPointA: Vec3 | null = null
  let losPointB: Vec3 | null = null
  let losResult: { clear: boolean; dist: number; reason: string } | null = null
  let statusMsg = '编辑模式就绪：左键操作，拖动旋转，滚轮缩放，中键/WASD 平移。'

  // ---- 3D Wireframe / Nav / LOS Overlay Group mounted directly into the shared Three.js scene ----
  const overlayGroup = new T.Group()
  overlayGroup.name = 'editor-3d-overlay'
  host.world.scene.add(overlayGroup)

  const snapCursor = new T.Mesh(
    new T.RingGeometry(0.24, 0.36, 20).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x4be3ff, side: T.DoubleSide, transparent: true, opacity: 0.9 }),
  )
  snapCursor.position.y = 0.08
  snapCursor.visible = false
  host.world.scene.add(snapCursor)

  const editY = () => (isManor && editFloor === 2 ? 4.2 : 0)
  const snap = (v: number) => Math.round(v / snapStep) * snapStep
  const snapPos = (p: Vec3): Vec3 => [snap(p[0]), editY(), snap(p[2])]
  const pickPos = (ev: PointerEvent, fallback: Vec3 | null): Vec3 | null =>
    isManor ? host.world.raycastGround(ev.clientX, ev.clientY, editY()) : fallback

  function clearOverlay() {
    while (overlayGroup.children.length) {
      const c = overlayGroup.children[0]
      overlayGroup.remove(c)
      c.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.LineSegments) {
          o.geometry.dispose()
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
          else o.material.dispose()
        }
      })
    }
  }

  function addWireBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    color: number,
    fillOpacity = 0.16,
  ) {
    const boxGeo = new T.BoxGeometry(w, h, d)
    const fill = new T.Mesh(
      boxGeo,
      new T.MeshBasicMaterial({ color, transparent: true, opacity: fillOpacity, depthWrite: false }),
    )
    fill.position.set(cx, cy, cz)
    const edges = new T.LineSegments(
      new T.EdgesGeometry(boxGeo),
      new T.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }),
    )
    edges.position.set(cx, cy, cz)
    overlayGroup.add(fill, edges)
  }

  function addArrow(from: Vec3, dirX: number, dirZ: number, len: number, color: number) {
    const dir = new T.Vector3(dirX, 0, dirZ).normalize()
    const origin = new T.Vector3(from[0], from[1] + 0.35, from[2])
    const arrow = new T.ArrowHelper(dir, origin, len, color, 0.5, 0.32)
    overlayGroup.add(arrow)
  }

  function rebuildOverlay() {
    clearOverlay()
    if (host.isPlaytesting()) {
      snapCursor.visible = false
      return
    }
    const level = host.getLevel()
    const issues = diagnoseBlockLevel(level)
    const isolatedSet = new Set(issues.filter((i) => i.code === 'isolated').map((i) => i.target))

    // 1. Zones (semi-transparent hazard/trigger wireframes at true floor elevation)
    for (const z of level.zones) {
      const zy = z.floor === 2 ? 4.2 : 0
      addWireBox(z.x, zy + 0.35, z.z, z.w, 0.7, z.d, 0xffbe3b, 0.14)
    }

    // 2. Sight Blockers (semi-transparent occlusion wireframes)
    for (const b of level.blockers) {
      if (b.id.startsWith('SLAB_')) continue
      const w = b.maxX - b.minX
      const d = b.maxZ - b.minZ
      const minY = b.minY ?? 0
      const maxY = b.maxY ?? 2.8
      const h = Math.max(0.2, maxY - minY)
      addWireBox((b.minX + b.maxX) / 2, minY + h / 2, (b.minZ + b.maxZ) / 2, w, h, d, 0x94a3b8, 0.16)
    }

    // 3. Primitive Props direction arrows / fall zones / noise radii
    for (const p of level.primitives ?? []) {
      const py = p.pos[1] ?? 0
      if (p.kind === 'rolling' && p.rolling) {
        addArrow(p.pos, p.rolling.dir[0], p.rolling.dir[1], Math.min(4.5, p.rolling.maxDist), 0xff5a36)
      } else if (p.kind === 'domino' && p.domino) {
        addWireBox(p.domino.fallX, py + 0.25, p.domino.fallZ, p.domino.fallW, 0.5, p.domino.fallD, 0xf97316, 0.22)
        addArrow(p.pos, p.domino.fallX - p.pos[0], p.domino.fallZ - p.pos[2], 1.6, 0xf97316)
      } else if (p.kind === 'surface' && p.surface) {
        const col = p.surface.tags.includes('ice') ? 0x6ceeff : p.surface.explosive ? 0xff4d4d : 0xf59e0b
        addWireBox(p.pos[0], py + 0.12, p.pos[2], p.surface.w, 0.24, p.surface.d, col, 0.2)
      } else if (p.kind === 'noise' && p.noise) {
        const ring = new T.Mesh(
          new T.RingGeometry(p.noise.radius - 0.12, p.noise.radius, 36).rotateX(-Math.PI / 2),
          new T.MeshBasicMaterial({ color: 0xffd166, side: T.DoubleSide, transparent: true, opacity: 0.55 }),
        )
        ring.position.set(p.pos[0], py + 0.1, p.pos[2])
        overlayGroup.add(ring)
      }
    }

    // 4. Bonus Prop Slots (purple wireframe diamonds)
    for (const s of level.propSlots ?? []) {
      addWireBox(s.pos[0], (s.pos[1] ?? 0) + 0.45, s.pos[2], 0.9, 0.9, 0.9, 0xc084fc, 0.24)
      if (s.dir) addArrow(s.pos, s.dir[0], s.dir[1], 1.6, 0xc084fc)
    }

    // 5. Nav Nodes & Edges (src/nav.ts graph)
    const nodeMap = new Map(level.nodes.map((n) => [n.id, n]))
    for (const n of level.nodes) {
      const col =
        edgeFrom === n.id
          ? 0xfff066
          : isolatedSet.has(n.id)
            ? 0xff4d4d
            : n.hazardZone
              ? 0xff9f1c
              : 0x38bdf8
      const sph = new T.Mesh(
        new T.SphereGeometry(0.24, 10, 10),
        new T.MeshBasicMaterial({ color: col }),
      )
      sph.position.set(n.pos[0], n.pos[1] + 0.28, n.pos[2])
      overlayGroup.add(sph)
    }
    for (const e of level.edges) {
      const a = nodeMap.get(e.from)
      const b = nodeMap.get(e.to)
      if (!a || !b) continue
      const pts = [
        new T.Vector3(a.pos[0], a.pos[1] + 0.28, a.pos[2]),
        new T.Vector3(b.pos[0], b.pos[1] + 0.28, b.pos[2]),
      ]
      const line = new T.Line(
        new T.BufferGeometry().setFromPoints(pts),
        new T.LineBasicMaterial({ color: e.obstacleId ? 0xff7b29 : 0x38bdf8 }),
      )
      overlayGroup.add(line)
    }

    // 6. Real-time LOS Ray Tester (Green = clear, Red = blocked!)
    if (losPointA) {
      const mA = new T.Mesh(
        new T.SphereGeometry(0.26, 10, 10),
        new T.MeshBasicMaterial({ color: 0x22c55e }),
      )
      mA.position.set(losPointA[0], losPointA[1] + 1.35, losPointA[2])
      overlayGroup.add(mA)
    }
    if (losPointA && losPointB && losResult) {
      const color = losResult.clear ? 0x22c55e : 0xef4444
      const mB = new T.Mesh(
        new T.SphereGeometry(0.26, 10, 10),
        new T.MeshBasicMaterial({ color }),
      )
      mB.position.set(losPointB[0], losPointB[1] + 1.35, losPointB[2])
      const rayLine = new T.Line(
        new T.BufferGeometry().setFromPoints([
          new T.Vector3(losPointA[0], losPointA[1] + 1.35, losPointA[2]),
          new T.Vector3(losPointB[0], losPointB[1] + 1.35, losPointB[2]),
        ]),
        new T.LineBasicMaterial({ color }),
      )
      overlayGroup.add(mB, rayLine)
    }
  }

  // ---- Build Editor Sidebar UI ----
  const dock = document.createElement('aside')
  dock.id = 'editor-dock'
  document.body.append(dock)

  function runBaselineCheck(b: RegressionBaseline): { pass: boolean; detail: string } {
    try {
      const level = structuredClone(host.getLevel())
      const s: GameSimulation =
        level.level === 'manor-gala'
          ? new ManorSimulation(level, { seed: b.seed, mode: b.mode })
          : new BlockSimulation(level, { seed: b.seed, mode: b.mode })
      let idx = 0
      const maxTicks = Math.max(3200, b.expected.finishTick + 200)
      while (!s.rank && s.next <= maxTicks) {
        while (idx < b.commands.length && b.commands[idx].tick === s.next) {
          s.submit(b.commands[idx].plans as any)
          idx++
        }
        s.step()
      }
      const pass =
        s.rank === b.expected.rank &&
        s.last === b.expected.finishTick &&
        s.casualties === b.expected.casualties
      return {
        pass,
        detail: pass
          ? `通过（${s.rank ?? '未通关'} · 第 ${s.last} 步 · 波及 ${s.casualties} 人）`
          : `偏差（实测 ${s.rank ?? '未通关'}/${s.last}步 vs 预期 ${b.expected.rank}/${b.expected.finishTick}步）`,
      }
    } catch (e) {
      return { pass: false, detail: '校验异常：' + (e as Error).message }
    }
  }

  function renderDock() {
    const level = host.getLevel()
    const issues = diagnoseBlockLevel(level)
    const errCount = issues.filter((i) => i.severity === 'error').length
    const warnCount = issues.filter((i) => i.severity === 'warning').length
    const playing = host.isPlaytesting()

    const allDeviceIds = [
      ...level.devices.map((d) => ({ id: d.id, name: d.name })),
      ...(level.primitives ?? []).map((p) => ({ id: p.id, name: p.name })),
    ]

    dock.innerHTML = `
      <div class="ed-header">
        <div>
          <strong>关卡编辑器</strong>
          <small>${level.name} · ${playing ? '试玩验证中' : '内嵌编辑 (?editor=1)'}</small>
        </div>
        <button id="ed-playtest" class="${playing ? '' : 'primary'}">${playing ? '返回编辑' : '当场试玩'}</button>
      </div>

      ${
        playing
          ? `<div class="ed-section">
               <p class="ed-msg">正在用当前编辑后的关卡运行 60 Hz 仿真。通关或操作完成后，可将本次输入绑定为回归基线。</p>
               <button id="ed-bind-baseline" class="wide primary">将本局输入保存为回归基线</button>
             </div>`
          : `
      <div class="ed-section">
        <div class="ed-row">
          <span>网格吸附</span>
          <select id="ed-snap">
            <option value="0.5" ${snapStep === 0.5 ? 'selected' : ''}>0.5 m</option>
            <option value="1" ${snapStep === 1 ? 'selected' : ''}>1.0 m</option>
          </select>
        </div>
        ${
          isManor
            ? `<div class="ed-row">
                 <span>编辑楼层</span>
                 <select id="ed-floor">
                   <option value="0" ${editFloor === 0 ? 'selected' : ''}>1F 宴会厅 / 外景 (y=0)</option>
                   <option value="2" ${editFloor === 2 ? 'selected' : ''}>2F 观礼回廊 (y=4.2)</option>
                 </select>
               </div>`
            : ''
        }
        <div class="ed-tools">
          ${(
            [
              ['select', '选中/查看'],
              ['place-blocker', '+遮挡体'],
              ['place-zone', '+区域'],
              ['place-prop', '+物理道具'],
              ['place-slot', '+随机槽位'],
              ['nav-node', '+路点'],
              ['nav-edge', '连边/路障'],
              ['los-test', 'LOS 射线'],
              ['link', '暗线连线'],
            ] as [EditorTool, string][]
          )
            .map(
              ([id, label]) =>
                `<button class="ed-tool ${tool === id ? 'active' : ''}" data-tool="${id}">${label}</button>`,
            )
            .join('')}
        </div>

        ${
          tool === 'place-prop'
            ? `<label>物理/元素原语模板
                 <select id="ed-prop-tpl">
                   <option value="barrel" ${propTemplate === 'barrel' ? 'selected' : ''}>滚动油桶（滚动撞击 + 连锁）</option>
                   <option value="oil_drum" ${propTemplate === 'oil_drum' ? 'selected' : ''}>易燃油渍桶（油渍 → 点燃 → 烟感喷淋）</option>
                   <option value="gas_can" ${propTemplate === 'gas_can' ? 'selected' : ''}>便携煤气罐（火焰爆炸 + 喷淋）</option>
                   <option value="cryo_tank" ${propTemplate === 'cryo_tank' ? 'selected' : ''}>液氮冷气罐（结冰打滑 + 脆化碎裂）</option>
                   <option value="domino_shelf" ${propTemplate === 'domino_shelf' ? 'selected' : ''}>失稳货架（多米诺倾倒 + 动态路障）</option>
                   <option value="flowerpot" ${propTemplate === 'flowerpot' ? 'selected' : ''}>易碎花盆（声源半径 → P3 调查）</option>
                 </select>
               </label>`
            : ''
        }
        ${
          tool === 'nav-edge'
            ? `<label>路障标记（留空为普通边）
                 <input id="ed-obs-tag" type="text" placeholder="如 BARRICADE" value="${edgeObstacleTag}">
               </label>`
            : ''
        }
        ${
          tool === 'link'
            ? `<div class="ed-row">
                 <select id="ed-link-from">${allDeviceIds.map((d) => `<option value="${d.id}" ${linkFrom === d.id ? 'selected' : ''}>${d.name}</option>`).join('')}</select>
                 <span>→</span>
                 <select id="ed-link-to">${allDeviceIds.map((d) => `<option value="${d.id}">${d.name}</option>`).join('')}</select>
               </div>
               <button id="ed-add-link" class="wide">添加暗线关联</button>`
            : ''
        }
        ${
          losResult
            ? `<div class="ed-los ${losResult.clear ? 'ok' : 'blocked'}">
                 LOS：${losResult.clear ? '视线通透（绿）' : '被遮挡/超距（红）'} · ${losResult.dist.toFixed(1)} m · ${losResult.reason}
               </div>`
            : ''
        }
        <div class="ed-status">${statusMsg}</div>
      </div>`
      }

      <div class="ed-section">
        <div class="ed-row">
          <b>实时 Schema 校验</b>
          <span class="ed-badge ${errCount ? 'err' : warnCount ? 'warn' : 'ok'}">
            ${errCount ? `${errCount} 错误` : warnCount ? `${warnCount} 警告` : '校验通过'}
          </span>
        </div>
        <div class="ed-issues">
          ${
            issues.length
              ? issues
                  .slice(0, 8)
                  .map(
                    (i: SchemaIssue) =>
                      `<div class="ed-issue ${i.severity}">[${i.code}] ${i.message}</div>`,
                  )
                  .join('')
              : '<small>无悬空引用、无循环触发、无孤立路点。</small>'
          }
        </div>
      </div>

      <div class="ed-section">
        <div class="ed-row">
          <b>回归基线（${level.baselines?.length ?? 0}）</b>
          <small>路点 ${level.nodes.length} · 道具 ${level.primitives?.length ?? 0} · 槽位 ${level.propSlots?.length ?? 0}</small>
        </div>
        <div class="ed-baselines">
          ${
            (level.baselines ?? []).length
              ? (level.baselines ?? [])
                  .map(
                    (b, i) => `<div class="ed-base-item">
                      <span>${b.name} (Seed ${b.seed} · ${b.expected.rank ?? '-'} / ${b.expected.finishTick}步)</span>
                      <button class="mini" data-verify-base="${i}">回放校验</button>
                    </div>`,
                  )
                  .join('')
              : '<small>试玩通关后可点击绑定回归基线，随 JSON 一并导出。</small>'
          }
        </div>
        <div class="ed-io">
          <button id="ed-export" class="primary">导出 JSON</button>
          <button id="ed-import">导入 JSON</button>
          <button id="ed-exit">退出编辑器</button>
        </div>
        <input id="ed-file" type="file" accept=".json" hidden>
      </div>
    `

    dock.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
      b.onclick = () => {
        tool = b.dataset.tool as EditorTool
        edgeFrom = ''
        if (tool !== 'los-test') {
          losPointA = losPointB = null
          losResult = null
        }
        statusMsg = `当前工具：${b.textContent}`
        rebuildOverlay()
        renderDock()
      }
    })

    const snapSel = dock.querySelector<HTMLSelectElement>('#ed-snap')
    if (snapSel) snapSel.onchange = () => (snapStep = Number(snapSel.value))

    const floorSel = dock.querySelector<HTMLSelectElement>('#ed-floor')
    if (floorSel) {
      floorSel.onchange = () => {
        editFloor = floorSel.value === '2' ? 2 : 0
        host.world.setViewMode?.(editFloor === 2 ? '2f' : '1f')
        statusMsg = `当前编辑楼层：${editFloor === 2 ? '2F 观礼回廊 (y=4.2)' : '1F 宴会厅 / 外景 (y=0)'}`
        renderDock()
      }
    }

    const propSel = dock.querySelector<HTMLSelectElement>('#ed-prop-tpl')
    if (propSel) propSel.onchange = () => (propTemplate = propSel.value)

    const obsInput = dock.querySelector<HTMLInputElement>('#ed-obs-tag')
    if (obsInput) obsInput.oninput = () => (edgeObstacleTag = obsInput.value.trim())

    const addLinkBtn = dock.querySelector<HTMLButtonElement>('#ed-add-link')
    if (addLinkBtn) {
      addLinkBtn.onclick = () => {
        const from = dock.querySelector<HTMLSelectElement>('#ed-link-from')!.value as DeviceId
        const to = dock.querySelector<HTMLSelectElement>('#ed-link-to')!.value as DeviceId
        const next = structuredClone(host.getLevel())
        next.links.push({ from, to, label: `${from} → ${to}` })
        host.setLevel(next)
        statusMsg = `已添加暗线连接：${from} → ${to}`
        rebuildOverlay()
        renderDock()
      }
    }

    const playBtn = dock.querySelector<HTMLButtonElement>('#ed-playtest')
    if (playBtn) {
      playBtn.onclick = () => {
        if (host.isPlaytesting()) {
          host.onExitPlaytest()
          statusMsg = '已返回编辑模式'
        } else {
          const cur = host.getLevel()
          const errs = diagnoseBlockLevel(cur).filter((i) => i.severity === 'error')
          if (errs.length) {
            statusMsg = `无法试玩：存在 ${errs.length} 项 Schema 错误，请先修复标红项`
            renderDock()
            return
          }
          host.onEnterPlaytest(cur)
        }
        rebuildOverlay()
        renderDock()
      }
    }

    const bindBtn = dock.querySelector<HTMLButtonElement>('#ed-bind-baseline')
    if (bindBtn) {
      bindBtn.onclick = () => {
        const sim = host.getSim()
        const b = sim.exportBaseline(`路线 #${(host.getLevel().baselines?.length ?? 0) + 1}`)
        const next = structuredClone(host.getLevel())
        next.baselines = [...(next.baselines ?? []), b]
        host.setLevel(next)
        statusMsg = `已绑定基线：${b.name}（${b.expected.rank ?? '进行中'} · 第 ${b.expected.finishTick} 步）`
        renderDock()
      }
    }

    dock.querySelectorAll<HTMLButtonElement>('[data-verify-base]').forEach((b) => {
      b.onclick = () => {
        const base = host.getLevel().baselines?.[Number(b.dataset.verifyBase)]
        if (!base) return
        const res = runBaselineCheck(base)
        statusMsg = `基线「${base.name}」回放：${res.detail}`
        renderDock()
      }
    })

    const exportBtn = dock.querySelector<HTMLButtonElement>('#ed-export')
    if (exportBtn) {
      exportBtn.onclick = () => {
        const json = JSON.stringify(host.getLevel(), null, 2)
        const blob = new Blob([json], { type: 'application/json' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `${host.getLevel().level}-r${host.getLevel().revision}.json`
        a.click()
        URL.revokeObjectURL(a.href)
        statusMsg = `已导出标准关卡 JSON（${json.length} 字节）`
        renderDock()
      }
    }

    const importBtn = dock.querySelector<HTMLButtonElement>('#ed-import')
    const fileInput = dock.querySelector<HTMLInputElement>('#ed-file')
    if (importBtn && fileInput) {
      importBtn.onclick = () => fileInput.click()
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0]
        if (!file) return
        try {
          const raw = JSON.parse(await file.text()) as BlockLevel
          const parsed =
            raw.level === 'manor-gala' ? validateManorLevel(raw) : validateBlockLevel(raw)
          host.setLevel(parsed)
          statusMsg = `已成功导入关卡：${parsed.name}（${parsed.nodes.length} 路点）`
        } catch (e) {
          statusMsg = '导入失败：' + (e as Error).message
        }
        rebuildOverlay()
        renderDock()
      }
    }

    const exitBtn = dock.querySelector<HTMLButtonElement>('#ed-exit')
    if (exitBtn) {
      exitBtn.onclick = () => {
        location.search = isManor ? '?level=manor' : '?level=block'
      }
    }
  }

  // ---- Wire Canvas Hover & Click Interceptors in Edit Mode ----
  host.world.setHoverInterceptor((ev, worldPos) => {
    const picked = pickPos(ev, worldPos)
    if (host.isPlaytesting() || !picked) {
      snapCursor.visible = false
      return
    }
    const sp = snapPos(picked)
    snapCursor.position.set(sp[0], sp[1] + 0.08, sp[2])
    snapCursor.visible = tool !== 'select'
  })

  host.world.setClickInterceptor((ev, worldPos, pickedId) => {
    if (host.isPlaytesting()) return false
    if (tool === 'select') {
      if (pickedId) {
        statusMsg = `已选中对象：${pickedId}`
        renderDock()
      }
      return false
    }
    const picked = pickPos(ev, worldPos)
    if (!picked) return true
    const sp = snapPos(picked)
    const level = structuredClone(host.getLevel())

    if (tool === 'place-blocker') {
      const id = `WALL_CUSTOM_${level.blockers.length + 1}`
      level.blockers.push({
        id,
        minX: sp[0] - 1,
        maxX: sp[0] + 1,
        minZ: sp[2] - 0.5,
        maxZ: sp[2] + 0.5,
        minY: sp[1],
        maxY: sp[1] + 2.6,
      })
      host.setLevel(level)
      statusMsg = `已放置遮挡体 ${id} @ (${sp[0]}, ${sp[1]}, ${sp[2]})`
    } else if (tool === 'place-zone') {
      const id = `Z_CUSTOM_${level.zones.length + 1}`
      level.zones.push({
        id,
        name: `自定义区域 ${level.zones.length + 1}`,
        x: sp[0],
        z: sp[2],
        w: 2.6,
        d: 2.6,
        ...(isManor
          ? {
              floor: editFloor === 2 ? 2 : Math.abs(sp[0]) <= 16 && sp[2] < 2 ? 1 : 0,
              minY: editFloor === 2 ? 3.5 : -1,
              maxY: editFloor === 2 ? 6 : 2,
            }
          : {}),
      })
      host.setLevel(level)
      statusMsg = `已放置区域 ${id} @ (${sp[0]}, ${sp[1]}, ${sp[2]})`
    } else if (tool === 'place-prop') {
      const graph = buildNavGraph(level.nodes, level.edges, level.blockers)
      const lureNode = nearestNode(graph, sp)
      const idx = (level.primitives?.length ?? 0) + 1
      const prop = instantiateTemplate(propTemplate, {
        id: `ED_${idx}`,
        pos: sp,
        lureNode,
        dir: [1, 0],
        obstacleId: edgeObstacleTag || `OBS_ED_${idx}`,
      })
      level.primitives = [...(level.primitives ?? []), prop]
      host.setLevel(level)
      statusMsg = `已放置 ${prop.name} (${prop.id}) @ (${sp[0]}, ${sp[1]}, ${sp[2]})`
    } else if (tool === 'place-slot') {
      const graph = buildNavGraph(level.nodes, level.edges, level.blockers)
      const lureNode = nearestNode(graph, sp)
      const id = `SLOT_ED_${(level.propSlots?.length ?? 0) + 1}`
      level.propSlots = [
        ...(level.propSlots ?? []),
        {
          id,
          name: `自定义道具槽 ${(level.propSlots?.length ?? 0) + 1}`,
          pos: sp,
          lureNode,
          dir: [1, 0],
          candidates: [
            { template: 'barrel', weight: 2 },
            { template: 'oil_drum', weight: 2 },
            { template: 'cryo_tank', weight: 2 },
            { template: 'flowerpot', weight: 2 },
          ],
        },
      ]
      host.setLevel(level)
      statusMsg = `已放置随机槽位 ${id} @ (${sp[0]}, ${sp[1]}, ${sp[2]})`
    } else if (tool === 'nav-node') {
      const id = `N_ED_${level.nodes.length + 1}`
      level.nodes.push({ id, pos: sp })
      host.setLevel(level)
      statusMsg = `已新增路点 ${id} @ (${sp[0]}, ${sp[1]}, ${sp[2]})（当前孤立，请用“连边/路障”连接）`
    } else if (tool === 'nav-edge') {
      const graph = buildNavGraph(level.nodes, level.edges, level.blockers)
      const clicked = nearestNode(graph, picked)
      if (!edgeFrom) {
        edgeFrom = clicked
        statusMsg = `连边起点：${clicked}，请点击终点路点`
      } else if (edgeFrom === clicked) {
        edgeFrom = ''
        statusMsg = '已取消选点'
      } else {
        const existingIdx = level.edges.findIndex(
          (e) =>
            (e.from === edgeFrom && e.to === clicked) || (e.from === clicked && e.to === edgeFrom),
        )
        if (existingIdx >= 0) {
          if (edgeObstacleTag) {
            level.edges[existingIdx].obstacleId = edgeObstacleTag
            statusMsg = `已标记路障边 ${edgeFrom} ↔ ${clicked} [${edgeObstacleTag}]`
          } else {
            level.edges.splice(existingIdx, 1)
            statusMsg = `已断开路点边 ${edgeFrom} ↔ ${clicked}`
          }
        } else {
          level.edges.push({
            from: edgeFrom,
            to: clicked,
            ...(edgeObstacleTag ? { obstacleId: edgeObstacleTag } : {}),
          })
          statusMsg = `已连接路点边 ${edgeFrom} ↔ ${clicked}${edgeObstacleTag ? ` [路障:${edgeObstacleTag}]` : ''}`
        }
        edgeFrom = ''
        host.setLevel(level)
      }
    } else if (tool === 'los-test') {
      if (!losPointA || losPointB) {
        losPointA = sp
        losPointB = null
        losResult = null
        statusMsg = `LOS 起点 (${sp[0]}, ${sp[2]})，请点击终点检测视线`
      } else {
        losPointB = sp
        const dist = Math.hypot(losPointB[0] - losPointA[0], losPointB[2] - losPointA[2])
        const clear = hasLineOfSight(losPointA, losPointB, level.blockers, 11.5)
        const clearFar = hasLineOfSight(losPointA, losPointB, level.blockers, 60)
        const reason = clear
          ? '11.5 m 内无遮挡'
          : !clearFar
            ? '被墙体/围挡遮挡'
            : '超出 11.5 m 视野半径'
        losResult = { clear, dist, reason }
        statusMsg = `LOS 检测完成：${clear ? '绿（通透）' : '红（' + reason + '）'}`
      }
    }
    rebuildOverlay()
    renderDock()
    return true
  })

  rebuildOverlay()
  renderDock()

  // Expose QA inspection for ?editor=1&qa=1 tests
  if (new URLSearchParams(location.search).has('qa')) {
    Object.assign(window, {
      inspectEditor: () => ({
        tool,
        playtesting: host.isPlaytesting(),
        issues: diagnoseBlockLevel(host.getLevel()),
        nodes: host.getLevel().nodes.length,
        edges: host.getLevel().edges.length,
        primitives: host.getLevel().primitives?.length ?? 0,
        propSlots: host.getLevel().propSlots?.length ?? 0,
        baselines: host.getLevel().baselines?.length ?? 0,
        losResult,
      }),
    })
  }

  return { rebuildOverlay, renderDock }
}
