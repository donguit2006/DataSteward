import type { CSSProperties } from 'react'
import { iso, shape, towerFaces } from './iso'
import './blocks.css'

const SIDE = 3 // mỗi tầng 3 x 3 khối
const [WIDTH] = iso(SIDE, 0, 0)

/** Phần nằm trên mặt đất. Tháp đang trồi lên thì chỉ phần này hiện ra. */
const GROUND = `M${-WIDTH - 1} -400H${WIDTH + 1}V${SIDE / 2}L0 ${SIDE + 0.1}L${-WIDTH - 1} ${SIDE / 2}Z`

/** Đặt một lần trong trang có tháp; mọi tháp dùng chung hình cắt này. */
export function TowerGround() {
  return (
    <svg className="sr-only" aria-hidden="true">
      <clipPath id="tower-ground">
        <path d={GROUND} />
      </clipPath>
    </svg>
  )
}

/**
 * Một tháp gồm `count` khối. Cỡ trên màn hình tính theo biến --u: cạnh của một khối.
 * `missing` là số khối đáng lẽ phải có thêm, vẽ thành khung rỗng phía trên.
 */
export function Tower({
  count,
  missing = 0,
  wrong = false,
  wait = 0,
}: {
  count: number
  missing?: number
  wrong?: boolean
  wait?: number
}) {
  const levels = Math.ceil(count / SIDE ** 2)
  const full = Math.max(levels, Math.ceil((count + missing) / SIDE ** 2))
  const height = full + SIDE + 0.2
  const width = 2 * WIDTH + 0.2
  return (
    <svg
      className={`tower ${wrong ? 'tower-wrong' : ''}`}
      viewBox={`${-width / 2} ${-full - 0.1} ${width} ${height}`}
      style={{ width: `calc(${width} * var(--u))`, height: `calc(${height} * var(--u))` }}
      aria-hidden="true"
    >
      {count > 0 && <path className="tower-shadow" d={shape([3, 0, 3], [5.6, 0, 0.4], [5.6, 0, -2.6], [3, 0, 0])} />}
      {full > levels && <Hollow side={SIDE} from={levels} to={full} />}
      <g clipPath="url(#tower-ground)">
        <g className="tower-body" style={{ '--rise': `${height}px`, '--wait': `${wait}ms` } as CSSProperties}>
          <Faces count={count} side={SIDE} />
        </g>
      </g>
    </svg>
  )
}

/** Các mặt nhìn thấy của `count` khối xếp trên đáy side x side. Đặt trong phần tử có lớp `tower`. */
export function Faces({ count, side }: { count: number; side: number }) {
  const { top, left, right, seams } = towerFaces(count, side)
  return (
    <>
      <path className="tower-seams" d={seams} />
      <path className="block-top" d={top} />
      <path className="block-left" d={left} />
      <path className="block-right" d={right} />
    </>
  )
}

/** Khung rỗng: chỗ đáng lẽ có dữ liệu mà không có. */
export function Hollow({ side, from = 0, to }: { side: number; from?: number; to: number }) {
  return (
    <g className="hollow">
      <path d={shape([0, to, 0], [side, to, 0], [side, to, side], [0, to, side])} />
      <path d={shape([0, to, side], [side, to, side], [side, from, side], [0, from, side])} />
      <path d={shape([side, to, side], [side, to, 0], [side, from, 0], [side, from, side])} />
    </g>
  )
}
