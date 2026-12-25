import type { Incident, Investigation } from '../api/client'
import { causeLabels, confidenceLabels, formatDate, formatExpected, formatNumber, formatTime } from './labels'

/** Báo cáo dạng Markdown để gửi bên cung cấp dữ liệu hoặc dán vào phiếu công việc. */
export function incidentReport(incident: Incident, investigation: Investigation): string {
  const { root_cause_type: cause, root_cause_table: table, confidence, evidence, review } = investigation
  const verdict =
    review?.verdict === 'confirmed'
      ? 'Người duyệt đã xác nhận kết luận này.'
      : review?.verdict === 'rejected'
        ? 'Người duyệt đã BÁC BỎ kết luận này.'
        : 'Kết luận do agent đưa ra, CHƯA có người duyệt.'
  const sections = [
    `# ${incident.title}`,
    `Sự cố #${incident.incident_id}, dữ liệu ngày ${formatDate(incident.business_date)}.` +
      (incident.resolved_at ? ` Đã đóng lúc ${formatTime(incident.resolved_at)}.` : ''),
    '## Nguyên nhân',
    `**${causeLabels[cause ?? 'inconclusive']}**${table ? ` ở \`${table}\`` : ''}` +
      `${confidence ? `, độ tin cậy ${confidenceLabels[confidence]}` : ''}. ${verdict}`,
    investigation.summary,
    review?.note && `Ghi chú của người duyệt: ${review.note}`,
    ...list('## Bằng chứng', (evidence ?? []).map((item) => `${item.finding} (bước ${item.step_no})`)),
    ...list(
      '## Luật không đạt',
      incident.checks.map((check) => {
        const observed = check.observed_value === null ? 'không đo được' : `đo được ${formatNumber(check.observed_value)}`
        return `\`${check.check_name}\` ở \`${check.table_name}\`: ${observed}, cần ${formatExpected(check.expected)}`
      }),
    ),
    ...list(
      incident.resolved_at
        ? '## Bảng báo cáo từng bị ảnh hưởng, nay đã dùng được'
        : '## Bảng báo cáo không nên dùng số ngày này',
      incident.affected_tables.map((name) => `\`${name}\``),
    ),
    '## Đề xuất xử lý',
    investigation.suggested_fix,
  ]
  return sections.filter(Boolean).join('\n\n') + '\n'
}

const list = (heading: string, items: string[]) =>
  items.length > 0 ? [heading, items.map((item) => `- ${item}`).join('\n')] : []
