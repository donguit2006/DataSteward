import { expect, it } from 'vitest'
import { causeLabels } from '../lib/labels'
import { BROKEN_DAYS, HARD_CASES, LOADS, ORDERS, PAID, QUERY, REPORTED, REVENUE, STEP_SECONDS } from './facts'

const files = import.meta.glob('../../demo/**/*.json', { eager: true, import: 'default' })
const demo = (path: string) => files[`../../demo/${path}.json`] as any

it('số liệu tháng 10 trên trang giới thiệu khớp với dữ liệu demo', () => {
  type Day = { tables: { table: string; rows: number }[] }
  const rows = demo('overview').days.map((day: Day) => day.tables.find((item) => item.table === 'orders')?.rows)
  expect(ORDERS).toEqual(rows)

  const { days } = demo('revenue')
  expect(REVENUE).toEqual(days.map((day: { revenue: number }) => day.revenue))
  const day16 = days.find((day: { order_date: string }) => day.order_date === '2026-10-16')
  expect([REPORTED, PAID]).toEqual([day16.revenue, day16.paid_amount])
})

it('bốn ngày hỏng khớp với bốn sự cố đã lưu', () => {
  const ids = demo('incidents').items.map((item: { incident_id: number }) => item.incident_id)
  expect(ids.toSorted()).toEqual(BROKEN_DAYS.map((item) => item.incident))
  for (const { day, incident, name } of BROKEN_DAYS) {
    const { business_date, investigations } = demo(`incidents/${incident}`)
    expect(business_date).toBe(`2026-10-${day}`)
    const causes = investigations.map((run: { root_cause_type: string }) => causeLabels[run.root_cause_type])
    expect(new Set(causes)).toEqual(new Set([name]))
  }
})

it('kết quả từng ca của bộ khó khớp với lượt chấm đã lưu', () => {
  type Run = { run_id: number; method: string; suite: string }
  type Result = { scenario_id: string; fault_type: string; type_correct: boolean; table_correct: boolean }
  const runs: Run[] = demo('eval/runs').filter((run: Run) => run.suite === 'hard')
  expect(HARD_CASES.map((row) => row.method).toSorted()).toEqual(runs.map((run) => run.method).toSorted())
  for (const { run_id, method } of runs) {
    const results: Result[] = demo(`eval/runs/${run_id}`).results.toSorted((a: Result, b: Result) =>
      a.scenario_id.localeCompare(b.scenario_id),
    )
    const marks = (normal: boolean) =>
      results
        .filter((result) => (result.fault_type === 'not_an_error') === normal)
        .map((result) => (result.type_correct && result.table_correct ? '1' : '0'))
        .join('')
    const row = HARD_CASES.find((item) => item.method === method)!
    expect([row.faults, row.normal], method).toEqual([marks(false), marks(true)])
  }
})

it('phần phát lại khớp với lần điều tra đã lưu của ngày 16/10', () => {
  const { steps, started_at } = demo('investigations/11')
  const seconds = steps.map(
    (step: { created_at: string }) => Math.round((Date.parse(step.created_at) - Date.parse(started_at)) / 100) / 10,
  )
  expect(STEP_SECONDS).toEqual(seconds)
  expect(QUERY).toBe(steps[3].tool_args.query)

  type Load = { load_id: number; business_date: string; row_count: number; checksum: string }
  Object.entries(LOADS).forEach(([table, rows], index) => {
    expect(steps[index].tool_args.table).toBe(`raw.${table}`)
    const real = steps[index].tool_result.loads.map((load: Load) => ({
      id: load.load_id,
      date: load.business_date.slice(5).split('-').reverse().join('/'),
      rows: load.row_count,
      checksum: load.checksum,
    }))
    const shown = rows.map(({ id, date, rows, checksum }) => ({ id, date, rows, checksum }))
    expect(real).toEqual(expect.arrayContaining(shown))
  })
})
