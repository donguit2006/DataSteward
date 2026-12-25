import { ORDERS } from './facts'

/*
  Danh sách khối của cảnh 3D: mỗi khối là một dòng đơn hàng của tháng 10/2026.
  Ba mươi tháp là ba mươi ngày, xếp thành 5 hàng 6 cột.
*/

export const SIDE = 6 // mỗi tầng tháp có 6 x 6 khối
const GAP = 9.4 // khoảng cách giữa tâm hai tháp
export const DAY_16 = 15 // đếm từ 0
export const COPIES = 257 // file đơn hàng ngày 16 có 257 dòng, bị nạp hai lần

export const DAY_21 = 20 // 153 trên 256 đơn không có món hàng nào
export const DAY_26 = 25 // số tiền nhỏ đi 1.000 lần
export const DAY_30 = 29 // 249 khoản thanh toán đọc ra ô trống

export type Block = {
  day: number
  x: number // vị trí trong tháp
  y: number
  z: number
  cx: number // tâm tháp
  cz: number
  random: number
  angle: number
  wait: number // 0 đến 1: khi cả nhóm chuyển động thì khối này đi trước hay sau
  drop: number // giây thứ mấy thì khối rơi xuống lúc mở trang
  ghost?: number // thứ tự trong lưới khối kính, có ở khối bị hỏng
  frame?: number // thứ tự trong lưới khối rỗng
}

// Dãy ngẫu nhiên có hạt giống cố định, để lần nào mở cảnh cũng giống nhau.
let seed = 7
export const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647

/** Vị trí của khối thứ n trong một tháp, xếp từ dưới lên. */
const place = (n: number) =>
  [
    (n % SIDE) - (SIDE - 1) / 2,
    Math.floor(n / (SIDE * SIDE)) + 0.5,
    (Math.floor(n / SIDE) % SIDE) - (SIDE - 1) / 2,
  ] as const

/** Tâm của tháp ngày thứ `day`. */
export const towerAt = (day: number) => [((day % 6) - 2.5) * GAP, (Math.floor(day / 6) - 2) * GAP] as const

const pick = (total: number, count: number) =>
  new Set(
    Array.from({ length: total }, (_, n) => [random(), n])
      .toSorted((a, b) => a[0] - b[0])
      .slice(0, count)
      .map(([, n]) => n),
  )

export function buildBlocks() {
  const solid: Block[] = [] // khối đúng
  const copies: (Block & { target: readonly [number, number, number] })[] = [] // 257 đơn nạp lần hai
  const lost = pick(ORDERS[DAY_21], 153)
  const unpaid = pick(ORDERS[DAY_30], ORDERS[DAY_30] - 249)
  let ghosts = COPIES // lưới khối kính: các bản trùng đứng trước, rồi tới khối hỏng của ngày 21 và 26
  let frames = 0

  ORDERS.forEach((rows, day) => {
    const [cx, cz] = towerAt(day)
    for (let n = 0; n < rows; n++) {
      const [x, y, z] = place(n)
      const isCopy = day === DAY_16 && n >= COPIES
      const block: Block = {
        day,
        x,
        y,
        z,
        cx,
        cz,
        random: random(),
        angle: random() * 2 * Math.PI,
        wait: Math.min(1, Math.hypot(cx - 4.7, cz) / 34),
        drop: isCopy
          ? 1.75 + ((n - COPIES) / COPIES) * 0.75 // lần nạp thứ hai rơi xuống sau cùng
          : day * 0.036 + (n / rows) * 0.75 + random() * 0.12,
      }
      if (isCopy) {
        copies.push({ ...block, target: place(n - COPIES) })
        continue
      }
      if ((day === DAY_21 && lost.has(n)) || day === DAY_26) block.ghost = ghosts++
      if (day === DAY_30 && !unpaid.has(n)) block.frame = frames++
      solid.push(block)
    }
  })

  // Khối bị vây kín trong lòng tháp thì không ai nhìn thấy: xếp xuống cuối để xây xong thì thôi vẽ.
  const layersOf = (day: number) => Math.floor((day === DAY_16 ? COPIES : ORDERS[day]) / (SIDE * SIDE))
  const hidden = (block: Block) =>
    ![DAY_21, DAY_26, DAY_30].includes(block.day) &&
    Math.abs(block.x) < 2.5 &&
    Math.abs(block.z) < 2.5 &&
    block.y < layersOf(block.day) - 1
  solid.sort((a, b) => Number(hidden(a)) - Number(hidden(b)))

  return { solid, copies, visible: solid.filter((block) => !hidden(block)).length, ghosts, frames }
}
