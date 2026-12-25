import type { CSSProperties } from 'react'
import { Pile } from '../blocks/Blocks'
import { shape, type Cube } from '../blocks/iso'
import { useSeen } from '../lib/useSeen'

const row = (length: number, z: number, y = 0): Cube[] => Array.from({ length }, (_, x) => [x, y, z])

/** Cùng một nhóm khối, càng qua nhiều tầng càng ngay ngắn. */
const STAGES: { name: string; tool: string; text: string; cubes: Cube[]; wrong?: number[]; frame?: boolean }[] = [
  {
    name: 'File CSV',
    tool: 'Cửa hàng gửi mỗi ngày',
    text: 'Năm file: khách hàng, sản phẩm, đơn hàng, món hàng và thanh toán.',
    cubes: [
      [0.2, 0, 0.6],
      [3.7, 0, 0.1],
      [1.9, 0, 1.4],
      [4.1, 0, 2.3],
      [0, 0, 3.1],
      [2.6, 0, 3.4],
      [1.1, 0, 4.2],
      [3.9, 0, 4.1],
    ],
  },
  {
    name: 'raw',
    tool: 'Python nạp vào',
    text: 'Giữ nguyên bản gốc, kể cả chỗ sai. Nguồn có đổi tên cột thì vẫn nạp được.',
    cubes: [...row(4, 1), ...row(4, 2), ...row(3, 3), ...row(2, 1, 1), ...row(3, 2, 1), [1, 2, 2]],
  },
  {
    name: 'staging',
    tool: 'dbt dọn kiểu dữ liệu',
    text: 'Đổi chữ thành số, thành ngày. Giá trị sai thành ô trống, không lặng lẽ sửa.',
    cubes: [...row(3, 0), ...row(2, 1), ...row(4, 2), ...row(5, 3), ...row(4, 4)],
  },
  {
    name: 'mart',
    tool: 'dbt ghép thành bảng báo cáo',
    text: 'Doanh thu từng ngày, và lịch sử giá, lịch sử khách chuyển thành phố.',
    cubes: [0, 1, 2].flatMap((y) => [1, 2, 3].flatMap((z) => row(3, z, y).map(([x]): Cube => [x + 1, y, z]))),
  },
  {
    name: '22 kiểm tra',
    tool: 'Chạy lại sau mỗi lần nạp',
    text: 'Chỗ nào không đạt thì mở sự cố và nhắn tin báo. Đạt hết thì sự cố tự đóng.',
    cubes: [0, 1, 2].flatMap((y) => [1, 2, 3].flatMap((z) => row(3, z, y).map(([x]): Cube => [x + 1, y, z]))),
    wrong: [23, 25, 26],
    frame: true,
  },
]

export function Pipeline() {
  const [ref, seen] = useSeen<HTMLOListElement>()
  return (
    <section className="pipeline" aria-labelledby="pipeline-title">
      <div className="wrap">
        <div className="pipeline-head">
          <h2 id="pipeline-title">Từ file CSV tới con số doanh thu</h2>
          <p>Dagster chạy cả chuỗi này theo từng ngày, và chạy lại được ngày bất kỳ. Càng về sau dữ liệu càng ngay ngắn.</p>
        </div>
        <ol className={seen ? 'stages seen' : 'stages'} ref={ref}>
          {STAGES.map(({ name, tool, text, cubes, wrong, frame }, index) => (
            <li key={name} style={{ '--index': index } as CSSProperties}>
              <svg viewBox="-4.9 -4.2 9.8 9.6" aria-hidden="true">
                <path className="stage-floor" d={shape([-0.4, 0, -0.4], [5.4, 0, -0.4], [5.4, 0, 5.4], [-0.4, 0, 5.4])} />
                <Pile cubes={cubes} wrong={wrong} drop />
                {frame && (
                  <path
                    className="stage-frame"
                    d={[
                      shape([0.6, 3.4, 0.6], [4.4, 3.4, 0.6], [4.4, 3.4, 4.4], [0.6, 3.4, 4.4]),
                      shape([0.6, 0, 4.4], [4.4, 0, 4.4], [4.4, 3.4, 4.4], [0.6, 3.4, 4.4]),
                      shape([4.4, 0, 0.6], [4.4, 0, 4.4], [4.4, 3.4, 4.4], [4.4, 3.4, 0.6]),
                    ].join('')}
                  />
                )}
              </svg>
              <h3>{name}</h3>
              <p className="stage-tool">{tool}</p>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
