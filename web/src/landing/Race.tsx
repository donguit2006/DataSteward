import { useEffect, useState } from 'react'

/** Đo trên 4,4 triệu dòng, 365 ngày, trung vị 3 lần: docs/hoc/giai-doan-13.md */
const FULL = 15.2
const ONE_DAY = 3.2

export function Race() {
  const [startedAt, setStartedAt] = useState<number>()
  const [passed, setPassed] = useState(0)

  useEffect(() => {
    if (startedAt === undefined) return
    let frame = requestAnimationFrame(function tick(now) {
      const seconds = Math.max(0, Math.min(FULL, (now - startedAt) / 1000))
      setPassed(seconds)
      if (seconds < FULL) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [startedAt])

  const started = startedAt !== undefined
  const running = started && passed < FULL
  const seconds = started ? passed : undefined
  const start = () => {
    setPassed(0)
    setStartedAt(performance.now())
  }

  return (
    <section className="race wrap" aria-labelledby="race-title">
      <div className="race-head">
        <h2 id="race-title">Thêm một ngày, không tính lại cả năm</h2>
        <p>
          Mỗi ô là một ngày trong kho 4,4 triệu dòng. Bấm chạy để xem hai cách cập nhật khi có thêm ngày mới, đúng với
          tốc độ đo được.
        </p>
        <button className="btn" onClick={start} disabled={running}>
          {running ? 'Đang chạy…' : started ? 'Chạy lại' : 'Chạy đua'}
        </button>
      </div>
      <Lane title="Tính lại từ đầu" total={FULL} seconds={seconds} from={0} />
      <Lane title="Chỉ tính ngày mới" total={ONE_DAY} seconds={seconds} from={364} />
      <p className="race-note">
        Trung vị của 3 lần đo trên một máy cá nhân, chỉ tính phần dbt xử lý. Tính cả lúc khởi động thì là 23,5 và 13,6
        giây.
      </p>
    </section>
  )
}

function Lane({ title, total, seconds, from }: { title: string; total: number; seconds?: number; from: number }) {
  const rows = window.innerWidth > 860 ? 5 : 15 // màn hình hẹp thì xếp nhiều hàng hơn để ô không quá nhỏ
  const done = seconds === undefined ? 0 : Math.min(1, seconds / total)
  const filled = from + Math.floor((365 - from) * done)
  const shown = seconds === undefined ? total : Math.min(seconds, total)
  const cells = (first: number, last: number) =>
    Array.from({ length: Math.max(0, last - first) }, (_, k) => {
      const n = first + k
      return `M${Math.floor(n / rows)} ${n % rows}h.8v.8h-.8z`
    }).join('')
  return (
    <div className="lane">
      <h3>{title}</h3>
      <p className="lane-time">
        {shown.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} <small>giây</small>
      </p>
      <svg viewBox={`0 0 ${Math.ceil(365 / rows)} ${rows}`} aria-hidden="true">
        <path className="lane-old" d={cells(0, from)} />
        <path className="lane-todo" d={cells(filled, 365)} />
        <path className="lane-done" d={cells(from, filled)} />
      </svg>
    </div>
  )
}
