import createClient from 'openapi-fetch'
import type { components, paths } from './schema'

type Schemas = components['schemas']
export type IncidentStatus = Schemas['IncidentSummary']['status']
export type Incident = Schemas['IncidentDetail']
export type Check = Schemas['Check']
export type Investigation = Schemas['InvestigationDetail']
export type Step = Schemas['Step']
export type Overview = Schemas['Overview']
export type Revenue = Schemas['Revenue']
export type RevenueDay = Schemas['RevenueDay']
export type RevenueShare = Schemas['RevenueShare']
export type Changes = Schemas['Changes']
export type EvalRun = Schemas['EvalRun']
export type EvalRunDetail = Schemas['EvalRunDetail']
export type EvalResult = Schemas['EvalResult']
export type Method = EvalRun['method']
export type Lineage = Schemas['Lineage']
export type LineageNode = Schemas['LineageNode']
export type Verdict = Schemas['ReviewRequest']['verdict']

export const api = createClient<paths>({
  baseUrl: window.location.origin,
  fetch:
    import.meta.env.MODE === 'demo'
      ? async (request) => (await import('./demo')).demoFetch(request) // bản tĩnh, không có máy chủ
      : (request) => globalThis.fetch(request), // tra fetch lúc gọi để test thay được
})

/** Đổi `{ data, error }` của openapi-fetch thành giá trị hoặc lỗi ném ra, đúng kiểu TanStack Query cần. */
export async function unwrap<T>(
  request: Promise<{ data?: T; error?: Schemas['ErrorResponse']; response: Response }>,
): Promise<T> {
  const { data, error, response } = await request
  if (data !== undefined) return data
  throw new Error(error?.error?.message ?? `Máy chủ trả về lỗi ${response.status}`)
}
