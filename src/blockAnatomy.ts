import * as T from 'three'
import type { Figure } from './rig.ts'
import type { DeathType } from './simInterface.ts'

const cube = new T.BoxGeometry()
const tissue = new T.MeshStandardMaterial({ roughness: 0.31 })
const bone = 0xffefc2
const red = 0xbc1029
const pink = 0xff6879
type Block = [number, number, number, number, number, number, number]
const helper = new T.Object3D()
const color = new T.Color()

function blocks(parent: T.Object3D, list: Block[], mat: T.Material = tissue) {
  const mesh = new T.InstancedMesh(cube, mat, list.length)
  list.forEach(([x, y, z, w, h, d, c], i) => {
    helper.scale.set(w, h, d)
    helper.position.set(x, y, z)
    helper.rotation.set(0, 0, 0)
    helper.updateMatrix()
    mesh.setMatrixAt(i, helper.matrix)
    mesh.setColorAt(i, color.setHex(c))
  })
  parent.add(mesh)
  return mesh
}

export function cutFaces(fig: Figure, type: DeathType) {
  const meshes: T.InstancedMesh[] = []
  if (type === 'decapitate') {
    meshes.push(
      blocks(fig.nodes[1], [
        [0, 0.407, 0, 0.33, 0.092, 0.27, 0x780b22],
        [0, 0.459, 0, 0.24, 0.036, 0.21, red],
        [0, 0.48, -0.055, 0.083, 0.102, 0.083, bone],
        [0, 0.5, -0.055, 0.115, 0.027, 0.062, bone],
        [0, 0.48, 0.054, 0.065, 0.052, 0.064, pink],
        [0, 0.507, 0.054, 0.04, 0.006, 0.04, 0x400819],
        ...[-1, 1].flatMap((s): Block[] => [
          [s * 0.137, 0.451, 0, 0.042, 0.057, 0.197, 0x900922],
          [0, 0.45, s * 0.115, 0.238, 0.052, 0.031, 0x900922],
          [s * 0.088, 0.477, 0.037, 0.044, 0.065, 0.044, red],
          [s * 0.088, 0.511, 0.037, 0.023, 0.006, 0.023, 0x450515],
        ]),
      ]),
      blocks(fig.nodes[2], [
        [0, -0.015, 0, 0.295, 0.06, 0.25, red],
        [0, -0.06, 0, 0.09, 0.055, 0.09, bone],
      ]),
    )
  }
  if (type === 'bisect') {
    for (const top of [false, true]) {
      const dir = top ? -1 : 1
      const y = top ? 0 : 0.1
      const list: Block[] = [
        [0, y + dir * 0.023, 0, 0.49, 0.065, 0.36, 0x68081c],
        [0, y + dir * 0.064, 0, 0.42, 0.046, 0.32, red],
        [0, y + dir * 0.11, -0.07, 0.084, 0.14, 0.087, bone],
        [0, y + dir * 0.15, -0.07, 0.115, 0.032, 0.108, 0xffdbad],
      ]
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++)
          list.push([
            side * (0.082 + i * 0.05),
            y + dir * (0.078 + 0.02 * i),
            -0.065,
            0.04,
            0.065,
            0.12,
            bone,
          ])
      }
      list.push(
        [-0.107, y + dir * 0.118, 0.076, 0.186, 0.091, 0.145, 0x690e21],
        [-0.058, y + dir * 0.151, 0.081, 0.105, 0.062, 0.119, 0x801631],
      )
      for (let i = 0; i < 4; i++) {
        const z = 0.024 + i * 0.05
        list.push(
          [0.087, y + dir * 0.118, z, 0.16, 0.068, 0.044, pink],
          [i % 2 ? 0.01 : 0.165, y + dir * 0.133, z + 0.016, 0.048, 0.075, 0.061, 0xff93a0],
        )
      }
      meshes.push(blocks(fig.nodes[top ? 1 : 0], list))
    }
  }
  if (type === 'explode') {
    function cap(i: number, y: number, dir: number, w: number, d: number) {
      meshes.push(
        blocks(fig.nodes[i], [
          [0, y, 0, w, 0.061, d, 0x700a20],
          [0, y + dir * 0.04, 0, w * 0.88, 0.046, d * 0.83, red],
          [0, y + dir * 0.081, -d * 0.13, 0.063, 0.087, 0.068, bone],
          [w * 0.26, y + dir * 0.063, d * 0.22, w * 0.26, 0.044, d * 0.24, pink],
        ]),
      )
    }
    cap(1, 0.416, 1, 0.32, 0.26)
    cap(1, 0, -1, 0.48, 0.31)
    cap(0, 0.1, 1, 0.47, 0.3)
    cap(2, 0, -1, 0.28, 0.25)
    for (const i of [3, 5]) cap(i, 0.05, 1, 0.15, 0.19)
    for (const i of [7, 8]) cap(i, 0, 1, 0.19, 0.19)
  }
  if (type === 'fall_smash') {
    const skull: Block[] = [
      [0, 0.01, -0.035, 0.106, 0.155, 0.1, bone],
      [0, 0.086, 0, 0.38, 0.119, 0.34, 0x770b25],
      [-0.052, 0.046, 0.165, 0.234, 0.074, 0.081, bone],
      [0.122, 0.085, 0.146, 0.082, 0.056, 0.093, bone],
      [0, 0.159, 0, 0.345, 0.118, 0.278, red],
    ]
    for (const s of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const h = 0.086 + ((j + s + 2) % 3) * 0.047
        skull.push(
          [s * 0.188, 0.111 + h / 2, j * 0.078 - 0.127, 0.05, h, 0.069, bone],
          [s * 0.086, 0.2 + h * 0.27, j * 0.074 - 0.115, 0.148, 0.114, 0.072, j % 2 ? pink : 0xe14562],
        )
      }
    }
    meshes.push(blocks(fig.nodes[2], skull))
  }
  if (type === 'pipe_crush') {
    const chestEdge: Block[] = [
      [0, 0.02, 0, 0.52, 0.08, 0.36, 0x6d091e],
      [0, 0.06, 0.04, 0.44, 0.05, 0.3, red],
      [0, 0.03, -0.05, 0.09, 0.11, 0.09, bone],
    ]
    for (const side of [-1, 1]) {
      chestEdge.push(
        [side * 0.14, 0.05, 0.02, 0.05, 0.08, 0.11, bone],
        [side * 0.21, 0.01, -0.02, 0.12, 0.06, 0.14, pink],
      )
    }
    const crushedLower: Block[] = [
      [0, 0.04, 0, 0.64, 0.22, 0.42, 0x7b0a20],
      [-0.18, -0.14, 0, 0.32, 0.36, 0.32, red],
      [0.18, -0.14, 0, 0.32, 0.36, 0.32, red],
      [0.08, -0.05, -0.08, 0.12, 0.16, 0.12, bone],
      [-0.14, -0.22, -0.06, 0.1, 0.18, 0.1, bone],
      [0, -0.08, 0.08, 0.48, 0.24, 0.24, pink],
    ]
    meshes.push(blocks(fig.nodes[1], chestEdge), blocks(fig.nodes[0], crushedLower))
  }
  return () =>
    meshes.forEach((m) => {
      m.removeFromParent()
      m.dispose()
    })
}

