import type { CSSProperties, ReactNode } from 'react'
import { Block } from '../blocks/Blocks'
import { cubeInTower, iso, shape } from '../blocks/iso'
import { Faces, Hollow, Tower } from '../blocks/Tower'
import { formatNumber } from '../lib/labels'
import type { CheckFacts, SchemaChanges } from './checks'
import './CheckFigure.css'

/**
 * Hình cho một cảnh báo: số đo của ngày này đặt cạnh ngày thường, đúng tỉ lệ.
 * Khối cam là số đo của ngày này, khung rỗng là chỗ đáng lẽ có mà không có.
 */
export function CheckFigure({ check: { check_name, observed_value: today, details } }: { check: CheckFacts }) {
  const usual = typeof details.median === 'number' ? details.median : null

  if (check_name === 'row_count_daily' && today !== null && usual !== null) {
    const before = (details.previous_days ?? [usual]) as number[] // mới nhất đứng đầu
    return <Towers before={before.toReversed()} today={today} usual={usual} />
  }
  if (check_name === 'avg_amount_daily' && usual !== null) return <Amounts today={today} usual={usual} />
  if (check_name === 'unique_order_id' && today) {
    return <Floor count={today} base="solid" caption="Lớp cam là bản thứ hai của cùng một đơn" />
  }
  if (check_name === 'fk_order_customer' && today) {
    return <Floor count={today} base="hollow" caption="Mỗi khối là một đơn, ô trống bên dưới là khách không có thật" />
  }
  if (check_name === 'not_null_keys' && today) {
    return <Floor count={today} base="hollow" bare caption="Mỗi ô là một dòng không có giá trị" />
  }
  if (check_name === 'schema_match' && Array.isArray(details.added)) {
    return <Columns {...(details as SchemaChanges)} />
  }
  return (
    <Figure wide={3} high={2.6} most={84}>
      <Part label="Không có dữ liệu để đo">
        <HollowBox side={1} />
      </Part>
    </Figure>
  )
}

/** `wide` và `high` là cỡ của hình tính bằng cạnh khối, để hình vừa khít chỗ được chia. */
function Figure({ wide, high, most = 12, children }: { wide: number; high: number; most?: number; children: ReactNode }) {
  return (
    <div className="figure" style={{ '--wide': wide, '--high': high, '--most': `${most}px` } as CSSProperties}>
      {children}
    </div>
  )
}

function Part({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="figure-part">
      <div className="figure-drawing">{children}</div>
      <p>{label}</p>
    </div>
  )
}

/** Bảy ngày trước và ngày này. Ngày này ít hơn thường lệ thì phần thiếu là khung rỗng. */
function Towers({ before, today, usual }: { before: number[]; today: number; usual: number }) {
  const most = Math.max(today, usual, ...before)
  const perBlock = Math.max(1, Math.ceil(most / 200))
  const blocks = (rows: number) => Math.ceil(rows / perBlock)
  return (
    <Figure wide={6.3 * (before.length + 1) + 3} high={blocks(most) / 9 + 4}>
      <Part label={before.length > 1 ? `${before.length} ngày trước` : `Ngày thường ${formatNumber(usual)}`}>
        {before.map((rows, index) => (
          <Tower key={index} count={blocks(rows)} wait={index * 40} />
        ))}
      </Part>
      <Part label={<b className="nowrap">Ngày này</b>}>
        <Tower wrong count={blocks(today)} missing={blocks(Math.max(0, usual - today))} wait={before.length * 40} />
      </Part>
    </Figure>
  )
}

/** Chênh nhau hàng nghìn lần thì cột cao thấp không vẽ nổi, nên so bằng thể tích của hai khối. */
function Amounts({ today, usual }: { today: number | null; usual: number }) {
  if (today === null || today <= 0) {
    return (
      <Figure wide={18} high={9} most={40}>
        <Part label={`Ngày thường ${formatNumber(usual)} đ`}>
          <Box side={4} />
        </Part>
        <Part label={<b>Ngày này không có số nào</b>}>
          <HollowBox side={4} />
        </Part>
      </Figure>
    )
  }
  const times = Math.max(usual / today, today / usual)
  if (times < 3) return <Towers before={[usual]} today={today} usual={usual} />
  const side = Math.min(12, Math.max(2, Math.round(Math.cbrt(times))))
  const more = side > 3 ? side ** 3 : Math.round(times) // ít khối thì đếm được, nên phải đúng từng khối
  const levels = Math.ceil(more / side ** 2)
  return (
    <Figure wide={2 * side + 10} high={side + levels + 1} most={24}>
      <Part label={`Ngày thường ${formatNumber(usual)} đ`}>
        {today < usual ? <Box side={side} count={more} /> : <Box side={1} />}
      </Part>
      <Part label={<b>Ngày này {formatNumber(Math.round(today))} đ</b>}>
        {today < usual ? <Box side={1} wrong /> : <Box side={side} count={more} wrong />}
      </Part>
    </Figure>
  )
}

