import type { CSSProperties } from 'react'
import { Block, Slab } from '../blocks/Blocks'
import { backToFront, shape } from '../blocks/iso'
import { LAYERS } from './layers'
import './Machine.css'

const VIEW = 15 // cạnh khung hình
const GAP = 4.7 // khoảng cách giữa hai tầng khi xem từng tầng
const LIFT = 2.4 // các tầng phía trên nhấc thêm để lộ tầng đang xem
const LAST = LAYERS.length - 1

/** Nhìn cả chồng thì các tầng so le hai bên cho khỏi che nhau, xem từng tầng thì xếp thẳng hàng. */
function placeOf(index: number, active: number) {
  if (active < 0) return { x: index % 2 ? 3.6 : -3.6, y: -index * 3.5 }
  return { x: 0, y: -index * GAP - (index > active ? LIFT : 0) }
}

/**
 * Hệ thống tháo rời thành từng tầng. `active` là tầng đang kể, -1 là nhìn cả chồng.
 * Chỉ đổi vị trí của cả nhóm, còn chuyển động do CSS lo.
 */
export function Machine({ active }: { active: number }) {
  const all = active < 0
  const camera = all ? `scale(0.45) translateY(${(LAST * 3.5) / 2 - 0.2}px)` : `translateY(${active * GAP - 1.4}px)`
  return (
    <svg
      className={`machine ${all ? 'machine-all' : ''}`}
      viewBox={`${-VIEW / 2} ${-VIEW / 2} ${VIEW} ${VIEW}`}
      aria-hidden="true"
    >
      <g className="machine-move" style={{ transform: camera }}>
        {LAYERS.map((layer, index) => {
          const { x, y } = placeOf(index, active)
          const height = Math.max(...layer.cubes.map(([, y]) => y)) + 1
          return (
            <g
              key={layer.name}
              className={`machine-move machine-layer ${index === active ? 'machine-on' : ''} ${layer.night ? 'machine-night' : ''}`}
              style={{ transform: `translate(${x}px, ${y}px)`, '--index': index } as CSSProperties}
            >
              <g className="machine-body">
                <Slab from={[-0.5, -0.5]} to={[5.5, 5.5]} />
                <LayerBlocks layer={layer} />
                {/* Đường đi lên tầng trên. Tầng trên vẽ sau nên tự che phần nằm sau nó. */}
                {index < LAST - 1 && <path className="machine-line" d={`M0 ${2.5 - (layer.tiles ? 0.3 : height)}V-3`} />}
                <text x={index % 2 ? 5.7 : -5.7} y={2.9} textAnchor={index % 2 ? 'start' : 'end'}>
                  {layer.name}
                </text>
              </g>
            </g>
          )
        })}
      </g>
    </svg>
  )
}

function LayerBlocks({ layer: { cubes, wrong = 0, tiles } }: { layer: (typeof LAYERS)[number] }) {
  return cubes
    .map((at, index) => ({ at, isWrong: index >= cubes.length - wrong }))
    .toSorted((a, b) => backToFront(a.at, b.at))
    .map(({ at, isWrong }) =>
      tiles ? (
        <Tile key={at.join()} x={at[0]} z={at[2]} className={isWrong ? 'block-wrong' : ''} />
      ) : (
        <Block key={at.join()} at={at} className={isWrong ? 'block-wrong' : ''} />
      ),
    )
}

/** Ô dẹt, mỗi ô là một kiểm tra. */
function Tile({ x, z, className }: { x: number; z: number; className: string }) {
  const [a, b, c, d, y] = [x + 0.1, x + 0.9, z + 0.1, z + 0.9, 0.28]
  return (
    <g className={`block ${className}`}>
      <path className="block-top" d={shape([a, y, c], [b, y, c], [b, y, d], [a, y, d])} />
      <path className="block-left" d={shape([a, y, d], [b, y, d], [b, 0.05, d], [a, 0.05, d])} />
      <path className="block-right" d={shape([b, y, d], [b, y, c], [b, 0.05, c], [b, 0.05, d])} />
    </g>
  )
}
