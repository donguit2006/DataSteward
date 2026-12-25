import { Link, useLocation } from 'react-router'
import type { Investigation } from '../api/client'
import { CodeText } from '../components/CodeText'
import { causeLabels, confidenceLabels } from '../lib/labels'

/** Phần của một kết luận mà hồ sơ sự cố và trang đánh giá đều có. */
export type Finding = Pick<Investigation, 'summary' | 'evidence' | 'suggested_fix' | 'root_cause_table'> & {
  root_cause_type: string | null
  confidence: string | null
}

/** `name` phải trùng với `name` của Steps thì bấm vào bằng chứng mới mở đúng bước. */
export function Conclusion({ finding, name = 'step' }: { finding: Finding; name?: string }) {
  const { search } = useLocation()
  const { root_cause_type: cause, root_cause_table: table, evidence, confidence } = finding
  return (
    <section className="conclusion" aria-label="Kết luận">
      <p className="step-count">Kết luận của agent</p>
      <h3>{causeLabels[cause ?? 'inconclusive'] ?? cause}</h3>
      <p className="conclusion-where">
        {table && (
          <>
            Ở bảng <code>{table}</code>
          </>
        )}
        {confidence && `${table ? ', đ' : 'Đ'}ộ tin cậy ${confidenceLabels[confidence]}`}
      </p>
      <p>
        <CodeText text={finding.summary} />
      </p>
      {evidence && evidence.length > 0 && (
        <>
          <h4>Bằng chứng</h4>
          <ul className="evidence">
            {evidence.map((item, index) => (
              <li key={index}>
                <Link to={{ search, hash: `#${name}-${item.step_no}` }} replace>
                  Bước {item.step_no}
                </Link>
                <span>
                  <CodeText text={item.finding} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {finding.suggested_fix && (
        <>
          <h4>Đề xuất xử lý</h4>
          <p>
            <CodeText text={finding.suggested_fix} />
          </p>
        </>
      )}
    </section>
  )
}
