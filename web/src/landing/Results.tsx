import { Link } from 'react-router'
import { Block } from '../blocks/Blocks'
import { useSeen } from '../lib/useSeen'
import { countRight, HARD_CASES } from './facts'

export function Results() {
  const [ref, seen] = useSeen<HTMLDivElement>(0.2)
  return (
    <section className="results wrap on-paper" id="ket-qua" aria-labelledby="results-title">
      <div className="results-head">
        <h2 id="results-title">38 ca khó, chấm từng ca một</h2>
        <p>
          Đúng là phải nói đúng cả loại lỗi lẫn bảng gây lỗi. Mỗi khối là một ca làm đúng, mỗi ô cam bỏ trống là một ca
          sai.
        </p>
      </div>

      <div className={seen ? 'results-rows seen' : 'results-rows'} ref={ref}>
        {HARD_CASES.map(({ method, name, faults, normal }) => (
          <div className={`results-row ${method === 'agent' ? 'results-main' : ''}`} key={method}>
            <h3>{name}</h3>
            <p className="results-score">
              {countRight(faults + normal)}
              <small>trên 38</small>
            </p>
            <Cases title="Có lỗi thật" marks={faults} />
            <Cases title="Ngày lạ, dữ liệu đúng" marks={normal} />
          </div>
        ))}
      </div>

      <div className="results-notes">
        <p>
          <b>Bộ luật hay đổ oan.</b> Nó bắt đúng cả 20 lỗi thật, nhưng trong 18 ngày lạ mà dữ liệu vẫn đúng thì nó đổ lỗi
          cho dữ liệu tới 16 ngày. Agent mở dữ liệu ra xem nên đúng 11 ngày.
        </p>
        <p>
          <b>AI không phải lúc nào cũng hơn.</b> Ở bộ 30 ca dễ, bộ luật đúng cả 30, agent đúng 28. Còn người viết SQL
          đúng hết vì đã biết trước đề.
        </p>
        <p>
          <b>Vì vậy vẫn cần người duyệt.</b> Agent sai 8 ca, trong đó 7 ca là ngày bán hàng khác thường.{' '}
          <Link to="/evaluation">Xem từng ca</Link>
        </p>
      </div>
    </section>
  )
}

function Cases({ title, marks }: { title: string; marks: string }) {
  const right = countRight(marks)
  return (
    <figure className="cases">
      <svg
        viewBox={`-0.95 -1.15 ${marks.length * 2.1} 2.3`}
        style={{ '--count': marks.length } as React.CSSProperties}
        role="img"
        aria-label={`${title}: đúng ${right} trên ${marks.length} ca`}
      >
        {marks.split('').map((mark, index) => (
          <g key={index} style={{ transform: `translateX(${index * 2.1}px)` }}>
            {mark === '1' ? (
              <Block
                at={[0, 0, 0]}
                className="block-drop"
                style={{ '--wait': `${index * 22}ms` } as React.CSSProperties}
              />
            ) : (
              <path className="case-hole" d="M0 0L.87 .5L0 1L-.87 .5Z" />
            )}
          </g>
        ))}
      </svg>
      <figcaption>
        {title}: <b>{right}</b> trên {marks.length}
      </figcaption>
    </figure>
  )
}
