import { useEffect, useRef, useState } from 'react'

/** Cho biết phần tử đã từng lọt vào màn hình chưa, để bắt đầu hoạt ảnh đúng lúc người xem cuộn tới. */
export function useSeen<T extends Element>(amount = 0.35) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true)
          observer.disconnect()
        }
      },
      { threshold: amount },
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [amount])
  return [ref, seen] as const
}
