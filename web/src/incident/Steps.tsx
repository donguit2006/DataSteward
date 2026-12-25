import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import type { Step } from '../api/client'
import { formatNumber, toolLabels } from '../lib/labels'
import { StepDetail } from './StepDetail'
import './Steps.css'

type Props = {
  steps: Step[]
  /** Chữ đứng trước số bước ở sau dấu # của địa chỉ. Trang có nhiều hồ sơ thì mỗi hồ sơ một chữ. */
  name?: string
  /** Lúc bắt đầu điều tra, để tính mỗi bước mất bao lâu. */
  startedAt?: string
  /** Agent còn đang nghĩ bước tiếp theo. */
  pending?: boolean
  conclusion?: ReactNode
  /** Vài dòng nhỏ dưới danh sách bước, ví dụ model và số token. */
  foot?: ReactNode
  onPick?: () => void
}

/**
 * Hồ sơ điều tra: bên trái là các bước, bên phải là nội dung của bước đang chọn.
 * Bước đang chọn nằm sau dấu # của địa chỉ, nên gửi link là người nhận mở đúng bước đó.
 */
export function Steps({ steps, name = 'step', startedAt, pending = false, conclusion, foot, onPick }: Props) {
  const { hash } = useLocation()
  const root = useRef<HTMLDivElement>(null)
  const selectedLink = useRef<HTMLAnchorElement>(null)
  // Mở từ một đường link thì cuộn tới hồ sơ. Đang xem mà đổi bước thì chỉ cuộn khi bước đó bị khuất.
  const arrived = useRef(false)
  useEffect(() => {
    if (hash.startsWith(`#${name}-`)) {
      if (arrived.current) selectedLink.current?.scrollIntoView({ block: 'nearest' })
      else root.current?.scrollIntoView()
    }
    arrived.current = true
  }, [hash, name])

  // Lần nộp được nhận chính là phần kết luận, không cần hiện hai lần.
  const listed = conclusion ? steps.filter((step) => step.tool_name !== 'submit_conclusion' || step.error) : steps
  const chosen = listed.find((step) => hash === `#${name}-${step.step_no}`)
  const shown = chosen ?? (conclusion ? null : listed.at(-1))
  const clock = startedAt === undefined ? null : timeline(steps, startedAt, pending)

  return (
    <div
      className="steps on-night"
      ref={root}
      style={{ '--rows': listed.length + (pending ? 1 : 0) + (conclusion ? 1 : 0) } as CSSProperties}
    >
      <ol>
        {listed.map((step) => (
          <li key={step.step_no}>
            <StepLink
              hash={`#${name}-${step.step_no}`}
              selected={shown === step}
              ref={shown === step ? selectedLink : undefined}
              bar={clock?.get(step.step_no)}
              wrong={step.error !== null}
              onPick={onPick}
            >
              <b>{step.step_no}</b>
              <span>
                {toolLabels[step.tool_name] ?? step.tool_name} <code>{targetOf(step)}</code>
              </span>
            </StepLink>
            {shown === step && (
              <div className="step-detail">
                <StepDetail step={step} />
              </div>
            )}
          </li>
        ))}
        {pending && (
          <li className="step-pending" role="status">
            Agent đang suy nghĩ bước {steps.length + 1}
          </li>
        )}
        {conclusion && (
          <li>
            <StepLink
              hash={`#${name}-end`}
              selected={shown === null}
              ref={shown === null ? selectedLink : undefined}
              bar={clock?.get(steps.at(-1)?.step_no ?? 0)}
              onPick={onPick}
            >
              <b aria-hidden="true" className="step-end" />
              <span>Kết luận</span>
            </StepLink>
            {shown === null && <div className="step-detail">{conclusion}</div>}
          </li>
        )}
      </ol>
      {pending && steps.length === 0 && (
        <p className="step-detail step-waiting">Mỗi bước sẽ hiện ở đây: agent nghi ngờ gì, hỏi gì và nhận lại gì.</p>
      )}
      {foot && <div className="step-foot">{foot}</div>}
    </div>
  )
}

type Bar = { from: number; part: number; seconds: number }

/** Mỗi bước bắt đầu khi bước trước xong. Phần lớn thời gian là lúc chờ LLM trả lời. */
function timeline(steps: Step[], startedAt: string, pending: boolean) {
  const seconds = (time: string) => (Date.parse(time) - Date.parse(startedAt)) / 1000
  const ends = steps.map((step) => seconds(step.created_at))
  const total = Math.max(1, ...ends) * (pending ? 1.2 : 1)
  const bars = steps.map((step, index): [number, Bar] => {
    const start = ends[index - 1] ?? 0
    return [step.step_no, { from: start / total, part: (ends[index] - start) / total, seconds: ends[index] - start }]
  })
  return new Map(bars)
}

/** Bảng hoặc model mà bước này hỏi tới. */
function targetOf({ tool_args: { query, table, model } }: Step) {
  if (typeof query === 'string') return query.match(/\bfrom\s+([\w.]+)/i)?.[1]
  return [table, model].find((value) => typeof value === 'string') as string | undefined
}

function StepLink({
  hash,
  selected,
  ref,
  bar,
  wrong = false,
  onPick,
  children,
}: {
  hash: string
  selected: boolean
  ref?: React.Ref<HTMLAnchorElement>
  bar?: Bar
  wrong?: boolean
  onPick?: () => void
  children: ReactNode
}) {
  const { search } = useLocation()
  return (
    <Link
      className={`step-link ${wrong ? 'step-link-wrong' : ''}`}
      to={{ search, hash }}
      replace
      ref={ref}
      aria-current={selected ? 'step' : undefined}
      onClick={onPick}
    >
      {children}
      {bar && (
        <>
          <span className="step-seconds">{formatNumber(Math.round(bar.seconds * 10) / 10)} giây</span>
          <i style={{ '--from': bar.from, '--part': bar.part } as CSSProperties} aria-hidden="true" />
        </>
      )}
    </Link>
  )
}