export function gutLink(scene: T.Scene, index: number) {
  return blocks(scene, [
    [0, 0, 0, 0.189, 0.098, 0.098, index % 2 ? 0xda2444 : pink],
    [0, 0.008, 0, 0.09, 0.108, 0.105, index % 2 ? pink : 0xff9b93],
  ])
}

// Measure the burn front from the starting floor, including on the balcony.
export function electricLayer(fig: Figure) {
  const original = fig.nodes.map((n) => n.material)
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  const clock = { value: 0 }
  const strobeSilhouette = { value: 0 }
  const floor = { value: fig.group.getWorldPosition(new T.Vector3()).y }
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.burnTime = clock
    shader.uniforms.strobeSilhouette = strobeSilhouette
    shader.uniforms.burnFloor = floor
    shader.vertexShader =
      'varying float heightM;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nheightM=(modelMatrix*vec4(position,1.)).y;',
      )
    shader.fragmentShader =
      'varying float heightM; uniform float burnTime, burnFloor; uniform float strobeSilhouette;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float level=floor((heightM-burnFloor)*22.)/22.;
      float edge=(burnTime-.55)*2.15 - level;
      float carbon=max(smoothstep(-.06,.03,edge), smoothstep(1.24,1.45,burnTime));
      outgoingLight=mix(outgoingLight,vec3(.006,.004,.006)+diffuseColor.rgb*.017,carbon);
      float embers=pow(max(0.,sin(level*93.+diffuseColor.r*41.+burnTime*3.)),12.)*carbon;
      outgoingLight+=vec3(1.,.145,.009)*((1.-smoothstep(.016,.115,abs(edge)))+
        .45*embers*(1.-smoothstep(1.5,4.5,burnTime)))*smoothstep(.55,.67,burnTime);
      outgoingLight=mix(outgoingLight,vec3(.003,.009,.022),strobeSilhouette);
      #include <opaque_fragment>`,
      )
  }
  fig.nodes.forEach((n) => (n.material = skin))
  const bright = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false })
  const bones: T.InstancedMesh[] = []
  function attach(i: number, list: Block[]) {
    const m = blocks(fig.nodes[i], list, bright)
    m.renderOrder = 9
    bones.push(m)
  }
  const white = 0xecffff
  attach(0, [[0, 0.03, 0, 0.37, 0.082, 0.12, white]])
  attach(1, [
    [0, 0.185, 0, 0.058, 0.44, 0.062, white],
    ...[0.12, 0.208, 0.3].map((y, i): Block => [0, y, 0, 0.27 + i * 0.047, 0.038, 0.116, white]),
  ])
  attach(2, [
    [0, 0.307, 0, 0.321, 0.15, 0.25, white],
    [0, 0.145, 0, 0.207, 0.062, 0.18, white],
    ...[-0.13, 0, 0.13].map((x): Block => [x, 0.211, 0, 0.05, 0.103, 0.217, white]),
  ])
  for (let i = 3; i < 9; i++) {
    const length = i >= 7 ? 0.44 : 0.194
    attach(i, [
      [0, -length / 2, 0, 0.057, length, 0.058, white],
      [0, -length, 0, 0.089, 0.068, 0.091, white],
    ])
  }
  const core = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0xbaffff })
  const glow = new T.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    color: 0x167bff,
  })
  const arcs = [core, glow].map((mat) => {
    const m = new T.InstancedMesh(cube, mat, 48)
    m.frustumCulled = false
    fig.group.add(m)
    return m
  })
  const a = new T.Vector3(),
    b = new T.Vector3(),
    d = new T.Vector3(),
    up = new T.Vector3(0, 1, 0)
  return {
    update(time: number, simple: boolean) {
      clock.value = time
      const env = T.MathUtils.smoothstep(time, 0, 0.24) * (1 - T.MathUtils.smoothstep(time, 0.78, 1.28))
      const spasm = time >= 0.04 && time < 1.24
      const strobeOn = Math.floor(time * 24) % 2 === 0
      strobeSilhouette.value = Number(!simple && spasm && strobeOn)
      bright.opacity = simple ? env : strobeSilhouette.value
      core.opacity = simple ? env : spasm ? (strobeOn ? 1 : 0.14) : 0
      glow.opacity = simple ? env * 0.63 : core.opacity
      for (const mesh of bones) mesh.visible = bright.opacity > 0
      for (const mesh of arcs) mesh.visible = core.opacity > 0
      if (!core.opacity) return
      let k = 0
      for (let j = 0; j < (simple ? 3 : 6); j++) {
        const phi = (j * Math.PI) / 3 + time * 1.9
        a.set(0.8 * Math.sin(phi), 0.07, 0.8 * Math.cos(phi))
        for (let i = 1; i <= 8; i++) {
          const r = i === 8 ? 0.15 : 0.47 + 0.16 * Math.sin(8 * i + 13 * j + 14 * time)
          const angle = phi + 0.19 * Math.sin(i * 5 + j + 11 * time)
          b.set(r * Math.sin(angle), i * 0.203, r * Math.cos(angle))
          d.subVectors(b, a)
          const len = d.length()
          helper.position.lerpVectors(a, b, 0.5)
          helper.quaternion.setFromUnitVectors(up, d.normalize())
          for (let m = 0; m < 2; m++) {
            const w = m ? 0.084 : 0.021
            helper.scale.set(w, len + 0.018, w)
            helper.updateMatrix()
            arcs[m].setMatrixAt(k, helper.matrix)
          }
          k++
          a.copy(b)
        }
      }
      for (const arc of arcs) {
        arc.count = k
        arc.instanceMatrix.needsUpdate = true
      }
    },
    free() {
      fig.nodes.forEach((n, i) => (n.material = original[i]))
      for (const mesh of [...bones, ...arcs]) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      for (const mat of [skin, bright, core, glow]) mat.dispose()
    },
  }
}
