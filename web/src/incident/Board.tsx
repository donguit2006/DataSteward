import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import type { IncidentStatus } from '../api/client'
import { backToFront, cubeInTower, iso, type Cube } from '../blocks/iso'
import { Block, Slab } from '../blocks/Blocks'
import { formatDate, formatDay, incidentStatusLabels } from '../lib/labels'
import './Board.css'

type Item = { incident_id: number; business_date: string; status: IncidentStatus }

/** Đường đi của một sự cố, từ lúc có cảnh báo tới lúc dữ liệu đã đúng. */
const STAGES: { name: string; statuses: IncidentStatus[] }[] = [
  { name: 'Cần điều tra', statuses: ['open', 'investigating', 'rejected'] },
  { name: 'Chờ người duyệt', statuses: ['awaiting_review'] },
  { name: 'Chờ sửa dữ liệu', statuses: ['confirmed'] },
  { name: 'Đã xử lý', statuses: ['resolved'] },
]

const SIDE = 3 // mỗi sân 3 x 3 ô
const [HALF] = iso(SIDE, 0, 0)

/** Mỗi khối là một sự cố, đứng ở chặng nó đang chờ. Danh sách bên dưới có đủ thông tin này bằng chữ. */
export function Board({ incidents }: { incidents: Item[] }) {
  const stages = STAGES.map(({ name, statuses }) => ({
    name,
    items: incidents.filter((incident) => statuses.includes(incident.status)),
  }))
  const levels = Math.max(1, ...stages.map(({ items }) => Math.ceil(items.length / SIDE ** 2)))
  return (
    <ol className="board" aria-label="Sự cố đang ở chặng nào">
      {stages.map(({ name, items }) => (
        <li key={name}>
          <svg viewBox={`${-HALF - 0.2} ${-levels - 0.4} ${2 * HALF + 0.4} ${SIDE + levels + 0.9}`} aria-hidden="true">
            <Slab from={[-0.1, -0.1]} to={[SIDE + 0.1, SIDE + 0.1]} />
            {place(items).map(({ item, at }) => (
              <Link
                key={item.incident_id}
                to={`/incidents/${item.incident_id}`}
                tabIndex={-1}
                className={item.status === 'investigating' ? 'board-live' : ''}
              >
                <title>
                  Ngày {formatDate(item.business_date)}, {incidentStatusLabels[item.status].toLowerCase()}
                </title>
                <Block
                  at={at}
                  className={item.status === 'resolved' ? '' : 'block-wrong'}
                  style={{ '--wait': `${(at[0] + at[2]) * 60}ms` } as CSSProperties}
                />
                {items.length <= SIDE ** 2 && <TopLabel at={at} text={formatDay(item.business_date)} />}
              </Link>
            ))}
          </svg>
          <p>
            <b>{name}</b> {items.length === 0 ? 'không có' : `${items.length} sự cố`}
          </p>
        </li>
      ))}
    </ol>
  )
}

/** Xếp vào giữa sân; ngày mới hơn đứng phía trước. */
function place(items: Item[]) {
  const side = Math.min(SIDE, Math.ceil(Math.sqrt(items.length)))
  const margin = (SIDE - side) / 2
  return items
    .toReversed()
    .map((item, index) => {
      const [x, y, z] = cubeInTower(index, side)
      return { item, at: [x + margin, y, z + margin] as Cube }
    })
    .toSorted((a, b) => backToFront(a.at, b.at))
}

/** Chữ nằm bẹp trên mặt trên của khối, chạy theo cạnh khối. */
function TopLabel({ at: [x, y, z], text }: { at: Cube; text: string }) {
  const [centerX, centerY] = iso(x + 0.5, y + 1, z + 0.5)
  return (
    <text className="board-day" transform={`matrix(.866 .5 -.866 .5 ${centerX} ${centerY})`}>
      {text}
    </text>
  )
}
