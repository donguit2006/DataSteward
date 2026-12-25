import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { Tower, TowerGround } from '../blocks/Tower'
import { centerInside } from '../lib/scroll'
import { BROKEN_DAYS, ORDERS } from './facts'
import './Month.css'

/** Tháng 10 thu nhỏ: mỗi tháp là một ngày, bốn tháp cam mở thẳng vào sự cố của ngày đó. */
export function Month() {
  const box = useRef<HTMLDivElement>(null)
  // Màn hình hẹp phải cuộn ngang: bắt đầu ở ngày hỏng đầu tiên.
  useEffect(() => centerInside(box.current!, box.current!.querySelector('a')), [])
  return (
    <div className="month-scroll" ref={box}>
      <TowerGround />
      <ol className="month" aria-label="Bốn ngày hỏng của tháng 10">
        {ORDERS.map((orders, index) => {
          const day = index + 1
          const broken = BROKEN_DAYS.find((item) => item.day === day)
          const tower = <Tower count={Math.round(orders / 4)} wrong={broken !== undefined} wait={index * 20} />
          return (
            <li key={day} aria-hidden={!broken}>
              {broken ? (
                <Link to={`/incidents/${broken.incident}`}>
                  {tower}
                  <span>
                    {day}/10 {broken.name}
                  </span>
                </Link>
              ) : (
                tower
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
