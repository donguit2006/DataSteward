import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { docUrl, SOURCE_URL } from '../lib/links'
import { useScrollToHash } from '../lib/useScrollToHash'
import { SiteFooter } from '../shell/SiteFooter'
import { LAYERS } from './layers'
import { Machine } from './Machine'
import './AboutPage.css'

const CHOICES = [
  {
    choice: 'Giữ nguyên dữ liệu gốc',
    gain: 'Nguồn đổi tên cột thì việc nạp không gãy, và luôn còn bản gốc để tìm nguyên nhân.',
    cost: 'Phải thêm một tầng để đổi kiểu. Lỗi chỉ lộ ra ở bước kiểm tra, không chặn được ngay lúc nạp.',
  },
  {
    choice: 'Chỉ tính lại ngày có thay đổi',
    gain: 'Với 4,4 triệu dòng, thêm một ngày mới thì phần tính toán mất 3,2 giây thay vì 15,2 giây.',
    cost: 'Code phức tạp hơn. Khi cần tính lại toàn bộ thì chậm hơn cách cũ khoảng 5 giây.',
  },
  {
    choice: 'Tự viết vòng lặp agent',
    gain: 'Vòng lặp ngắn, nên tự viết thì hiểu rõ, dễ kiểm thử và lưu lại được từng bước.',
    cost: 'Phải tự lo những phần mà framework làm sẵn, như kết nối từng nhà cung cấp LLM.',
  },
  {
    choice: 'So agent với cách đơn giản hơn',
    gain: 'Biết được khi nào thật sự cần tới AI, và khi nào vài câu SQL là đủ.',
    cost: 'Phải chấp nhận kết quả bất lợi: ở bộ 30 ca chính, luật if/else đúng 30, agent đúng 28.',
  },
]

const RUNNING = [
  {
    name: 'Dagster',
    text: 'chạy cả chuỗi theo từng ngày, và chạy lại được ngày bất kỳ mà không sinh dòng trùng. Lịch chạy mỗi sáng có sẵn nhưng đang tắt, vì ở đây không có cửa hàng thật gửi file. Lần nào chạy cũng được ghi lại, chạy hỏng thì báo tin.',
  },
  { name: 'Docker Compose', text: 'bật database, API, web và Dagster bằng một lệnh.' },
  {
    name: 'GitHub Actions',
    text: 'chạy hơn 750 test mỗi lần đẩy code. Không test nào gọi LLM thật, nên không tốn tiền và không lúc đúng lúc sai.',
  },
]

const LIMITS = [
  'Dữ liệu và lỗi đều do chương trình sinh ra. Kết quả đo không nói lên độ chính xác trên dữ liệu thật.',
  'Agent mới được chấm với một mô hình, mỗi ca một lần. Chưa ai chấm tay phần giải thích của nó.',
  '17 trên 68 kết luận của agent có lẫn từ tiếng Trung, Hàn hoặc Nga.',
  'Chỉ nhận ra năm loại lỗi: nạp trùng, thiếu dữ liệu, đổi cấu trúc, sai đơn vị và khóa mồ côi.',
  'Tin báo sự cố mới thử với máy chủ giả, chưa gửi tới Slack hay Discord thật.',
  'Đăng nhập bằng Google mới thử với máy chủ giả, chưa thử với Google thật.',
  'Ai đăng ký được là điều tra, duyệt, đóng sự cố và chạy lại pipeline được. Chưa phân quyền theo vai trò.',
]

const STORED = [
  { what: 'Họ và tên', who: 'Mọi người xem trang, ở cạnh sự cố bạn đã điều tra, duyệt, đóng và lần chạy bạn đã bấm.' },
  {
    what: 'Email, số điện thoại, nơi làm việc, công việc, và có nhận thư báo sự cố không',
    who: 'Bạn, và người quản lý máy chủ vì họ đọc được database.',
  },
  { what: 'Mật khẩu', who: 'Không ai. Máy chủ chỉ giữ mã băm, từ đó không đổi ngược lại thành mật khẩu được.' },
  { what: 'Thiết bị đang đăng nhập', who: 'Bạn. Tự mất sau 7 ngày không dùng, lâu nhất là 30 ngày.' },
]