function Columns({ added, removed, type_changed }: SchemaChanges) {
  const parts = [
    ...removed.map((name) => ({ name, note: 'không còn', gone: true })),
    ...added.map((name) => ({ name, note: 'cột lạ', gone: false })),
    ...type_changed.map(({ column, from, to }) => ({ name: column, note: `${from} thành ${to}`, gone: false })),
  ]
  return (
    <Figure wide={2.6 * Math.max(2, parts.length)} high={2.6} most={84}>
      {parts.map(({ name, note, gone }) => (
        <Part
          key={name}
          label={
            <>
              <code>{name}</code>
              {note}
            </>
          }
        >
          {gone ? <HollowBox side={1} /> : <Box side={1} wrong />}
        </Part>
      ))}
    </Figure>
  )
}

/** Một sàn có `count` ô, mỗi ô một dòng dữ liệu, và một lớp khối cam bên trên nếu không để trống. */
function Floor({ count, base, bare = false, caption }: { count: number; base: 'solid' | 'hollow'; bare?: boolean; caption: string }) {
  const perTile = Math.ceil(count / 400) // nhiều quá 400 ô thì mỗi ô đại diện vài dòng
  const tiles = Math.ceil(count / perTile)
  const side = Math.ceil(Math.sqrt(tiles))
  const lift = bare ? 0 : side / 7 + 1
  const levels = bare ? 0 : lift + 1
  return (
    <Figure wide={1.74 * side + 0.4} high={side + levels + 0.6} most={34}>
      <Part label={perTile > 1 ? `${caption}. Mỗi ô là ${perTile} dòng` : caption}>
        <Frame side={side} levels={levels}>
          {base === 'solid' ? (
            <Faces count={tiles} side={side} />
          ) : (
            <path className="floor-tiles" d={tilePaths(tiles, side)} />
          )}
          {!bare && (
            <g className="tower-wrong floor-copy" style={{ '--lift': `${lift}px` } as CSSProperties}>
              <Faces count={tiles} side={side} />
            </g>
          )}
        </Frame>
      </Part>
    </Figure>
  )
}

function tilePaths(count: number, side: number) {
  let path = ''
  for (let n = 0; n < count; n++) {
    const [x, z] = [n % side, Math.floor(n / side)]
    path += shape([x + 0.1, 0, z + 0.1], [x + 0.9, 0, z + 0.1], [x + 0.9, 0, z + 0.9], [x + 0.1, 0, z + 0.9])
  }
  return path
}

/** Ít khối thì vẽ từng khối bo góc. Cả nghìn khối thì gộp mặt cho nhẹ. */
function Box({ side, count = side ** 3, wrong = false }: { side: number; count?: number; wrong?: boolean }) {
  const levels = Math.ceil(count / side ** 2)
  if (count > 64) {
    return (
      <Frame side={side} levels={levels} className={wrong ? 'tower tower-wrong' : 'tower'}>
        <Faces count={count} side={side} />
      </Frame>
    )
  }
  return (
    <Frame side={side} levels={levels} className="">
      {Array.from({ length: count }, (_, index) => (
        <Block key={index} at={cubeInTower(index, side)} className={wrong ? 'block-wrong' : ''} />
      ))}
    </Frame>
  )
}

const HollowBox = ({ side }: { side: number }) => (
  <Frame side={side} levels={side}>
    <Hollow side={side} to={side} />
  </Frame>
)

/** Khung <svg> vừa một hình có đáy side x side và cao `levels`. */
function Frame({
  side,
  levels,
  className = 'tower',
  children,
}: {
  side: number
  levels: number
  className?: string
  children: ReactNode
}) {
  const [half] = iso(side, 0, 0)
  const width = 2 * half + 0.2
  const height = side + levels + 0.2
  return (
    <svg
      className={className}
      viewBox={`${-width / 2} ${-levels - 0.1} ${width} ${height}`}
      style={{ width: `calc(${width} * var(--u))`, height: `calc(${height} * var(--u))` }}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}
