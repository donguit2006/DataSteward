import { Link } from 'react-router'
import { docUrl, SOURCE_URL } from '../lib/links'
import { Month } from './Month'

const QUESTIONS = [
  {
    ask: 'Đây có phải dữ liệu của cửa hàng thật không?',
    answer:
      'Không. Khách hàng, sản phẩm và đơn hàng đều do chương trình sinh ra. Bốn ngày hỏng trong tháng 10 là lỗi cố ý cài vào để thử hệ thống.',
  },
  {
    ask: 'AI có tự sửa dữ liệu không?',
    answer:
      'Không. Agent chỉ đọc. Nó nêu nguyên nhân và cách sửa, còn người phụ trách mới là người nạp lại file đúng.',
  },
  {
    ask: 'Sao không viết sẵn luật if/else cho nhanh?',
    answer:
      'Với lỗi có dấu vết rõ ràng thì nên vậy: ở bộ 30 ca dễ, luật if/else đúng cả 30, còn agent đúng 28. Agent có ích khi hai nguyên nhân khác nhau gây ra cùng một cảnh báo.',
  },
  {
    ask: 'Mỗi lần điều tra tốn bao nhiêu?',
    answer: 'Khoảng một phút và 0,025 USD, tính theo giá niêm yết của mô hình solar-pro-4.',
  },
  {
    ask: 'Bản demo trên web có chạy AI trực tiếp không?',
    answer:
      'Không. Bản demo phát lại những lần điều tra đã lưu, và không ghi gì được. Muốn tự bấm điều tra thì tải mã nguồn về chạy trên máy.',
  },
  {
    ask: 'Muốn chạy trên máy mình thì cần gì?',
    answer:
      'Chỉ cần Docker. Chưa có khóa API thì chọn chế độ kịch bản viết sẵn để xem giao diện, chế độ này không gọi AI.',
  },
]

export function Faq() {
  return (
    <section className="faq wrap" aria-labelledby="faq-title">
      <h2 id="faq-title">Hỏi đáp</h2>
      <div className="faq-list">
        {QUESTIONS.map(({ ask, answer }) => (
          <details key={ask} name="faq">
            <summary>{ask}</summary>
            <p>{answer}</p>
          </details>
        ))}
        <p className="note">
          Cách chạy từng bước nằm trong <a href={docUrl('README.md#chạy-thử')}>phần Chạy thử của mã nguồn</a>.
        </p>
      </div>
    </section>
  )
}

export function Ending() {
  return (
    <section className="ending on-night" aria-labelledby="ending-title">
      <div className="wrap">
        <h2 id="ending-title">Tự mở tháng 10 ra xem</h2>
        <p>Bốn ngày hỏng vẫn đang chờ người duyệt. Bạn đọc từng bước điều tra rồi tự xem kết luận có đúng không.</p>
        <Month />
        <div className="row">
          <Link className="btn btn-light" to="/overview">
            Mở bản demo
          </Link>
          <a className="btn btn-line" href={SOURCE_URL}>
            Xem mã nguồn
          </a>
        </div>
      </div>
    </section>
  )
}
