import { Link } from 'react-router'
import { Block, Slab } from '../blocks/Blocks'
import { backToFront, cubeInTower, shape } from '../blocks/iso'
import './NotFoundPage.css'

const SIDE = 5
const HOLE = 2 // ô trống nằm chính giữa
const FIELD = Array.from({ length: SIDE ** 2 }, (_, index) => cubeInTower(index, SIDE))
  .filter(([x, , z]) => x !== HOLE || z !== HOLE)
  .toSorted(backToFront)

/** Đường dẫn sai cũng giống khóa mồ côi: trỏ tới một thứ không tồn tại. */
export default function NotFoundPage() {
  return (
    <div className="lost">
      <div className="lost-words">
        <h1>Không có trang này</h1>
        <p className="lead">
          Đường dẫn trỏ tới một trang không tồn tại. Trong dữ liệu cũng có lỗi giống vậy: đơn hàng trỏ tới một khách không
          có thật.
        </p>
        <div className="row">
          <Link className="btn" to="/overview">
            Mở trang Tổng quan
          </Link>
          <Link className="btn btn-line" to="/">
            Về trang đầu
          </Link>
        </div>
      </div>
      <svg className="lost-picture" viewBox="-5.4 -4.4 10.8 10.9" aria-hidden="true">
        <Slab from={[-0.5, -0.5]} to={[SIDE + 0.5, SIDE + 0.5]} />
        {FIELD.map((at) => (
          <Block key={at.join()} at={at} />
        ))}
        <path className="lost-hole" d={shape([HOLE, 1, HOLE], [3, 1, HOLE], [3, 1, 3], [HOLE, 1, 3])} />
        <path className="lost-line" d="M0 1.5V-1" />
        <g className="lost-block">
          <Block at={[HOLE, 3.3, HOLE]} className="block-wrong" />
        </g>
      </svg>
    </div>
  )
}
