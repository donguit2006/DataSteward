import type { components } from './schema'

type IncidentPage = components['schemas']['IncidentPage']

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
  return Response.json(pathname === '/api/incidents' ? filterIncidents(body as IncidentPage, searchParams) : body)
}

/** Danh sách sự cố là chỗ duy nhất có bộ lọc, máy chủ thật lọc bằng SQL. */
function filterIncidents({ items }: IncidentPage, params: URLSearchParams): IncidentPage {
  const [status, date] = [params.get('status'), params.get('date')]
  const found = items.filter((item) => (!status || item.status === status) && (!date || item.business_date === date))
  const offset = Number(params.get('offset') ?? 0)
  return { items: found.slice(offset, offset + Number(params.get('limit') ?? 20)), total: found.length }
}
