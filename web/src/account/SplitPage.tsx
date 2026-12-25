import { useEffect, useRef, type ReactNode } from 'react'
import { FloorTower, type Floor } from './FloorTower'
import './account.css'

type Props = { title: string; lead: string; floors: Floor[]; done?: boolean; children: ReactNode }

/** Trang chia đôi: bên trái là tháp cho biết còn thiếu gì, bên phải là tờ giấy để điền. */
export function SplitPage({ title, lead, floors, done = false, children }: Props) {
  return (
    <div className="account">
      <div className="account-sky">
        <h1>{title}</h1>
        <p className="lead">{lead}</p>
        <FloorTower floors={floors} done={done} />
      </div>
      <div className="account-paper">
        <div className="account-column">{children}</div>
      </div>
    </div>
  )
}

/** Thay chỗ mẫu điền khi đã xong. Mẫu vừa biến mất nên phải đưa trình đọc màn hình tới lời nhắn. */
export function Done({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current!.focus(), [])
  return (
    <div className="account-done">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </div>
  )
}
