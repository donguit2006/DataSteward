/** Hình khối nhỏ trước chữ: đặc là xong, cam là cần xử lý, viền cam là chờ người, nhấp nháy là đang chạy. */
const LOOKS: Record<string, string> = {
  open: 'status-wrong',
  investigating: 'status-wrong status-live',
  awaiting_review: 'status-waiting',
  confirmed: 'status-waiting', // biết nguyên nhân, dữ liệu chưa sửa
  rejected: 'status-idle',
  resolved: '',
  running: 'status-wrong status-live',
  done: '',
  failed: 'status-wrong',
}

/** Trạng thái luôn có chữ, không chỉ dựa vào màu. */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  return <span className={`status ${LOOKS[status] ?? 'status-idle'}`}>{label}</span>
}
