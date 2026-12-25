import type { CSSProperties } from 'react'
import { Block, Slab } from '../blocks/Blocks'
import { cubeInTower, iso } from '../blocks/iso'
import { Hollow } from '../blocks/Tower'
import './FloorTower.css'

const SIDE = 3
const BASE = 0.8 // tấm nền thò ra mỗi bên
const [RIGHT] = iso(SIDE + BASE, 0, -BASE)
const LABELS = 5.8 // chỗ cho tên tầng ở bên phải

export type Floor = { label: string; filled: number; state: 'waiting' | 'right' | 'wrong' }

/** Mỗi phần phải điền là một tầng tháp. Tầng thiếu khối là phần chưa xong. */
export function FloorTower({ floors, done }: { floors: Floor[]; done: boolean }) {
  const levels = 3 // khung hình luôn chừa đủ ba tầng, để tháp không nhảy cỡ khi đổi trang
  return (
    <svg
      className={`floors ${done ? 'floors-done' : ''}`}
      viewBox={`${-RIGHT - 0.1} ${-levels - 0.6} ${2 * RIGHT + LABELS} ${levels + SIDE + BASE + 1.2}`}
      preserveAspectRatio="xMinYMax"
      aria-hidden="true"
    >
      <Slab from={[-BASE, -BASE]} to={[SIDE + BASE, SIDE + BASE]} />
      {floors.map(({ label, filled, state }, level) => (
        <g
          key={label}
          className={`floor floor-${state}`}
          style={{ transform: `translateY(${-level}px)`, '--level': level } as CSSProperties}
        >
          <Hollow side={SIDE} to={1} />
          {Array.from({ length: filled }, (_, index) => (
            <Block
              key={index}
              at={cubeInTower(index, SIDE)}
              className={state === 'wrong' ? 'block-wrong' : ''}
              style={{ '--wait': `${state === 'right' ? index * 24 : 0}ms` } as CSSProperties}
            />
          ))}
          <text x={RIGHT + 0.3} y={1.14}>
            {label} <tspan>{state === 'right' ? 'đạt' : state === 'wrong' ? 'chưa đạt' : 'đang chờ'}</tspan>
          </text>
        </g>
      ))}
    </svg>
  )
}