const READING = [
  { path: 'README.md', name: 'README', text: 'Dự án làm gì, kết quả đo và cách chạy trên máy bạn' },
  { path: 'docs/02-kien-truc.md', name: 'Kiến trúc', text: 'Các phần ghép với nhau ra sao' },
  { path: 'docs/quyet-dinh.md', name: 'Các quyết định', text: 'Vì sao chọn cách này mà không chọn cách khác' },
  { path: 'docs/danh-gia.md', name: 'Cách chấm điểm', text: 'Dựng ca, chấm và chạy lại kết quả' },
]

export default function AboutPage() {
  const [words, active] = useActiveLayer()
  useScrollToHash()
  return (
    <>
      <div className="journey">
        <div className="journey-view">
          <Machine active={active} />
        </div>
        <div className="journey-words" ref={words}>
          <header data-layer={-1}>
            <h1>Bên trong DataSteward</h1>
            <p className="lead">
              Đây là đồ án cá nhân về kỹ thuật dữ liệu: đưa file bán hàng vào báo cáo, tự phát hiện ngày nào hỏng, rồi để
              một agent AI tìm nguyên nhân.
            </p>
            <p className="lead">Cuộn xuống để đi theo 257 đơn bị nạp trùng qua từng tầng, tới lúc được sửa.</p>
          </header>
          <ol>
            {LAYERS.map(({ name, title, text, story, tools, code }, index) => (
              <li key={name} data-layer={index} className={index === active ? 'journey-on' : ''}>
                <h2>{title}</h2>
                <p>{text}</p>
                <p className="journey-story">{story}</p>
                <p className="journey-code">
                  {tools}, xem code ở <a href={docUrl(code)}>{code}</a>
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="about-paper">
        <div className="wrap">
          <section aria-labelledby="choices-title">
            <h2 id="choices-title">Bốn lựa chọn và cái giá của chúng</h2>
            <div className="choices">
              {CHOICES.map(({ choice, gain, cost }) => (
                <article key={choice}>
                  <h3>{choice}</h3>
                  <div>
                    <h4>Được gì</h4>
                    <p>{gain}</p>
                  </div>
                  <div className="choice-cost">
                    <h4>Mất gì</h4>
                    <p>{cost}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="about-split" aria-labelledby="running-title">
            <h2 id="running-title">Phần chạy phía sau</h2>
            <dl className="running">
              {RUNNING.map(({ name, text }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="about-split" aria-labelledby="limits-title">
            <h2 id="limits-title">Những gì chưa làm được</h2>
            <ul className="about-limits">
              {LIMITS.map((limit) => (
                <li key={limit}>{limit}</li>
              ))}
            </ul>
          </section>

          <section className="about-split" aria-labelledby="tai-khoan">
            <h2 id="tai-khoan">Tài khoản lưu những gì</h2>
            <div>
              <dl className="running">
                {STORED.map(({ what, who }) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <dd>{who}</dd>
                  </div>
                ))}
              </dl>
              <p className="note stored-note">
                Đăng ký dở mà không nhập mã thì thông tin chỉ nằm lại tạm: quá một giờ, có người xin mã tiếp theo là nó
                bị xóa. Muốn xóa hết thì vào{' '}
                <Link to="/account">trang Tài khoản</Link>, mục cuối cùng. Những việc bạn đã làm vẫn còn, chỉ không
                còn tên bạn.
              </p>
            </div>
          </section>

          <section className="about-split" aria-labelledby="reading-title">
            <h2 id="reading-title">Đọc tiếp</h2>
            <ul className="reading">
              {READING.map(({ path, name, text }) => (
                <li key={path}>
                  <a href={docUrl(path)}>
                    <b>{name}</b>
                    {text}
                  </a>
                </li>
              ))}
            </ul>
          </section>

          <div className="row about-end">
            <Link className="btn" to="/overview">
              Mở bản demo
            </Link>
            <a className="btn btn-line" href={SOURCE_URL}>
              Xem mã nguồn
            </a>
          </div>
        </div>
      </div>
      <SiteFooter />
    </>
  )
}

/** Đoạn chữ nào đi qua vạch ngang ở 60% chiều cao màn hình thì tầng của đoạn đó được phóng to. */
function useActiveLayer() {
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(-1)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (isIntersecting) setActive(Number((target as HTMLElement).dataset.layer))
        }
      },
      { rootMargin: '-60% 0px -40% 0px' },
    )
    ref.current!.querySelectorAll('[data-layer]').forEach((part) => observer.observe(part))
    return () => observer.disconnect()
  }, [])
  return [ref, active] as const
}
