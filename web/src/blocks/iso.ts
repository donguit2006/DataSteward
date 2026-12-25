/*
  Vẽ khối 3D bằng hình phẳng (phép chiếu đẳng cự). Cạnh khối dài 1.
  x chạy sang phải và xuống, z chạy sang trái và xuống, y chạy lên trên.
*/
const COS = Math.cos(Math.PI / 6)

export type Cube = readonly [x: number, y: number, z: number]

/** Đổi một điểm trong không gian thành một điểm trên màn hình. */
export const iso = (x: number, y: number, z: number) => [(x - z) * COS, (x + z) / 2 - y] as const

/** Nối các điểm trong không gian thành một hình khép kín, dùng cho thuộc tính `d` của <path>. */
export const shape = (...points: Cube[]) =>
  `M${points
    .map((point) =>
      iso(...point)
        .map((value) => +value.toFixed(3))
        .join(' '),
    )
    .join('L')}Z`

const EDGE = 0.07 // khe nhỏ giữa hai khối cạnh nhau

/** Ba mặt nhìn thấy được của một khối có góc dưới nằm ở (x, y, z). */
export function cubeFaces(x = 0, y = 0, z = 0) {
  const low = EDGE
  const high = 1 - EDGE
  return {
    top: shape([x + low, y + 1, z + low], [x + high, y + 1, z + low], [x + high, y + 1, z + high], [x + low, y + 1, z + high]),
    left: shape([x + low, y + high, z + 1], [x + high, y + high, z + 1], [x + high, y + low, z + 1], [x + low, y + low, z + 1]),
    right: shape([x + 1, y + high, z + high], [x + 1, y + high, z + low], [x + 1, y + low, z + low], [x + 1, y + low, z + high]),
  }
}

/** Vị trí của khối thứ n trong tháp có đáy `side` x `side`, xếp từ dưới lên và từ sau ra trước. */
export const cubeInTower = (n: number, side: number): Cube => [
  n % side,
  Math.floor(n / side ** 2),
  Math.floor(n / side) % side,
]

/** Khối nào ở xa hoặc ở dưới thì vẽ trước, để khối gần che khối xa. */
export const backToFront = (a: Cube, b: Cube) => a[1] - b[1] || a[0] + a[2] - (b[0] + b[2])

/**
 * Ba mặt nhìn thấy của cả một tháp, mỗi mặt gộp thành một nét vẽ. Ba mươi tháp là gần 8.000 khối,
 * vẽ riêng từng khối thì trang sẽ nặng.
 */
export function towerFaces(count: number, side: number) {
  const has = (x: number, y: number, z: number) => x < side && z < side && y * side ** 2 + z * side + x < count
  const faces = { top: '', left: '', right: '' }
  let seams = ''
  for (let n = 0; n < count; n++) {
    const [x, y, z] = cubeInTower(n, side)
    const cube = cubeFaces(x, y, z)
    if (!has(x, y + 1, z)) {
      faces.top += cube.top
      seams += shape([x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1])
    }
    if (!has(x, y, z + 1)) {
      faces.left += cube.left
      seams += shape([x, y + 1, z + 1], [x + 1, y + 1, z + 1], [x + 1, y, z + 1], [x, y, z + 1])
    }
    if (!has(x + 1, y, z)) {
      faces.right += cube.right
      seams += shape([x + 1, y + 1, z + 1], [x + 1, y + 1, z], [x + 1, y, z], [x + 1, y, z + 1])
    }
  }
  return { ...faces, seams, levels: Math.ceil(count / side ** 2) }
}
