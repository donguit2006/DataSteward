import type { Run } from '../api/client'
import { Block } from '../blocks/Blocks'
import { iso } from '../blocks/iso'
import { Hollow } from '../blocks/Tower'
import { duration, stepLabels, stepSentence } from './words'
import './runs.css'

type StepName = Run['planned_steps'][number]
const stepOf = (run: Run, name: StepName) => run.steps.find((step) => step.step === name)

const [HALF] = iso(1, 0, 0)

/** Một khối là một bước: đặc là xong, cam là hỏng, nhấp nháy là đang chạy, khung rỗng là chưa chạy tới. */
function StepBlock({ status, level = 0 }: { status: Run['status'] | undefined; level?: number }) {
  if (status === undefined) return <Hollow side={1} from={level} to={level + 1} />
  const look = { running: 'step-live', failed: 'block-wrong', done: '' }[status]
  return <Block at={[0, level, 0]} className={look} />
}

/** Cả lần chạy thu nhỏ thành một chồng khối, bước đầu nằm dưới cùng. */
export function RunStack({ run }: { run: Run }) {
  const height = run.planned_steps.length
  return (
    <svg
      className="run-stack"
      viewBox={`${-HALF - 0.1} ${-height - 0.1} ${2 * HALF + 0.2} ${height + 1.2}`}
      style={{ aspectRatio: (2 * HALF + 0.2) / (height + 1.2) }}
      aria-hidden="true"
    >
      {run.planned_steps.map((name, level) => (
        <StepBlock key={name} status={stepOf(run, name)?.status} level={level} />
      ))}
    </svg>
  )
}

/** Từng bước của một lần chạy, đứng cạnh nhau theo thứ tự chạy. */
export function RunStages({ run }: { run: Run }) {
  return (
    <ol className="stages" aria-label="Các bước của lần chạy">
      {run.planned_steps.map((name) => {
        const step = stepOf(run, name)
        return (
          <li key={name}>
            <svg viewBox={`${-HALF - 0.1} -1.1 ${2 * HALF + 0.2} 2.2`} aria-hidden="true">
              <StepBlock status={step?.status} />
            </svg>
            <h3>{stepLabels[name]}</h3>
            <p>{step ? stepSentence(step) : run.status === 'running' ? 'Đợi tới lượt' : 'Không chạy tới'}</p>
            {step?.finished_at && <p className="stage-time">{duration(step.started_at, step.finished_at)}</p>}
          </li>
        )
      })}
    </ol>
  )
}
