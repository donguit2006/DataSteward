import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { buildBlocks, COPIES, DAY_16, DAY_21, DAY_26, DAY_30, random, SIDE, towerAt } from './blocks'
import { ORDERS, PAID, REPORTED, REVENUE } from './facts'

/*
  Cảnh 3D ở đầu trang giới thiệu. Đọc theo thứ tự:
    1. `state`: vài con số từ 0 đến 1 mô tả cảnh đang ở đâu.
    2. `timeline`: cuộn trang làm các con số đó thay đổi.
    3. `layout`: đọc các con số rồi đặt gần 8.000 khối vào đúng chỗ.
  Vòng vẽ chỉ chạy khi có thứ đang chuyển động.
*/

gsap.registerPlugin(ScrollTrigger, SplitText)

const money = (value: number) => Math.round(value).toLocaleString('vi-VN')
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x))
const lerp = (from: number, to: number, k: number) => from + (to - from) * k
const smooth = (x: number) => {
  const k = clamp(x)
  return k * k * (3 - 2 * k)
}
const settle = (x: number) => 1 - (1 - clamp(x)) ** 4
/** Cho từng khối đi sau nhau một chút: `value` là tiến độ chung, `order` là thứ tự của khối (0 đến 1). */
const stagger = (value: number, order: number, spread = 0.5) => smooth(value * (1 + spread) - order * spread)

/** Mỗi cảnh hiện chữ trong khoảng nào của kịch bản. */
const ACTS = [
  [0, 8],
  [17, 51],
  [54, 81],
  [87, 105],
  [111, 132],
  [138, 159],
  [165, 186],
  [196, 216],
]
/** Điểm dừng của từng cảnh khi người xem tắt chuyển động trong hệ điều hành. */
const RESTS = [0, 48.5, 76, 100, 128, 155, 182, 216]

/** Màn hình hẹp hoặc dựng đứng: chữ ở trên, hình ở dưới. Phải khớp với @media trong landing.css. */
const SMALL = '(max-width: 860px), (max-aspect-ratio: 1/1)'

/** Góc máy của từng cảnh: vị trí máy, điểm nhìn, độ lệch sang phải và lên trên, hệ số lùi xa. */
type Shot = [number, number, number, number, number, number, number, number, number]
const closeUp = (x: number): Shot => [x - 15, 15.5, 41, x, 3.7, 0, 0.2, 0, 1]
const closeUpSmall = (z: number): Shot => [-19, 17.5, z + 42, -5.6, 3.2, z, 0, 0.19, 1.3]
const SHOTS: { wide: Shot[]; small: Shot[] } = {
  wide: [
    [-40, 48, 84, 0, 2, 2, 0.255, 0, 1],
    [-12, 21, 50, 10.2, 3.6, 0, 0.2, 0, 1],
    [-40, 48, 84, 0, 2, 2, 0.255, 0, 1],
    [-9, 17, 60, 0, 4.4, 0, 0, 0.1, 1.06],
    closeUp(-14.5),
    closeUp(0),
    closeUp(14.5),
    [-40, 48, 84, 0, 2, 2, 0.255, 0, 1],
  ],
  small: [
    [-40, 48, 84, 0, 2, 2, 0, 0.275, 1.72],
    [-12, 21, 50, 10.2, 3.6, 0, 0, 0.2, 1.55],
    [-40, 48, 84, 0, 2, 2, 0, 0.24, 1.72],
    [-10, 50, 56, 0, 2, 0, 0, 0.135, 1.74],
    closeUpSmall(-16),
    closeUpSmall(0),
    closeUpSmall(16),
    [-40, 48, 84, 0, 2, 2, 0, 0.24, 1.72],
  ],
}

