import * as T from 'three'
import type { PrimitivePropDef, SurfaceTag } from './primitives.ts'
import type { GameDeviceRuntime, Vec3 } from './simInterface.ts'

export type PrimitiveSimView = {
  readonly last: number
  readonly primitiveDefs: readonly PrimitivePropDef[]
  readonly devices: ReadonlyMap<string, GameDeviceRuntime>
  readonly rollingProps: ReadonlyMap<string, { pos: Vec3; spin: number }>
  readonly dominoes: ReadonlyMap<string, { fallen: boolean; fallenAt: number }>
  readonly surfaces: readonly {
    id: string
    x: number
    y?: number
    z: number
    w: number
    d: number
    tags: ReadonlySet<SurfaceTag>
  }[]
  readonly noiseWaves: readonly { id: number; pos: Vec3; radius: number; tick: number; expiresAt: number }[]
}

export type DynamicPickable = {
  id: string
  obj: T.Object3D
  halo: T.Group
  ring: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  hit: T.Mesh
  state: string
}

const haloRingGeo = new T.RingGeometry(0.62, 0.86, 28)
haloRingGeo.rotateX(-Math.PI / 2)
const hitCylinderGeo = new T.CylinderGeometry(0.95, 0.95, 1.4, 12)
const surfacePlaneGeo = new T.PlaneGeometry(1, 1)
surfacePlaneGeo.rotateX(-Math.PI / 2)
const noiseRingGeo = new T.RingGeometry(0.88, 1.0, 32)
noiseRingGeo.rotateX(-Math.PI / 2)

function buildPropMesh(p: PrimitivePropDef): T.Group {
  const g = new T.Group()
  g.position.set(p.pos[0], p.pos[1], p.pos[2])

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    roughness = 0.72,
    metalness = 0.1,
  ) => {
    const m = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color, roughness, metalness }),
    )
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
    return m
  }

  if (p.kind === 'rolling') {
    // Horizontal rolling steel barrel oriented perpendicular to roll direction
    const barrel = new T.Group()
    barrel.name = 'spinner'
    const cyl = new T.Mesh(
      new T.CylinderGeometry(0.42, 0.42, 0.95, 14),
      new T.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.45, metalness: 0.35 }),
    )
    cyl.rotation.z = Math.PI / 2
    cyl.position.y = 0.44
    cyl.castShadow = true
    const band = new T.Mesh(
      new T.CylinderGeometry(0.44, 0.44, 0.16, 14),
      new T.MeshStandardMaterial({ color: 0xffc44a, roughness: 0.4 }),
    )
    band.rotation.z = Math.PI / 2
    band.position.y = 0.44
    barrel.add(cyl, band)
    if (p.rolling) {
      const ang = Math.atan2(p.rolling.dir[0], p.rolling.dir[1])
      g.rotation.y = ang
    }
    g.add(barrel)
  } else if (p.kind === 'surface') {
    const isCryo = p.surface?.tags.includes('ice')
    const isGas = p.surface?.explosive
    if (isCryo) {
      addBox(0, 0.48, 0, 0.56, 0.96, 0.56, 0x6cd8f5, 0.3, 0.45)
      addBox(0, 1.02, 0, 0.3, 0.16, 0.3, 0xd8e8f2, 0.25, 0.7)
      addBox(0, 0.52, 0, 0.6, 0.18, 0.6, 0xffffff, 0.4)
    } else if (isGas) {
      addBox(0, 0.42, 0, 0.54, 0.84, 0.54, 0xd83232, 0.4, 0.35)
      addBox(0, 0.88, 0, 0.24, 0.16, 0.24, 0xffc44a, 0.3, 0.6)
      addBox(0, 0.44, 0, 0.58, 0.14, 0.58, 0xffc44a, 0.5)
    } else {
      // Oil drum
      addBox(0, 0.45, 0, 0.62, 0.9, 0.62, 0x2d343d, 0.35, 0.45)
      addBox(0, 0.55, 0, 0.66, 0.14, 0.66, 0xf2b705, 0.5)
    }
  } else if (p.kind === 'domino') {
    // Tall heavy storage rack with crates (pivots cleanly at y=0 when toppling!)
    const rack = new T.Group()
    rack.name = 'toppler'
    for (const dx of [-0.55, 0.55]) {
      for (const dz of [-0.28, 0.28]) {
        const post = new T.Mesh(
          new T.BoxGeometry(0.1, 2.0, 0.1),
          new T.MeshStandardMaterial({ color: 0x526173, roughness: 0.6, metalness: 0.4 }),
        )
        post.position.set(dx, 1.0, dz)
        post.castShadow = true
        rack.add(post)
      }
    }
    for (const sy of [0.6, 1.25, 1.9]) {
      const shelf = new T.Mesh(
        new T.BoxGeometry(1.22, 0.08, 0.66),
        new T.MeshStandardMaterial({ color: 0xb7885a, roughness: 0.8 }),
      )
      shelf.position.set(0, sy, 0)
      shelf.castShadow = true
      rack.add(shelf)
    }
    const crate1 = new T.Mesh(
      new T.BoxGeometry(0.46, 0.44, 0.46),
      new T.MeshStandardMaterial({ color: 0xd49b54, roughness: 0.85 }),
    )
    crate1.position.set(-0.24, 1.52, 0)
    crate1.castShadow = true
    const crate2 = new T.Mesh(
      new T.BoxGeometry(0.42, 0.38, 0.42),
      new T.MeshStandardMaterial({ color: 0xc9743c, roughness: 0.85 }),
    )
    crate2.position.set(0.28, 0.84, 0)
    crate2.castShadow = true
    rack.add(crate1, crate2)
    if (p.domino) {
      const ang = Math.atan2(p.domino.fallX - p.pos[0], p.domino.fallZ - p.pos[2])
      g.rotation.y = ang
    }
    g.add(rack)
  } else {
    // Noise distraction: terracotta flowerpot with small green bush
    addBox(0, 0.24, 0, 0.44, 0.48, 0.44, 0xc7623c, 0.85)
    addBox(0, 0.5, 0, 0.52, 0.08, 0.52, 0xb55331, 0.85)
    addBox(0, 0.72, 0, 0.48, 0.4, 0.48, 0x5c9c5e, 0.9)
  }
  return g
}

