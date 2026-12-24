import type { Investigation } from '../api/client'
import { causeLabels, confidenceLabels } from '../lib/labels'
import { CodeText } from './CodeText'

export function ConclusionCard({ investigation }: { investigation: Investigation }) {
  const { root_cause_type: cause, root_cause_table: table, evidence } = investigation
  if (!cause) return null
  return (
    <section className="card conclusion" aria-label="Kết luận">
      <p className="card-label">Kết luận của agent</p>
      <h2>{causeLabels[cause]}</h2>
      <p className="conclusion-meta">
        {table && <code>{table}</code>}
        {investigation.confidence && <span>Độ tin cậy {confidenceLabels[investigation.confidence]}</span>}
      </p>
      <p>
        <CodeText text={investigation.summary} />
      </p>
      {evidence && evidence.length > 0 && (
        <>
          <h3>Bằng chứng</h3>
          <ul className="evidence">
            {evidence.map((item, index) => (
              <li key={index}>
                <a href={`#step-${item.step_no}`}>Bước {item.step_no}</a> <CodeText text={item.finding} />
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Đề xuất xử lý</h3>
      <p>
        <CodeText text={investigation.suggested_fix} />
      </p>
    </section>
  )
}