/** Dựng cảnh trong `root`. Trả về hàm dọn dẹp để gọi khi rời trang. */
export function startStage(root: HTMLElement): () => void {
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const view = find('.story-view')
  const sum = find('.story-sum')
  const copies = [...root.querySelectorAll<HTMLElement>('.story-copy')]
  const tags = [...root.querySelectorAll<HTMLElement>('.story-tag')]
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

  // ---------- khung vẽ, ánh sáng, mặt nền ----------
  const canvas = document.createElement('canvas')
  // Trình duyệt không có WebGL thì dòng này báo lỗi, và trang chuyển sang bản không có 3D.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  canvas.className = 'story-canvas'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute(
    'aria-label',
    'Tháng 10 dựng bằng khối, mỗi khối là một đơn hàng. Cột ngày 16 cao gấp đôi vì 257 đơn bị nạp hai lần.',
  )
  view.prepend(canvas)
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.VSMShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.localClippingEnabled = true

  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()

  const scene = new THREE.Scene()
  const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.05)
  scene.environment = environment.texture
  scene.environmentIntensity = 0.34
  scene.background = skyTexture(token('--sky'), token('--sky-low'))
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 400)

  const sun = new THREE.DirectionalLight('#ffffff', 3.1)
  sun.position.set(-34, 62, -44)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 10, far: 180 })
  sun.shadow.radius = 7
  sun.shadow.blurSamples = 16
  sun.shadow.bias = -0.0004
  sun.shadow.intensity = 0.55 // bóng tháp này đổ lên tháp kia nhạt thôi
  const fill = new THREE.DirectionalLight('#ffffff', 0.7)
  fill.position.set(-50, 30, 60)
  const around = new THREE.HemisphereLight('#ffffff', '#7d78d6', 1.1) // mặt khuất nắng ngả tím
  around.color.lerp(new THREE.Color(token('--sky-low')), 0.45)
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    new THREE.ShadowMaterial({ color: '#2b4c9c', opacity: 0.8 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(sun, fill, around, floor)

  // ---------- khối ----------
  const blocks = buildBlocks()
  const ground = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02)] // phần chìm dưới đất thì không vẽ
  const solidMaterial = new THREE.MeshPhysicalMaterial({
    roughness: 0.45,
    clearcoat: 0.45,
    clearcoatRoughness: 0.35,
    clippingPlanes: ground,
    clipShadows: true,
  })
  // Trong mờ và không ghi độ sâu: các lớp chồng màu lên nhau nên lõi đậm, mép nhìn xuyên qua được.
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: token('--wrong'),
    emissive: token('--wrong'),
    emissiveIntensity: 0.24,
    roughness: 0.2,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    clippingPlanes: ground,
    clipShadows: true,
  })
  const frameMaterial = new THREE.MeshStandardMaterial({
    color: token('--wrong'),
    emissive: token('--wrong'),
    emissiveIntensity: 0.3,
    roughness: 0.5,
    clippingPlanes: ground,
    clipShadows: true,
  })
  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const solidMesh = addMesh(new RoundedBoxGeometry(0.95, 0.95, 0.95, 1, 0.16), solidMaterial, blocks.solid.length)
  const glassMesh = addMesh(new RoundedBoxGeometry(0.95, 0.95, 0.95, 2, 0.17), glassMaterial, blocks.ghosts)
  glassMesh.receiveShadow = false
  const frameMesh = addMesh(hollowCube(0.93, 0.09), frameMaterial, blocks.frames)
  paintSolidBlocks()

  // Mặt phẳng quét từng lớp khi so hai lần nạp, và khung cho thấy cỡ thật của ngày 26.
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(20.6, 8.2), beamMaterial)
  beam.rotation.x = -Math.PI / 2
  const outlineMaterial = new THREE.LineBasicMaterial({ color: token('--ink'), transparent: true, opacity: 0 })
  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(SIDE, 6.3, SIDE)),
    outlineMaterial,
  )
  scene.add(beam, outline)

  // Hộp vô hình bao quanh mỗi tháp, để biết chuột đang chỉ vào ngày nào.
  const hitBoxes = ORDERS.map((rows, day) => {
    const height = Math.ceil(rows / (SIDE * SIDE))
    const box = new THREE.Mesh(new THREE.BoxGeometry(SIDE + 0.6, height, SIDE + 0.6))
    box.position.set(towerAt(day)[0], height / 2, towerAt(day)[1])
    box.updateMatrixWorld()
    box.userData.day = day
    return box
  })

  // ---------- trạng thái của cảnh ----------
  const state = {
    camera: 0, // số thứ tự góc máy, 1.5 là nằm giữa góc 1 và góc 2
    sink: 0, // các ngày khác chìm xuống, chỉ còn ngày 16
    split: 0, // bản trùng tách ra đứng cạnh bản gốc
    scan: 0, // mặt phẳng quét so từng lớp
    leave: 0, // bản trùng bay đi
    paid: 0, // con số doanh thu tụt về đúng
    sink2: 0, // mọi ngày chìm xuống, trừ ba ngày hỏng còn lại
    line: 0, // ba ngày đó đứng thành hàng
    lost: 0, // ngày 21: khối mất món hàng hóa thành kính
    tiny: 0, // ngày 26: khối nhỏ đi
    empty: 0, // ngày 30: khối rỗng ruột
    hide21: 0, // cất từng tháp đi khi máy quay tới tháp khác
    hide26: 0,
    hide30: 0,
  }
  const SPOTS: Record<number, { at: number; hide: 'hide21' | 'hide26' | 'hide30' }> = {
    [DAY_21]: { at: -1, hide: 'hide21' },
    [DAY_26]: { at: 0, hide: 'hide26' },
    [DAY_30]: { at: 1, hide: 'hide30' },
  }
  const pointer = { turn: 0, tilt: 0, x: 0, z: 0, wave: 0 }
  const target = { ...pointer }
  let clock = calm ? 99 : 0 // số giây từ lúc mở trang, dùng cho phần xây tháp
  let act = 0
  let hovered = -1
  let small = false
  let size: [number, number] = [1, 1]

  const spotOf = (day: number) => {
    const { at } = SPOTS[day]
    return small ? [-5.6, at * 16] : [at * 14.5, 0]
  }

  function put(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, scale: number) {
    const array = mesh.instanceMatrix.array
    const offset = index * 16
    array[offset] = array[offset + 5] = array[offset + 10] = scale
    array[offset + 12] = x
    array[offset + 13] = y
    array[offset + 14] = z
    array[offset + 15] = 1
  }

  function layout() {
    // Rê chuột: các khối quanh con trỏ dâng lên như mặt nước.
    const wave = (x: number, z: number) =>
      pointer.wave * 1.5 * Math.exp(-((x - pointer.x) ** 2 + (z - pointer.z) ** 2) / 46)

    blocks.solid.forEach((block, index) => {
      const landed = settle((clock - block.drop) / 0.85)
      const spot = SPOTS[block.day]
      let x = block.cx + block.x
      let y = block.y + (1 - landed) * (26 + block.random * 16) + wave(block.cx + block.x, block.cz + block.z)
      let z = block.cz + block.z
      let scale = landed > 0 ? Math.min(1, landed * 3) : 0
      if (block.day !== DAY_16) y -= stagger(state.sink, block.wait) * 10

      if (!spot) {
        y -= stagger(state.sink2, block.wait) * 10
      } else {
        const [toX, toZ] = spotOf(block.day)
        const moved = stagger(state.line, block.random, 0.35)
        x = lerp(x, toX + block.x, moved)
        z = lerp(z, toZ + block.z, moved)
        y += Math.sin(moved * Math.PI) * 9
        if (block.day === DAY_26) {
          // Cạnh còn 1/10 thì thể tích còn đúng 1/1.000.
          const shrink = lerp(1, 0.1, stagger(state.tiny, 1 - block.y / 7, 0.5))
          x = lerp(toX, x, shrink)
          z = lerp(toZ, z, shrink)
          y *= shrink
          scale *= shrink
        }
        y -= stagger(state[spot.hide], block.random * 0.7) * 10
        if (block.ghost !== undefined) {
          const broken =
            block.day === DAY_21 ? stagger(state.lost, block.random) : smooth(stagger(state.tiny, 1 - block.y / 7) * 2)
          put(glassMesh, block.ghost, x, y, z, scale * broken)
          scale *= 1 - broken
        }
        if (block.frame !== undefined) {
          const broken = stagger(state.empty, block.y / 8, 0.7)
          put(frameMesh, block.frame, x, y, z, scale * broken)
          scale *= 1 - broken
        }
      }
      put(solidMesh, index, x, y, z, scale)
    })

    blocks.copies.forEach((block, index) => {
      const landed = settle((clock - block.drop) / 0.85)
      const leave = smooth(state.leave * 1.5 - block.random * 0.5)
      const moved = stagger(state.split, block.random, 0.3)
      let x = block.cx + lerp(block.x, block.target[0] + 11, moved)
      let z = block.cz + lerp(block.z, block.target[2], moved)
      let y = lerp(block.y, block.target[1], moved) + Math.sin(moved * Math.PI) * 5
      y += (1 - moved) * wave(x, z) + leave * leave * (26 + block.random * 34) + leave * 3 + (1 - landed) * 34
      x += Math.cos(block.angle) * leave * 15
      z += Math.sin(block.angle) * leave * 15
      put(glassMesh, index, x, y, z, (landed > 0 ? Math.min(1, landed * 3) : 0) * (1 - leave))
    })

    solidMesh.count = clock < 3.6 ? blocks.solid.length : blocks.visible
    for (const mesh of [solidMesh, glassMesh, frameMesh]) mesh.instanceMatrix.needsUpdate = true

    const { scan } = state
    beam.visible = scan > 0.001 && scan < 0.999
    beam.position.set(towerAt(DAY_16)[0] + 5.5, lerp(8.6, 0.1, scan), 0)
    beamMaterial.opacity = 0.62 * Math.min(1, scan * 8, (1 - scan) * 8)
    const [x, z] = spotOf(DAY_26)
    outline.position.set(x, 3.15, z)
    outlineMaterial.opacity = state.tiny * (1 - state.hide26) * 0.6
    outline.visible = outlineMaterial.opacity > 0.01
    renderer.shadowMap.needsUpdate = true
  }

  const position = new THREE.Vector3()
  const look = new THREE.Vector3()
  function placeCamera() {
    const [width, height] = size
    const list = small ? SHOTS.small : SHOTS.wide
    const from = Math.min(list.length - 2, Math.floor(state.camera))
    const shot = list[from].map((value, k) => lerp(value, list[from + 1][k], state.camera - from))
    look.set(shot[3], shot[4], shot[5])
    // Góc máy cho màn hình hẹp chỉnh ở chiều cao 812. Màn hình thấp hơn thì chữ chiếm gần nửa,
    // nên lùi máy ra xa và hạ hình xuống cho vừa chỗ còn lại.
    const squeeze = small ? clamp(812 / height, 1, 1.4) - 1 : 0
    const away = small ? shot[8] * (1 + 0.8 * squeeze) : shot[8] * clamp(1.98 / (width / height), 1, 1.9)
    position
      .set(shot[0], shot[1], shot[2])
      .sub(look)
      .multiplyScalar(away)
      .applyAxisAngle(THREE.Object3D.DEFAULT_UP, -pointer.turn * 0.08)
      .add(look)
    position.y += pointer.tilt * 4
    camera.position.copy(position)
    camera.lookAt(look)
    camera.aspect = width / height
    camera.setViewOffset(width, height, -width * shot[6], -height * (shot[7] + 0.22 * squeeze), width, height)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  // ---------- nhãn kính gắn vào điểm trong cảnh ----------
  const anchor = new THREE.Vector3()
  type Place = 'above' | 'right' | 'below'
  function pin(index: number, at: [number, number, number] | null, title = '', note = '', side: Place = 'above') {
    const tag = tags[index]
    tag.classList.toggle('on', at !== null)
    if (!at) return
    const [heading, detail] = tag.children
    if (heading.textContent !== title) heading.textContent = title
    if (detail.textContent !== note) detail.textContent = note
    const [width, height] = size
    anchor.set(...at).project(camera)
    const left = ((anchor.x + 1) / 2) * width - (side === 'right' ? 0 : tag.offsetWidth / 2)
    const top = ((1 - anchor.y) / 2) * height - tag.offsetHeight * { above: 1, right: 0.5, below: 0 }[side]
    // Chữ nằm ngay trên hình thì nhãn không được leo lên đè chữ.
    const copy = copies[act]
    const highest = small && copy ? copy.offsetTop + copy.offsetHeight + 8 : 84
    tag.style.transform = `translate(${clamp(left, 12, width - tag.offsetWidth - 12)}px, ${Math.max(highest, top)}px)`
  }

  function placeTags() {
    const used = [false, false, false]
    const show = (index: number, ...rest: [[number, number, number], string, string, Place?]) => {
      used[index] = true
      pin(index, ...rest)
    }
    const [x16, z16] = towerAt(DAY_16)
    const [x21, z21] = spotOf(DAY_21)
    const [x26, z26] = spotOf(DAY_26)
    const [x30, z30] = spotOf(DAY_30)

    if (act === 1 && state.split > 0.95) {
      const level = lerp(8.6, 0.1, state.scan)
      const same = blocks.copies.filter((block) => block.target[1] > level).length
      show(0, [x16, 9.6, z16], 'Lần nạp 78', '257 dòng')
      show(1, [x16 + 11, 9.6, z16], 'Lần nạp 81', `${same}/257 đơn trùng`)
    } else if (act === 3 && state.line > 0.9) {
      const days = [
        [x21, z21, 'Ngày 21/10', 'Doanh thu 221 triệu'],
        [x26, z26, 'Ngày 26/10', 'Doanh thu 486 triệu'],
        [x30, z30, 'Ngày 30/10', 'Doanh thu 624 triệu'],
      ] as const
      days.forEach(([x, z, title, note], index) =>
        small
          ? show(index, [x + 4.8, 2.6, z + 2], title, note, 'right')
          : show(index, [x + 0.6, 0, z + 6], title, note, 'below'),
      )
    } else if (act === 4 && state.lost > 0.5) {
      show(0, [x21, 9.6, z21], '103 đơn còn món hàng', '153 đơn trống')
    } else if (act === 5 && state.tiny > 0.6) {
      show(0, [x26, 6.8, z26], 'Cỡ đúng', 'khoảng 2,48 triệu một đơn')
      show(1, [x26 + 1, 0.5, z26 + 0.6], 'Cỡ trong file', '2.332 đồng một đơn', 'right')
    } else if (act === 6 && state.empty > 0.5) {
      show(0, [x30, 9.6, z30], 'Cột amount biến mất', '249 ô trống')
    } else if (hovered >= 0 || (act === 0 && clock > 3)) {
      const day = hovered >= 0 ? hovered : DAY_16
      const { x, y, z } = hitBoxes[day].position
      const fixed = act > 0 && day === DAY_16
      const rows = fixed ? COPIES : ORDERS[day]
      const revenue = fixed ? PAID : REVENUE[day]
      const reloaded = act === 7 && day in SPOTS
      const note = reloaded
        ? 'Đã nạp lại file đúng'
        : act === 0 && day === DAY_16
          ? 'Phần màu cam là đơn trùng'
          : `Doanh thu ${money(revenue)} đ`
      const top = fixed ? 8 : y * 2
      show(0, [x, top + 1.6 + (hovered >= 0 ? pointer.wave * 1.2 : 0), z], `Ngày ${day + 1}/10: ${rows} đơn`, note)
    }
    used.forEach((shown, index) => shown || pin(index, null))
  }

  // ---------- vòng vẽ ----------
  let previous = 0
  let drawing = false
  let dirty = true
  let inView = true
  let moving = false
  let stopped = false

  // Máy yếu: trong 50 khung hình đầu mà quá nửa chậm hơn 30 hình mỗi giây thì vẽ nhẹ đi.
  let drawn = 0
  let slow = 0
  function judgeSpeed(seconds: number) {
    if (drawn >= 50) return
    drawn += 1
    if (seconds > 0.034) slow += 1
    if (drawn === 50 && slow > 25) {
      renderer.setPixelRatio(1)
      resize()
    }
  }

  function draw(now: number) {
    if (stopped) return
    const seconds = Math.min(0.1, (now - previous) / 1000 || 0.016)
    previous = now
    if (moving) judgeSpeed(seconds)
    clock += seconds * (timeline.time() > 1 ? 5 : 1) // cuộn sớm thì xây nhanh, để khối không rơi qua chữ
    moving = clock < 3.6
    const ease = calm ? 1 : 1 - Math.exp(-seconds * 8)
    for (const name of Object.keys(target) as (keyof typeof target)[]) {
      const gap = target[name] - pointer[name]
      if (Math.abs(gap) > 0.002) {
        pointer[name] += gap * ease
        moving = true
      } else pointer[name] = target[name]
    }
    if (moving || dirty) layout()
    moving ||= dirty
    dirty = false
    placeCamera()
    renderer.render(scene, camera)
    placeTags()
    if (moving && inView) requestAnimationFrame(draw)
    else drawing = false
  }

  function wake() {
    dirty = true
    if (drawing || !inView || stopped) return
    drawing = true
    previous = performance.now()
    requestAnimationFrame(draw)
  }

  // ---------- kịch bản cuộn: số cuối mỗi dòng là lúc bắt đầu ----------
  const timeline = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' } })
  const glide = 'power1.inOut'
  timeline
    // Cảnh 1: đi vào ngày 16, tách hai lần nạp ra và so từng lớp.
    .to(state, { sink: 1, duration: 12 }, 4)
    .to(state, { camera: 1, duration: 16, ease: glide }, 8)
    .to(state, { split: 1, duration: 14 }, 15)
    .to(state, { scan: 1, duration: 16, ease: 'none' }, 31)
    // Cảnh 2: bỏ bản trùng, cả tháng hiện lại.
    .to(state, { camera: 2, duration: 11, ease: glide }, 50)
    .to(state, { leave: 1, duration: 15, ease: 'power1.in' }, 53)
    .to(state, { sink: 0, duration: 14 }, 59)
    .to(state, { paid: 1, duration: 12, ease: 'power1.out' }, 60)
    // Cảnh 3: ba ngày hỏng còn lại đứng thành hàng.
    .to(state, { sink2: 1, duration: 14 }, 80)
    .to(state, { camera: 3, duration: 14, ease: glide }, 80)
    .to(state, { line: 1, duration: 13 }, 82)
    // Cảnh 4, 5, 6: tới gần từng ngày.
    .to(state, { hide26: 1, hide30: 1, duration: 8 }, 104)
    .to(state, { camera: 4, duration: 12, ease: glide }, 104)
    .to(state, { lost: 1, duration: 13 }, 112)
    .to(state, { hide21: 1, duration: 9 }, 131)
    .to(state, { hide26: 0, duration: 10 }, 132)
    .to(state, { camera: 5, duration: 11, ease: glide }, 131)
    .to(state, { tiny: 1, duration: 13 }, 140)
    .to(state, { hide26: 1, duration: 9 }, 158)
    .to(state, { hide30: 0, duration: 10 }, 159)
    .to(state, { camera: 6, duration: 11, ease: glide }, 158)
    .to(state, { empty: 1, duration: 13 }, 167)
    // Cảnh 7: nạp lại file đúng, cả tháng liền khối.
    .to(state, { hide21: 0, hide26: 0, lost: 0, tiny: 0, empty: 0, duration: 12 }, 186)
    .to(state, { camera: 7, duration: 15, ease: glide }, 186)
    .to(state, { line: 0, duration: 14 }, 188)
    .to(state, { sink2: 0, duration: 15 }, 189)
    .to({}, { duration: 10 }, 206)

  // Chữ của từng cảnh: dòng tiêu đề trượt lên, phần còn lại hiện theo.
  const words: { lines: Element[]; rest: Element[] }[] = []
  function showAct(next: number) {
    if (act === next) return
    copies.forEach((copy, index) => {
      if (index === next) {
        copy.classList.add('on')
        gsap.killTweensOf([copy, ...(words[index]?.lines ?? []), ...(words[index]?.rest ?? [])])
        gsap.set(copy, { opacity: 1 })
        if (calm || !words[index]) return
        const { lines, rest } = words[index]
        gsap.fromTo(lines, { yPercent: 115 }, { yPercent: 0, duration: 0.75, ease: 'power4.out', stagger: 0.07 })
        gsap.fromTo(
          rest,
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, duration: 0.45, ease: 'power2.out', delay: 0.22, stagger: 0.06 },
        )
      } else if (copy.classList.contains('on')) {
        gsap.to(copy, { opacity: 0, duration: calm ? 0 : 0.18, onComplete: () => copy.classList.remove('on') })
      }
    })
    act = next
    hovered = -1
    target.wave = 0
  }

  timeline.eventCallback('onUpdate', () => {
    wake()
    const now = timeline.time()
    showAct(ACTS.findIndex(([start, end]) => now >= start && now <= end))
    sum.textContent = `${money(lerp(REPORTED, PAID, state.paid))} đ`
  })

  // ---------- chuột và kích thước ----------
  const ray = new THREE.Raycaster()
  const mouse = new THREE.Vector2()
  const middle = new THREE.Plane(new THREE.Vector3(0, 1, 0), -5)
  const hit = new THREE.Vector3()
  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    const box = canvas.getBoundingClientRect()
    mouse.set(((event.clientX - box.left) / size[0]) * 2 - 1, 1 - ((event.clientY - box.top) / size[1]) * 2)
    if (!calm) Object.assign(target, { turn: mouse.x, tilt: mouse.y })
    hovered = -1
    target.wave = 0
    const wholeMonth =
      act === 0 || (act === 2 && state.paid === 1 && state.sink === 0) || (act === 7 && state.sink2 === 0)
    if (clock > 3 && wholeMonth && !(event.target as Element).closest('.story-copy')) {
      ray.setFromCamera(mouse, camera)
      hovered = ray.intersectObjects(hitBoxes)[0]?.object.userData.day ?? -1
      if (ray.ray.intersectPlane(middle, hit)) {
        Object.assign(target, { x: hit.x, z: hit.z, wave: calm ? 0 : 1 })
        if (pointer.wave < 0.05) Object.assign(pointer, { x: hit.x, z: hit.z })
      }
    }
    wake()
  }
  function onPointerLeave() {
    hovered = -1
    Object.assign(target, { wave: 0, turn: 0, tilt: 0 })
    wake()
  }
  function resize() {
    size = [view.clientWidth, view.clientHeight]
    small = matchMedia(SMALL).matches
    renderer.setSize(size[0], size[1], false)
    wake()
  }
  view.addEventListener('pointermove', onPointerMove)
  view.addEventListener('pointerleave', onPointerLeave)
  window.addEventListener('resize', resize)
  resize()

  // ---------- nối kịch bản với vị trí cuộn ----------
  const context = gsap.context(() => {
    ScrollTrigger.create({
      trigger: root,
      start: 'top top',
      end: 'bottom bottom',
      scrub: calm ? true : 0.5,
      animation: calm ? undefined : timeline,
      // Người xem tắt chuyển động: không lướt qua các cảnh mà nhảy thẳng tới điểm dừng.
      onUpdate: calm
        ? ({ progress }) => {
            const now = progress * timeline.duration()
            timeline.time(RESTS[Math.max(0, ACTS.findIndex(([, end]) => now <= end))])
          }
        : undefined,
    })
    ScrollTrigger.create({
      trigger: root,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: ({ isActive }) => {
        inView = isActive
        if (isActive) wake()
      },
    })
  })
  void document.fonts.ready.then(() => {
    if (calm || stopped) return
    context.add(() => {
      copies.forEach((copy, index) => {
        const title = copy.querySelector('h1, h2')!
        words[index] = { lines: [], rest: [...copy.children].filter((child) => child !== title) }
        SplitText.create(title, {
          type: 'lines',
          mask: 'lines',
          linesClass: 'line',
          autoSplit: true,
          onSplit: (split) => {
            words[index].lines = split.lines
            split.masks.forEach((mask) => mask.classList.add('line-mask'))
          },
        })
      })
      if (act === 0) gsap.from(words[0].lines, { yPercent: 115, duration: 0.9, ease: 'power4.out', stagger: 0.09 })
    })
  })

  return () => {
    stopped = true
    timeline.kill()
    context.revert()
    view.removeEventListener('pointermove', onPointerMove)
    view.removeEventListener('pointerleave', onPointerLeave)
    window.removeEventListener('resize', resize)
    for (const object of [solidMesh, glassMesh, frameMesh, floor, beam, outline]) {
      object.geometry.dispose()
      ;(object.material as THREE.Material).dispose()
    }
    environment.dispose()
    renderer.dispose()
    canvas.remove()
  }

  /** Mỗi ngày và mỗi khối lệch màu nhau một chút, chân tháp tối hơn ngọn. */
  function paintSolidBlocks() {
    const color = new THREE.Color()
    const base = new THREE.Color(token('--block')).getHSL({ h: 0, s: 0, l: 0 })
    const tint = ORDERS.map(() => (random() - 0.5) * 0.03)
    blocks.solid.forEach((block, index) => {
      const light = base.l + tint[block.day] + (random() - 0.5) * 0.03
      const height = 0.82 + 0.18 * Math.min(1, block.y / 6)
      solidMesh.setColorAt(index, color.setHSL(base.h, base.s, clamp(light * height)))
    })
  }
}

function skyTexture(top: string, bottom: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 256
  const context = canvas.getContext('2d')!
  const gradient = context.createLinearGradient(0, 0, 0, 256)
  gradient.addColorStop(0, top)
  gradient.addColorStop(1, bottom)
  context.fillStyle = gradient
  context.fillRect(0, 0, 2, 256)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Khối rỗng: mười hai thanh mảnh ghép thành khung của một khối lập phương. */
function hollowCube(size: number, thickness: number) {
  const bars: THREE.BufferGeometry[] = []
  const edge = (size - thickness) / 2
  for (const a of [-edge, edge]) {
    for (const b of [-edge, edge]) {
      bars.push(new THREE.BoxGeometry(size, thickness, thickness).translate(0, a, b))
      bars.push(new THREE.BoxGeometry(thickness, size, thickness).translate(a, 0, b))
      bars.push(new THREE.BoxGeometry(thickness, thickness, size).translate(a, b, 0))
    }
  }
  return mergeGeometries(bars)
}
