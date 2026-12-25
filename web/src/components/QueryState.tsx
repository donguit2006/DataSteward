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
      <div className="message message-wrong" role="alert">
        <p>Không tải được dữ liệu: {query.error.message}</p>
        <button className="btn btn-small" onClick={() => query.refetch()}>
          Thử lại
        </button>
      </div>
    )
  }
  return <Loading />
}

/** Ba khối xếp chồng dần lên trong lúc chờ. */
export function Loading() {
  return (
    <p className="loading" role="status">
      <span aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      Đang tải…
    </p>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="message">{children}</div>
}
