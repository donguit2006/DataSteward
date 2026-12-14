import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'

/** Ba trạng thái mà trang nào cũng phải có: đang tải, lỗi (kèm nút thử lại), có dữ liệu. */
export function QueryState<T>({
  query,
  children,
}: {
  query: UseQueryResult<T, Error>
  children: (data: T) => ReactNode
}) {
  // Vẫn hiện dữ liệu cũ nếu lần tải lại bị lỗi.
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.isError) {
    return (
      <div className="notice notice-error" role="alert">
        <p>Không tải được dữ liệu: {query.error.message}</p>
        <button onClick={() => query.refetch()}>Thử lại</button>
      </div>
    )
  }
  return (
    <p className="notice" role="status">
      Đang tải…
    </p>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="notice">{children}</div>
}
