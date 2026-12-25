import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Month } from './Month'

/**
 * Câu chuyện của tháng 10, cuộn tới đâu kể tới đó. Chữ nằm sẵn trong trang;
 * phần 3D khá nặng nên tải sau, và máy không chạy được 3D vẫn đọc được trọn câu chuyện.
 */
export function Story() {
  const ref = useRef<HTMLElement>(null)
  const [flat, setFlat] = useState(false)

  useEffect(() => {
    let stop: (() => void) | undefined
    let left = false
    import('./stage')
      .then(({ startStage }) => {
        if (!left) stop = startStage(ref.current!)
      })
      .catch(() => setFlat(true)) // không có WebGL: các cảnh xếp thành đoạn văn bình thường
    return () => {
      left = true
      stop?.()
    }
  }, [])

  return (
    <section className={flat ? 'story story-flat' : 'story'} ref={ref} aria-label="Chuyện của tháng 10">
      <div className="story-view">
        <div className="story-lens story-lens-top" aria-hidden="true" />
        <div className="story-lens story-lens-bottom" aria-hidden="true" />

        <div className="story-copy on">
          <h1>257 đơn hàng ở đây không có thật</h1>
          <p>DataSteward kiểm tra dữ liệu bán hàng mỗi ngày. Khi con số sai, agent AI đi tìm nguyên nhân.</p>
          <div className="row">
            <Link className="btn" to="/overview">
              Mở bản demo
            </Link>
            <a className="btn btn-line" href="#cach-tim">
              Xem cách tìm ra
            </a>
          </div>
        </div>
        {flat && <Month />}

        <div className="story-copy">
          <h2>Một file được nạp hai lần</h2>
          <p>
            Agent AI mở lịch sử nạp ngày 16/10 và thấy hai lần nạp có cùng mã kiểm tra{' '}
            <span className="nowrap">3e00d328549e</span>. Cả 257 mã đơn đều có đúng hai bản.
          </p>
        </div>

        <div className="story-copy">
          <h2>Bỏ bản trùng, doanh thu về đúng</h2>
          {/* Cảnh 3D cho số này chạy từ 1.190.398.000 về. Không có 3D thì chỉ hiện số đúng. */}
          <p className="story-sum">595.199.000 đ</p>
          <p>Khớp với số tiền khách đã trả. Người phụ trách duyệt kết luận rồi mới sửa.</p>
        </div>

        <div className="story-copy story-copy-wide">
          <h2>Ba ngày nữa cũng hỏng, mỗi ngày một kiểu</h2>
          <p>Nhìn doanh thu thì chỉ thấy ngày 21 là lạ. Hai ngày kia nhờ kiểm tra mới lộ ra.</p>
        </div>

        <div className="story-copy">
          <h2>Ngày 21, hơn nửa số đơn mất món hàng</h2>
          <p>
            File món hàng chỉ có 242 dòng, ngày thường khoảng 630. Doanh thu còn 221 triệu, khách đã trả 565 triệu.
          </p>
        </div>

        <div className="story-copy">
          <h2>Ngày 26, tiền nhỏ đi đúng 1.000 lần</h2>
          <p>
            File đơn hàng ghi tiền theo nghìn đồng mà không báo.
            {!flat && ' Khối nhỏ vẽ đúng tỉ lệ: thể tích bằng một phần nghìn khối thật.'}
          </p>
        </div>

        <div className="story-copy">
          <h2>Ngày 30, cột tiền bị đổi tên</h2>
          <p>
            Cột <code>amount</code> thành <code>paid_amount</code>. Cả 249 khoản thanh toán đọc ra ô trống, nên tiền thu
            về hiện là 0 đồng.
          </p>
        </div>

        <div className="story-copy">
          <h2>Nạp lại file đúng, sự cố tự đóng</h2>
          <p>Chỉ những ngày vừa sửa được tính lại rồi kiểm tra lại. Lỗi quay lại thì sự cố tự mở lại.</p>
        </div>

        {/* Nhãn kính đi theo các điểm trong cảnh 3D, do stage.ts điền chữ và đặt chỗ. */}
        {[0, 1, 2].map((index) => (
          <div className="story-tag glass" key={index} aria-hidden="true">
            <b />
            <span />
          </div>
        ))}
      </div>
      <i id="cach-tim" className="story-stop" />
    </section>
  )
}
