import * as T from 'three'
import { figure, type prototype } from './rig.ts'

// Three independent flows on the two sidewalks and the road. The lane
// offset follows a preset branch; no navigation query or puzzle event.
export function crowd(
  scene: T.Scene,
  worker: ReturnType<typeof prototype>,
  walker: ReturnType<typeof prototype>,
) {
  const root = new T.Group()
  root.visible = false
  scene.add(root)
  function batch(model: typeof worker, count: number) {
    const actors = Array.from({ length: count }, () => figure(model))
    const batches = model.map(({ geo, mats }) => {
      const b = new T.InstancedMesh(geo, mats, count)
      b.frustumCulled = false
      b.castShadow = b.receiveShadow = true
      root.add(b)
      return b
    })
    function upload() {
      for (const [i, a] of actors.entries()) {
        a.group.updateMatrixWorld()
        a.nodes.forEach((part, j) => batches[j].setMatrixAt(i, part.matrixWorld))
      }
      batches.forEach((b) => (b.instanceMatrix.needsUpdate = true))
    }
    return { actors, upload }
  }
  const red = batch(worker, 3),
    blue = batch(walker, 10)
  const people = [...red.actors, ...blue.actors]
  let pathMs = 0,
    changes = 0
  function upload() {
    red.upload()
    blue.upload()
  }
  function update(t: number, branch: boolean) {
    const start = performance.now()
    changes = 0
    for (let i = 0; i < 13; i++) {
      const lane = i % 3,
        count = lane === 0 ? 5 : 4
      const direction = lane === 1 ? -1 : 1
      const progress = (t / 480 + Math.floor(i / 3) / count + lane * 0.12) % 1
      const x = direction * (progress * 11.4 - 5.7)
      const turn = branch && x > -3 && x < 3
      const offset = turn ? (1 + Math.cos((x * Math.PI) / 3)) * 0.22 : 0
      const slope = turn ? ((-Math.sin((x * Math.PI) / 3) * Math.PI) / 3) * 0.22 : 0
      if (turn) changes++
      const ground = lane === 2 ? -0.1 : 0
      const z = [0.54, 1.53, 3.47][lane] + offset
      people[i].pose(x, ground, z, Math.atan2(direction, direction * slope), t * 0.165 + i, true)
    }
    pathMs += performance.now() - start
  }
  return {
    root,
    update,
    upload,
    beginFrame() {
      pathMs = 0
    },
    stats: () => ({ pathMs, branchActors: changes }),
  }
}
