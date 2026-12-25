import type { CSSProperties } from 'react'
import { backToFront, cubeFaces, iso, shape, type Cube } from './iso'
import './blocks.css'

const FACES = cubeFaces()

/** Một khối. Đặt trong <svg>, đổi màu bằng lớp `block-wrong` hoặc bằng các biến màu trong blocks.css. */
export function Block({ at, className = '', style }: { at: Cube; className?: string; style?: CSSProperties }) {
  const [x, y] = iso(...at)
  return (
    <g className={`block ${className}`} style={{ transform: `translate(${x}px, ${y}px)`, ...style }}>
      <g className="block-body">
        <path className="block-top" d={FACES.top} />
        <path className="block-left" d={FACES.left} />
        <path className="block-right" d={FACES.right} />
      </g>
    </g>
  )
}

type Corner = readonly [x: number, z: number]

/** Tấm nền để khối đứng lên, trải từ góc sau `from` tới góc trước `to`. */
export function Slab({ from: [x0, z0], to: [x1, z1], thick = 0.34 }: { from: Corner; to: Corner; thick?: number }) {
  return (
    <>
      <path className="slab-top" d={shape([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1])} />
      <path className="slab-left" d={shape([x0, 0, z1], [x1, 0, z1], [x1, -thick, z1], [x0, -thick, z1])} />
      <path className="slab-right" d={shape([x1, 0, z1], [x1, 0, z0], [x1, -thick, z0], [x1, -thick, z1])} />
    </>
  )
}

/** Một đống khối. Có `drop` thì các khối rơi xuống lần lượt khi phần tử cha có lớp `seen`. */
export function Pile({ cubes, wrong = [], drop = false }: { cubes: Cube[]; wrong?: number[]; drop?: boolean }) {
  return cubes
    .map((at, index) => ({ at, index }))
    .toSorted((a, b) => backToFront(a.at, b.at))
    .map(({ at, index }, order) => (
      <Block
        key={index}
        at={at}
        className={`${wrong.includes(index) ? 'block-wrong' : ''} ${drop ? 'block-drop' : ''}`}
        style={{ '--wait': `${order * 14}ms` } as CSSProperties}
      />
    ))
}
