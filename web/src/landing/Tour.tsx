import { useState } from 'react'
import { Link } from 'react-router'
import evaluation from './screens/evaluation.webp'
import incident from './screens/incident.webp'
import lineage from './screens/lineage.webp'
import overview from './screens/overview.webp'
import revenue from './screens/revenue.webp'

const PAGES = [
  { ask: 'Hôm nay số liệu tin được chưa?', name: 'Tổng quan', to: '/overview', image: overview },
  { ask: 'Doanh thu ngày nào sai, lệch bao nhiêu?', name: 'Doanh thu', to: '/revenue', image: revenue },
  { ask: 'Vì sao ngày 16 gấp đôi?', name: 'Sự cố', to: '/incidents/1', image: incident },
  { ask: 'Bảng này hỏng thì kéo theo bảng nào?', name: 'Đường đi dữ liệu', to: '/lineage', image: lineage },
  { ask: 'Agent đoán đúng bao nhiêu lần?', name: 'Đánh giá', to: '/evaluation', image: evaluation },
]

/** Năm trang làm việc, mỗi trang là một câu hỏi. Chỉ vào câu nào thì hiện ảnh chụp của trang đó. */
export function Tour() {
  const [active, setActive] = useState(0)
  return (
    <section className="tour wrap" aria-labelledby="tour-title">
      <h2 id="tour-title">Năm trang, mỗi trang trả lời một câu</h2>
      <ol>
        {PAGES.map(({ ask, name, to, image }, index) => (
          <li key={to} className={index === active ? 'tour-on' : ''}>
            <Link to={to} onPointerEnter={() => setActive(index)} onFocus={() => setActive(index)}>
              <b>{ask}</b>
              {name}
            </Link>
            <img src={image} alt={`Ảnh chụp trang ${name}`} width={1440} height={900} loading="lazy" />
          </li>
        ))}
      </ol>
    </section>
  )
}
