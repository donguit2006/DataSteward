import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, unwrap, type Quality } from '../api/client'
import { Empty, QueryState } from '../components/QueryState'
import { causeLabels, formatDate, formatDay, incidentStatusLabels } from '../lib/labels'
import { Measures } from '../quality/Measures'
import { Wall } from '../quality/Wall'
import { timeOpen } from '../quality/words'
import './QualityPage.css'

export default function QualityPage() {
  const query = useQuery({ queryKey: ['quality'], queryFn: () => unwrap(api.GET('/api/quality')) })
  if (query.data && query.data.days.length > 0) return <QualityView quality={query.data} />
  return (
    <div className="sky page-alone">
      <div className="wrap">
        <h1>Chất lượng dữ liệu</h1>
        <QueryState query={query}>
          {() => <Empty>Chưa có lần kiểm tra nào. Chạy pipeline một lần thì trang này mới có số.</Empty>}
        </QueryState>
      </div>
    </div>
  )
}

function QualityView({ quality }: { quality: Quality }) {
  const { days, passed_first_time: clean, rules } = quality
  return (
    <>
      <div className="sky">
        <div className="wrap">
          <h1>
            {clean === days.length
              ? `Cả ${days.length} ngày đều sạch ngay lần đầu`
              : `${clean} trên ${days.length} ngày sạch ngay lần đầu`}
          </h1>
          <p className="lead">
            Mỗi ngày, dữ liệu phải qua {rules.length} lượt kiểm tra. Mỗi khối dưới đây là một lượt: một luật, trên một bảng,
            trong một ngày.
          </p>
          <Wall quality={quality} />
        </div>
      </div>
      <div className="sheet">
        <div className="wrap">
          <Measures quality={quality} />
          <Incidents quality={quality} />
        </div>
      </div>
    </>
  )
}

/** Sự cố của các ngày này: vì sao xảy ra, và mất bao lâu mới xong. */
function Incidents({ quality: { days, incidents } }: { quality: Quality }) {
  const closed = incidents.filter((incident) => incident.minutes_open !== null)
  const causes = [...new Set(incidents.map((incident) => incident.root_cause_type))]
    .map((cause) => ({ cause, items: incidents.filter((incident) => incident.root_cause_type === cause) }))
    // Nhiều đứng trước, phần chưa rõ luôn nằm cuối.
    .toSorted((a, b) => Number(a.cause === null) - Number(b.cause === null) || b.items.length - a.items.length)
  return (
    <section aria-labelledby="causes-title">
      <div className="section-head">
        <h2 id="causes-title">
          {incidents.length === 0
            ? `${days.length} ngày này không có sự cố nào`
            : `${incidents.length} sự cố trong ${days.length} ngày này`}
        </h2>
      </div>
      {incidents.length > 0 && (
        <div className="quality-pair">
          <div>
            <h3>Nguyên nhân đã được người duyệt xác nhận</h3>
            <dl className="causes">
              {causes.map(({ cause, items }) => (
                <div key={cause}>
                  <dt>{cause === null ? 'Chưa xác nhận' : causeLabels[cause]}</dt>
                  <dd>
                    {items.map((incident) => (
                      <Link
                        key={incident.incident_id}
                        to={`/incidents/${incident.incident_id}`}
                        className={incident.status === 'resolved' ? 'cause-done' : ''}
                        aria-label={`Sự cố ngày ${formatDate(incident.business_date)}, ${incidentStatusLabels[incident.status].toLowerCase()}`}
                      >
                        {formatDay(incident.business_date)}
                      </Link>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="causes-legend">
              <span className="status status-wrong">Chưa xử lý xong</span>
              <span className="status">Đã xử lý</span>
            </p>
          </div>
          <div>
            <h3>Từ lúc phát hiện tới lúc đóng</h3>
            {closed.length === 0 ? (
              <p className="note">Chưa sự cố nào được đóng.</p>
            ) : (
              <dl className="closed">
                {closed.toReversed().map((incident) => (
                  <div key={incident.incident_id}>
                    <dt>
                      <Link to={`/incidents/${incident.incident_id}`}>Ngày {formatDate(incident.business_date)}</Link>
                    </dt>
                    <dd>{timeOpen(incident.minutes_open!)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
