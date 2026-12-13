import * as T from 'three'
export type Quality = { shadows: boolean; particles: boolean; shake: boolean; simple: boolean }
export const preset = (low = false): Quality => ({
  shadows: !low,
  particles: !low,
  shake: !low,
  simple: low,
})
export function effects(scene: T.Scene, x: number, z: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.NearestFilter
  const floor = new T.Mesh(
    new T.PlaneGeometry(12, 8.7),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = 0.006
  const dust = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 256)
  dust.frustumCulled = false
  const helper = new T.Object3D()
  let seed = 47
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const fragments = Array.from({ length: dust.count }, (_, i) => {
    const angle = rand() * Math.PI * 2
    const hot = i % 4 !== 0
    dust.setColorAt(i, new T.Color([0x3c485b, 0xffa422, 0xffda67, 0xffefce][i % 4]))
    return {
      dx: Math.cos(angle),
      dz: Math.sin(angle),
      rate: 1 + rand() * 2,
      size: 0.022 + rand() * 0.055,
      up: 1.8 + rand() * 4.7,
      lag: rand() * 0.17,
      hot,
    }
  })
  scene.add(floor, dust)
  let marks = false
  function stamp() {
    for (const [i, p] of fragments.entries()) {
      if (i % 2) continue
      const r = 0.71 + 0.38 * p.rate
      const px = x + p.dx * r,
        pz = z + p.dz * r
      if (pz > 2.61 || pz < -0.56 || Math.max(Math.abs(px - x), Math.abs(pz - z)) < 1.02) continue
      ctx.fillStyle = i % 5 ? '#20233393' : '#b95718ca'
      ctx.fillRect(
        (px / 12 + 0.5) * canvas.width,
        (pz / 8.7 + 0.5) * canvas.height,
        2 + p.size * 60,
        2 + p.size * 40,
      )
    }
    map.needsUpdate = true
    marks = true
  }
  function clear() {
    if (marks) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      map.needsUpdate = true
    }
    marks = false
    floor.visible = dust.visible = false
    dust.count = 0
  }
  function play(t: number, quality: Quality) {
    if (!quality.particles || t < 0) {
      clear()
      return
    }
    if (!marks) stamp()
    floor.visible = true
    dust.count = 0
    for (let i = 0; i < (quality.simple ? 36 : 160); i++) {
      const { dx, dz, rate, size, up, lag, hot } = fragments[i]
      const age = t - lag
      if (age < 0) continue
      const h = 0.12 + age * (up - 5 * age)
      if (h <= 0) continue
      const r = 0.45 + rate * age
      helper.position.set(x + dx * r, h, z + dz * r)
      helper.scale.set(size, size * (hot ? 2 : 1), size).multiplyScalar(Math.min(1, h * 4))
      helper.rotation.set(age * 5, i, age * 8)
      helper.updateMatrix()
      dust.setMatrixAt(dust.count++, helper.matrix)
    }
    dust.visible = dust.count > 0
    dust.instanceMatrix.needsUpdate = true
  }
  clear()
  return { clear, play, stats: () => ({ marks: Number(marks), particles: dust.count }) }
}
