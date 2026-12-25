import { useState } from 'react'
import type { Incident, Investigation } from '../api/client'
import { incidentReport } from '../lib/report'

export function CopyReport({ incident, investigation }: { incident: Incident; investigation: Investigation }) {
  const [result, setResult] = useState<'copied' | 'blocked' | null>(null)
  const report = incidentReport(incident, investigation)
  // Trình duyệt chỉ cho chép tự động ở https hoặc localhost. Chỗ khác thì đưa chữ ra để chép tay.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report)
      setResult('copied')
    } catch {
      setResult('blocked')
    }
  }
  return (
    <section className="task" aria-label="Báo cáo sự cố">
      <h3>Báo cáo</h3>
      <p className="note">Gồm nguyên nhân, bằng chứng và việc cần làm, để gửi bên cung cấp dữ liệu.</p>
      <button className="btn btn-line btn-small" onClick={copy}>
        Chép báo cáo
      </button>
      {result === 'copied' && <p role="status">Đã chép, dán được ngay.</p>}
      {result === 'blocked' && (
        <label className="field">
          Trình duyệt không cho chép tự động. Hãy chép nội dung dưới đây:
          <textarea
            className="input"
            readOnly
            rows={8}
            value={report}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
    </section>
  )
}
