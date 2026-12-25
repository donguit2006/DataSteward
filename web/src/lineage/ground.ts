import { iso, type Cube } from '../blocks/iso'

/** Cạnh của một khối, tính bằng pixel khi chưa phóng to thu nhỏ. */
export const UNIT = 30
const COLUMN = 5.7 // khoảng cách giữa hai tầng dữ liệu
const ROW = 2.9 // khoảng cách giữa hai bảng cùng tầng

export type Spot = { x: number; z: number }

/** Bảng thứ `row` trong `count` bảng của một cột, trải đều trên bề dài của cột đông nhất. */
export function spotOf(column: number, row: number, count: number, longest: number): Spot {
  const share = count === 1 ? 0.5 : row / (count - 1)
  return { x: column * COLUMN, z: share * (longest - 1) * ROW }
}

export const toScreen = (...point: Cube) => iso(...point).map((value) => value * UNIT) as [number, number]

/** Nối các điểm trên mặt đất, góc bo nhẹ. */
function groundPath(points: Spot[]) {
  const at = ({ x, z }: Spot) =>
    toScreen(x, 0, z)
      .map((value) => value.toFixed(1))
      .join(' ')
  const near = (corner: Spot, other: Spot): Spot => {
    const length = Math.hypot(other.x - corner.x, other.z - corner.z)
    const share = Math.min(0.5, 0.35 / Math.max(length, 0.01))
    return { x: corner.x + (other.x - corner.x) * share, z: corner.z + (other.z - corner.z) * share }
  }
  const corners = points.slice(1, -1).map((corner, index) => {
    const [before, after] = [points[index], points[index + 2]]
    return `L${at(near(corner, before))}Q${at(corner)} ${at(near(corner, after))}`
  })
  return `M${at(points[0])}${corners.join('')}L${at(points[points.length - 1])}`
}

/** Đường ống từ bảng nguồn tới bảng đích: đi thẳng, rẽ một lần ở gần đích rồi đi thẳng tiếp. */
export function pipe(from: Spot, to: Spot, lane: number) {
  const [start, end] = [{ x: from.x + 1, z: from.z + 0.5 }, { x: to.x - 0.12, z: to.z + 0.5 }]
  if (Math.abs(from.z - to.z) < 0.01) return groundPath([start, end])
  const turn = to.x - 0.95 - lane * 0.32
  return groundPath([start, { x: turn, z: start.z }, { x: turn, z: end.z }, end])
}
