type Tone = 'good' | 'warning' | 'critical' | 'neutral' | 'active'

const ICONS: Record<Tone, string> = { good: '✓', warning: '!', critical: '✕', neutral: '–', active: '●' }

const TONES: Record<string, Tone> = {
  open: 'critical',
  investigating: 'active',
  awaiting_review: 'warning',
  confirmed: 'active', // biết nguyên nhân, dữ liệu chưa sửa
  rejected: 'neutral',
  resolved: 'good',
  running: 'active',
  done: 'good',
  failed: 'critical',
}

/** Trạng thái luôn có biểu tượng và chữ, không chỉ dựa vào màu. */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  const tone = TONES[status] ?? 'neutral'
  return (
    <span className={`badge badge-${tone}`}>
      <span aria-hidden="true">{ICONS[tone]}</span> {label}
    </span>
  )
}