export function createPrimitiveVisuals(scene: T.Scene) {
  const root = new T.Group()
  root.name = 'primitive-props-root'
  scene.add(root)

  const propMap = new Map<string, { def: PrimitivePropDef; mesh: T.Group; pickable: DynamicPickable }>()
  const surfaceMeshes = new Map<string, T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>>()
  const waveMeshes = new Map<number, T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>>()

  function clear() {
    for (const { mesh, pickable } of propMap.values()) {
      root.remove(mesh, pickable.halo)
      pickable.ring.material.dispose()
      ;(pickable.hit.material as T.Material).dispose()
      mesh.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose()
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose())
          else o.material.dispose()
        }
      })
    }
    propMap.clear()
    for (const m of surfaceMeshes.values()) {
      root.remove(m)
      m.material.dispose()
    }
    surfaceMeshes.clear()
    for (const m of waveMeshes.values()) {
      root.remove(m)
      m.material.dispose()
    }
    waveMeshes.clear()
  }

  function rebuild(sim: PrimitiveSimView): DynamicPickable[] {
    clear()
    const list: DynamicPickable[] = []
    for (const p of sim.primitiveDefs) {
      const mesh = buildPropMesh(p)
      const halo = new T.Group()
      halo.position.set(p.pos[0], p.pos[1] + 0.06, p.pos[2])

      const ringMat = new T.MeshBasicMaterial({
        color: 0xffbe3b,
        transparent: true,
        opacity: 0.82,
        side: T.DoubleSide,
        depthWrite: false,
      })
      const ring = new T.Mesh(haloRingGeo, ringMat)
      const hitMat = new T.MeshBasicMaterial({ visible: false })
      const hit = new T.Mesh(hitCylinderGeo, hitMat)
      hit.position.y = 0.6
      halo.add(ring, hit)

      root.add(mesh, halo)
      const pickable: DynamicPickable = { id: p.id, obj: mesh, halo, ring, hit, state: '就绪' }
      propMap.set(p.id, { def: p, mesh, pickable })
      list.push(pickable)
    }
    return list
  }

  function sync(sim: PrimitiveSimView, now: number) {
    const t = Math.max(0, sim.last)
    // 1. Sync prop transforms (rolling, fallen domino, broken pot)
    for (const [id, entry] of propMap) {
      const { def, mesh, pickable } = entry
      const rt = sim.devices.get(id)
      if (def.kind === 'rolling') {
        const r = sim.rollingProps.get(id)
        if (r) {
          mesh.position.set(r.pos[0], r.pos[1], r.pos[2])
          pickable.halo.position.set(r.pos[0], r.pos[1] + 0.06, r.pos[2])
          const spinner = mesh.getObjectByName('spinner')
          if (spinner) spinner.rotation.x = r.spin
        }
      } else if (def.kind === 'domino') {
        const dom = sim.dominoes.get(id)
        const toppler = mesh.getObjectByName('toppler')
        if (dom && toppler) {
          if (dom.fallen) {
            const p = Math.min(1, (t - dom.fallenAt) / 14)
            toppler.rotation.x = p * (Math.PI / 2 - 0.08)
          } else {
            toppler.rotation.x = 0
          }
        }
      } else if (def.kind === 'noise') {
        mesh.scale.setScalar(rt?.used ? 0.35 : 1)
        mesh.position.y = rt?.used ? -0.05 : def.pos[1]
      } else if (def.kind === 'surface') {
        if (rt?.used && def.surface?.explosive) mesh.visible = false
        else {
          mesh.visible = true
          mesh.rotation.z = rt?.used ? 1.35 : 0
        }
      }
    }

    // 2. Sync dynamic surface patches (oil, fire, ice, wet/sprinkler)
    const activeIds = new Set(sim.surfaces.map((s) => s.id))
    for (const [id, m] of surfaceMeshes) {
      if (!activeIds.has(id)) {
        root.remove(m)
        m.material.dispose()
        surfaceMeshes.delete(id)
      }
    }
    for (const patch of sim.surfaces) {
      let m = surfaceMeshes.get(patch.id)
      if (!m) {
        m = new T.Mesh(
          surfacePlaneGeo,
          new T.MeshBasicMaterial({
            color: 0x22262e,
            transparent: true,
            opacity: 0.72,
            depthWrite: false,
          }),
        )
        root.add(m)
        surfaceMeshes.set(patch.id, m)
      }
      m.position.set(patch.x, (patch.y ?? 0) + 0.036, patch.z)
      m.scale.set(patch.w, 1, patch.d)
      if (patch.tags.has('fire')) {
        const flicker = 0.65 + 0.15 * Math.sin(now * 0.01)
        m.material.color.setHex(0xff5a22)
        m.material.opacity = flicker
      } else if (patch.tags.has('wet') && patch.tags.has('electric')) {
        m.material.color.setHex(0x6eeeff)
        m.material.opacity = 0.78
      } else if (patch.tags.has('wet')) {
        m.material.color.setHex(0x38b6e8)
        m.material.opacity = 0.58
      } else if (patch.tags.has('ice')) {
        m.material.color.setHex(0x9eeeff)
        m.material.opacity = 0.72
      } else {
        // Oil sheen
        m.material.color.setHex(0x1f252e)
        m.material.opacity = 0.76
      }
    }

    // 3. Sync expanding sound-wave rings for noise distractions
    const waveIds = new Set(sim.noiseWaves.map((w) => w.id))
    for (const [id, m] of waveMeshes) {
      if (!waveIds.has(id)) {
        root.remove(m)
        m.material.dispose()
        waveMeshes.delete(id)
      }
    }
    for (const w of sim.noiseWaves) {
      let m = waveMeshes.get(w.id)
      if (!m) {
        m = new T.Mesh(
          noiseRingGeo,
          new T.MeshBasicMaterial({
            color: 0xffd166,
            transparent: true,
            opacity: 0.8,
            side: T.DoubleSide,
            depthWrite: false,
          }),
        )
        root.add(m)
        waveMeshes.set(w.id, m)
      }
      const ratio = Math.min(1, Math.max(0.05, (t - w.tick) / Math.max(1, w.expiresAt - w.tick)))
      const rad = ratio * w.radius
      m.position.set(w.pos[0], w.pos[1] + 0.08, w.pos[2])
      m.scale.set(rad, 1, rad)
      m.material.opacity = (1 - ratio) * 0.75
    }
  }

  return { rebuild, sync, clear }
}
