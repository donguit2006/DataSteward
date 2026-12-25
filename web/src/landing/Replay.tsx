import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { SqlBlock } from '../components/SqlBlock'
import { formatNumber } from '../lib/labels'
import { useSeen } from '../lib/useSeen'
import { LOADS, QUERY, STEP_SECONDS } from './facts'

/*
  Phát lại lần điều tra thật của sự cố ngày 16/10/2026.
  Câu hỏi và lời giải thích viết lại cho dễ hiểu; công cụ, bảng kết quả và thời gian giữ nguyên.
*/
const STEPS: { question: string; answer: string; tool: string; result?: ReactNode }[] = [
  {
    question: 'File đơn hàng được nạp mấy lần?',
    answer: 'Hai lần. Cả hai có cùng mã kiểm tra, tức là cùng một file, giống nhau tới từng ký tự.',
    tool: 'get_load_history raw.orders',
    result: <Loads rows={LOADS.orders} />,
  },
  {
    question: 'File món hàng có bị vậy không?',
    answer: 'Không. Mỗi ngày chỉ nạp một lần.',
    tool: 'get_load_history raw.order_items',
    result: <Loads rows={LOADS.order_items} />,
  },
  {
    question: 'Còn file thanh toán?',
    answer: 'Cũng một lần. Vậy lỗi chỉ nằm ở đơn hàng.',
    tool: 'get_load_history raw.payments',
    result: <Loads rows={LOADS.payments} />,
  },
  {
    question: 'Đơn hàng có lặp lại thật không?',
    answer: 'Có. Agent tự viết câu truy vấn này, và mã đơn nào hiện ra cũng có đúng hai bản.',
    tool: 'run_sql',
    result: (
      <>
        <SqlBlock sql={QUERY} />
        <table>
          <thead>
            <tr>
              <th>order_id</th>
              <th className="number">copies</th>
            </tr>
          </thead>
          <tbody>
            {['202610160001', '202610160002'].map((id) => (
              <tr key={id} className="replay-wrong">
                <td>{id}</td>
                <td className="number">2</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="replay-more">và 8 dòng nữa</p>
      </>
    ),
  },
  {
    question: 'Nộp kết luận',
    answer: 'File đơn hàng bị nạp hai lần. Bằng chứng nào cũng phải trỏ về một bước đã chạy, trỏ sai là bị trả lại.',
    tool: 'submit_conclusion',
  },
]

const SPEED = 3 // phát nhanh gấp 3 lần thật

export function Replay() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(true)
  const step = STEPS[current]
  const pick = (index: number) => {
    setCurrent(index)
    setPlaying(false)
  }
  const finished = current === STEPS.length - 1

  return (
    <section className="replay on-night" id="dieu-tra" aria-labelledby="replay-title">
      <div className="wrap">
        <div className="replay-head">
          <h2 id="replay-title">Agent không nói suông</h2>
          <p>
            Đây là lần điều tra thật của ngày 16/10, từ lúc bấm nút tới lúc có kết luận mất 33 giây. Bấm vào từng đoạn để
            xem agent đã hỏi gì và nhận lại gì.
          </p>
        </div>

        <div
          className={`replay-box ${seen && playing && !finished ? 'replay-playing' : ''}`}
          ref={ref}
          style={{ '--step': current } as CSSProperties}
        >
          <ol className="replay-track" aria-label="Các bước điều tra">
            {STEPS.map(({ question }, index) => {
              const at = STEP_SECONDS[index] // giây thứ mấy thì bước này xong
              const seconds = at - (STEP_SECONDS[index - 1] ?? 0)
              return (
                <li key={at} style={{ flexGrow: seconds }}>
                  <button
                    aria-current={index === current ? 'step' : undefined}
                    aria-label={`Bước ${index + 1}: ${question}`}
                    className={index < current ? 'done' : ''}
                    onClick={() => pick(index)}
                  >
                    <i
                      style={{ animationDuration: `${seconds / SPEED}s` }}
                      onAnimationEnd={() => setCurrent(Math.min(index + 1, STEPS.length - 1))}
                    />
                    <span>{at.toLocaleString('vi-VN')} giây</span>
                  </button>
                </li>
              )
            })}
          </ol>

          <div className="replay-step" key={current}>
            <div className="replay-words">
              <p className="replay-count">Bước {current + 1}</p>
              <h3>{step.question}</h3>
              <p>{step.answer}</p>
              <button
                className="btn btn-line btn-small"
                onClick={() => {
                  if (finished) setCurrent(0)
                  setPlaying(finished || !playing)
                }}
              >
                {finished ? 'Xem lại từ đầu' : playing ? 'Tạm dừng' : 'Phát tiếp'}
              </button>
            </div>
            <div className="replay-result">
              <p className="replay-tool">
                <code>{step.tool}</code>
              </p>
              {step.result ?? <Conclusion onPick={pick} />}
            </div>
          </div>
        </div>

        <p className="replay-note">
          Câu hỏi và lời giải thích được viết lại cho dễ đọc. Câu truy vấn, kết quả và thời gian là của lần chạy thật.
        </p>

        <h3 className="limits-title">Ba việc agent không làm được</h3>
        <dl className="limits">
          <dt>Sửa dữ liệu</dt>
          <dd>Tài khoản database của agent chỉ có quyền đọc. Câu lệnh nào không phải SELECT đều bị chặn trước khi chạy.</dd>
          <dt>Xem trước đáp án</dt>
          <dd>Đáp án của các ca thử nằm ở vùng dữ liệu mà agent không có quyền mở.</dd>
          <dt>Tự quyết</dt>
          <dd>
            Kết luận nào cũng chờ người phụ trách xác nhận hoặc bác bỏ. <Link to="/incidents/1">Xem hồ sơ ngày 16/10</Link>
          </dd>
        </dl>
      </div>
    </section>
  )
}

function Loads({ rows }: { rows: { id: number; date: string; rows: number; checksum: string; wrong: boolean }[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Ngày</th>
          <th>Lần nạp</th>
          <th className="number">Số dòng</th>
          <th>Mã kiểm tra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((load) => (
          <tr key={load.id} className={load.wrong ? 'replay-wrong' : ''}>
            <td>{load.date}</td>
            <td>{load.id}</td>
            <td className="number">{formatNumber(load.rows)}</td>
            <td>
              <code>{load.checksum}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Conclusion({ onPick }: { onPick: (index: number) => void }) {
  const evidence = [
    { step: 1, text: 'raw.orders ngày 16/10 có hai lần nạp, 78 và 81, cùng mã kiểm tra, cùng 257 dòng.' },
    { step: 2, text: 'Món hàng và thanh toán chỉ nạp một lần.' },
    { step: 4, text: 'Mỗi mã đơn của ngày 16/10 có đúng hai bản.' },
  ]
  return (
    <div className="replay-conclusion">
      <p>
        <b>Nạp trùng</b> ở bảng <code>raw.orders</code>, độ tin cậy cao
      </p>
      <ul>
        {evidence.map(({ step, text }) => (
          <li key={step}>
            <button onClick={() => onPick(step - 1)}>Bước {step}</button>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
