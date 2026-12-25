import { useMemo, useState, type CSSProperties } from 'react'
import { Block } from '../blocks/Blocks'
import { backToFront, cubeInTower, iso, shape, type Cube } from '../blocks/iso'

/*
  Hai ca có thật trong bộ đánh giá: h13 là ngày vắng khách, h15 là file bị thiếu đơn.
  Ở đây rút gọn thành hai ngày cùng còn 102 đơn, so với 256 đơn của ngày thường.
*/
const USUAL = 256
const LEFT = 102
const BOARD = 16 // bảng 16 x 16 ô, mỗi ô là một số thứ tự đơn trong ngày

/** Ô của đơn số n (đếm từ 0) trên bảng. */
const tileOf = (n: number): Cube => [(n % BOARD) - BOARD / 2, 0, Math.floor(n / BOARD) - BOARD / 2]

/** 102 số còn lại sau khi file bị mất đơn rải rác, lúc nào mở trang cũng giống nhau. */
const KEPT = Array.from({ length: USUAL }, (_, n) => [Math.sin(n * 127.1 + 3.7) * 43758.5453, n])
  .map(([value, n]) => [value - Math.floor(value), n])
  .toSorted((a, b) => a[0] - b[0])
  .slice(0, LEFT)
  .map(([, n]) => n)

const DAYS = [
  {
    name: 'Ngày A',
    numbers: Array.from({ length: LEFT }, (_, n) => n),
    wrong: false,
    title: 'Vắng khách thật',
    text: 'Đơn số 1 tới số 102, không thiếu số nào. Cửa hàng bán ít, dữ liệu vẫn đúng.',
  },
  {
    name: 'Ngày B',
    numbers: KEPT,
    wrong: true,
    title: 'Mất dữ liệu',
    text: 'Số đơn nhảy cóc, thiếu 154 số ở giữa. Đơn có bán, nhưng file gửi sang bị sót.',
  },
]

export function Quiz() {
  const [choice, setChoice] = useState<number>()
  const [open, setOpen] = useState(false)
  const choose = (index: number) => {
    setChoice(index)
    setOpen(true)
  }
  return (
    <section className="quiz wrap on-paper" aria-labelledby="quiz-title">
      <div className="quiz-head">
        <h2 id="quiz-title">{'Cùng một cảnh\u00a0báo, chưa chắc là lỗi'}</h2>
        <p>
          Hai ngày dưới đây đều chỉ còn 102 đơn, trong khi ngày thường có 256. Một ngày vắng khách thật, một ngày bị mất
          dữ liệu. Bạn đoán ngày nào mất?
        </p>
      </div>
      <div className="quiz-days">
        {DAYS.map((day, index) => (
          <div className="quiz-day" key={day.name}>
            <Board {...day} open={open} />
            {choice === undefined ? (
              <button className="btn" onClick={() => choose(index)}>
                {day.name} mất dữ liệu
              </button>
            ) : (
              <div className="quiz-answer">
                <h3 className={day.wrong ? 'status status-wrong' : 'status'}>
                  {day.name}: {day.title.toLowerCase()}
                </h3>
                <p>{day.text}</p>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="quiz-result" aria-live="polite">
        {choice !== undefined && (
          <>
            <p>
              <b>{DAYS[choice].wrong ? 'Bạn đoán đúng.' : 'Chưa đúng, ngày B mới mất dữ liệu.'}</b> Chỉ đếm số đơn thì
              không ai phân biệt được. Phải mở dữ liệu ra, đọc từng số đơn. Đó là việc agent làm.
            </p>
            <button className="btn btn-line btn-small" onClick={() => setOpen(!open)}>
              {open ? 'Xếp chồng lại' : 'Trải ra theo số đơn'}
            </button>
          </>
        )}
      </div>
    </section>
  )
}

const SIDE = 6 // đáy tháp 6 x 6, giống các tháp ở đầu trang

function Board({ name, numbers, wrong, open }: { name: string; numbers: number[]; wrong: boolean; open: boolean }) {
  // Xếp cả hai danh sách theo thứ tự từ xa tới gần rồi ghép cặp, nên lúc nào khối gần cũng che khối xa.
  const pairs = useMemo(() => {
    const tiles = numbers.map(tileOf).toSorted(backToFront)
    const tower = numbers
      .map((_, n): Cube => {
        const [x, y, z] = cubeInTower(n, SIDE)
        return [x - SIDE / 2, y, z - SIDE / 2]
      })
      .toSorted(backToFront)
    return tiles.map((tile, index) => [tower[index], tile] as const)
  }, [numbers])
  const missing = Array.from({ length: USUAL }, (_, n) => n).filter((n) => !numbers.includes(n))
  const layers = USUAL / SIDE ** 2
  const [low, high] = [-SIDE / 2, SIDE / 2]

  return (
    <svg
      className={`quiz-board ${open ? 'quiz-open' : ''}`}
      viewBox="-14 -11.2 28 20.4"
      role="img"
      aria-label={
        !open
          ? `${name}: 102 đơn xếp thành tháp, chưa tới một nửa chiều cao của ngày thường`
          : wrong
            ? `${name}: 102 đơn nằm rải rác trên bảng 256 số, có 154 chỗ trống xen giữa`
            : `${name}: 102 đơn nằm liền nhau từ số 1 tới số 102`
      }
    >
      <path className="quiz-tiles" d={Array.from({ length: USUAL }, (_, n) => tilePath(n)).join('')} />
      {wrong && <path className="quiz-holes" d={missing.map(tilePath).join('')} />}
      <path
        className="quiz-frame"
        d={[
          shape([low, layers, low], [high, layers, low], [high, layers, high], [low, layers, high]),
          shape([low, 0, high], [high, 0, high], [high, layers, high], [low, layers, high]),
          shape([high, 0, low], [high, 0, high], [high, layers, high], [high, layers, low]),
        ].join('')}
      />
      <text className="quiz-frame-label" y={iso(high, layers, low)[1]}>
        <tspan x={iso(high, layers, low)[0] + 0.7}>ngày thường</tspan>
        <tspan x={iso(high, layers, low)[0] + 0.7} dy="1.25em">
          256 đơn
        </tspan>
      </text>
      {pairs.map(([tower, tile], index) => {
        const [x, y] = iso(...(open ? tile : tower))
        const wait = `${((index * 37) % LEFT) * 6}ms`
        return (
          <g className="quiz-x" key={index} style={{ transform: `translateX(${x}px)`, '--wait': wait } as CSSProperties}>
            <g className="quiz-y" style={{ transform: `translateY(${y}px)` }}>
              <Block at={[0, 0, 0]} />
            </g>
          </g>
        )
      })}
      <g className="quiz-numbers">
        <text x="0" y={iso(-8, 0, -8)[1] - 1.4} textAnchor="middle">
          đơn số 1
        </text>
        <text x="0" y={iso(8, 0, 8)[1] + 1} textAnchor="middle">
          số 256
        </text>
      </g>
    </svg>
  )
}

function tilePath(n: number) {
  const [x, , z] = tileOf(n)
  const gap = 0.12
  return shape([x + gap, 0, z + gap], [x + 1 - gap, 0, z + gap], [x + 1 - gap, 0, z + 1 - gap], [x + gap, 0, z + 1 - gap])
}
