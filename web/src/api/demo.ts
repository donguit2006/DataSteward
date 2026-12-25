type Page = { items: { status: string; business_date?: string }[]; total: number }

const LISTS = ['/api/incidents', '/api/runs']

// Mỗi file là một câu trả lời của API, do `npm run demo:save` lưu lại. Chỉ tải file nào trang cần.
const files = import.meta.glob<{ default: unknown }>('../../demo/**/*.json')

/** Thay máy chủ ở bản demo tĩnh: /api/incidents/1 đọc từ demo/incidents/1.json. */
export async function demoFetch(request: Request): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url)
  const load = files[`../../demo${pathname.replace(/^\/api/, '')}.json`]
  if (request.method !== 'GET' || !load) {
    const error = { code: 'not_in_demo', message: 'Bản demo chỉ xem được và không có mục này' }
    return Response.json({ error }, { status: 404 })
  }
  const { default: body } = await load()
  return Response.json(LISTS.includes(pathname) ? pickItems(body as Page, searchParams) : body)
}

/** Hai danh sách có chia trang, danh sách sự cố còn có bộ lọc. Máy chủ thật làm việc này bằng SQL. */
function pickItems({ items }: Page, params: URLSearchParams): Page {
  const [status, date] = [params.get('status'), params.get('date')]
  const found = items.filter((item) => (!status || item.status === status) && (!date || item.business_date === date))
  const offset = Number(params.get('offset') ?? 0)
  return { items: found.slice(offset, offset + Number(params.get('limit') ?? 20)), total: found.length }
}
