import { Link } from 'react-router'
import type { RevenueDay } from '../api/client'
import { formatDate, trustLabels } from '../lib/labels'

type Trust = RevenueDay['trust']
type Day = { date: string; failed: number; incidentId: number | null }

/** Ô nhỏ đặt cạnh ngày hoặc chú thích. Luôn đi kèm chữ, không đứng một mình. */
export function TrustMark({ trust }: { trust: Trust }) {
  return <span className={`mark mark-${trust}`} aria-hidden="true" />
}

/** Mỗi ngày một ô: đặc là tin được, gạch chéo là còn sự cố chưa xử lý xong và bấm vào được. */
export function DayStrip({ days }: { days: Day[] }) {
  const suspect = days.filter((day) => day.incidentId !== null).length
  return (
    <>
      <ol className="day-strip" aria-label="Độ tin cậy từng ngày">
        {days.map(({ date, failed, incidentId }) => {
          const [day, month] = formatDate(date).split('/')
          const label = `${formatDate(date)}: ${incidentId === null ? trustLabels.ok : `${trustLabels.suspect}, ${failed} luật không đạt`}`
          // Ghi tháng ở ô đầu và ngày mùng một, các ô khác chỉ cần số ngày.
          const text = date === days[0].date || day === '01' ? `${day}/${month}` : day
          return (
            <li key={date}>
              {incidentId === null ? (
                <div className="day" title={label} aria-label={label} role="img">
                  <span>{text}</span>
                </div>
              ) : (
                <Link className="day day-suspect" to={`/incidents/${incidentId}`} title={label} aria-label={label}>
                  <span>{text}</span>
                </Link>
              )}
            </li>
          )
        })}
      </ol>
      <p className="legend">
        <span>
          <TrustMark trust="ok" />
          {trustLabels.ok}: {days.length - suspect} ngày
        </span>
        <span>
          <TrustMark trust="suspect" />
          {trustLabels.suspect}: {suspect} ngày
        </span>
      </p>
    </>
  )
}
