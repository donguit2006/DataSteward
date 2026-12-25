// Lưu câu trả lời của API thành file JSON cho bản demo tĩnh (`npm run build:demo`).
// Lấy từ API đang chạy: `npm run demo:save`, đổi địa chỉ bằng biến môi trường API_URL.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:18000'
const files = {}

async function save(path, query = '') {
  const response = await fetch(`${API_URL}/api/${path}${query}`)
  if (!response.ok) throw new Error(`/api/${path} trả về lỗi ${response.status}`)
  files[path] = await response.json()
  return files[path]
}

/** Danh sách có phân trang: lưu cả danh sách lẫn trang chi tiết của từng mục. */
async function saveList(path, id) {
  const { items, total } = await save(path, '?limit=100')
  if (items.length < total) throw new Error(`/api/${path} có ${total} mục, bản demo chỉ lưu được 100`)
  return Promise.all(items.map((item) => save(`${path}/${item[id]}`)))
}

for (const path of ['overview', 'quality', 'revenue', 'reviews/totals', 'lineage', 'tables']) await save(path)
await save('changes', '?limit=6') // đúng số dòng trang doanh thu cần
for (const run of await save('eval/runs')) await save(`eval/runs/${run.run_id}`)

await saveList('runs', 'run_id')
for (const { investigations } of await saveList('incidents', 'incident_id')) {
  for (const { investigation_id } of investigations) await save(`investigations/${investigation_id}`)
}
files.health = { status: 'ok', replay_mode: true } // trang tĩnh không ghi được gì, nên ẩn các nút ghi
files['auth/session'] = { account: null, google: false, mail: false }
// Bản demo ai cũng xem được, nên không mang theo tên của người dùng nào.
for (const body of Object.values(files)) {
  for (const item of [body, ...(body.items ?? [])]) {
    for (const name of ['started_by', 'resolved_by']) if (name in item) item[name] = null
  }
  if (body.review) body.review.reviewed_by = null
}

// Chỉ thay thư mục cũ khi đã tải đủ, để lỗi giữa chừng không làm mất bản đang có.
const folder = fileURLToPath(new URL('../demo/', import.meta.url))
rmSync(folder, { recursive: true, force: true })
for (const [path, body] of Object.entries(files)) {
  mkdirSync(dirname(folder + path), { recursive: true })
  writeFileSync(`${folder}${path}.json`, `${JSON.stringify(body)}\n`)
}
console.log(`Đã lưu ${Object.keys(files).length} file vào web/demo`)
