import { expect, it } from 'vitest'
import type { Run, RunStep } from '../api/client'
import { runStep as step } from '../test-utils'
import { duration, runDays, runDaysShort, runResult, stepSentence } from './words'

const run = (status: Run['status'], ...steps: RunStep[]) => ({ status, steps }) as Run

it('viết ngày của lần chạy gọn mà không mơ hồ', () => {
  const day = { start_date: '2026-10-28', end_date: '2026-10-28' }
  expect([runDays(day), runDaysShort(day)]).toEqual(['ngày 28/10/2026', '28/10'])
  const days = { start_date: '2026-10-24', end_date: '2026-10-26' }
  expect([runDays(days), runDaysShort(days)]).toEqual(['24/10 đến 26/10/2026', '24–26/10'])
  const newYear = { start_date: '2026-12-31', end_date: '2027-01-02' }
  expect([runDays(newYear), runDaysShort(newYear)]).toEqual(['31/12/2026 đến 02/01/2027', '31/12–02/01'])
})

it('tóm tắt cả lần chạy bằng một vế câu', () => {
  expect(runResult(run('running'))).toBe('đang chạy')
  expect(runResult(run('failed', step('ingest'), step('transform', {}, 'failed')))).toBe('hỏng ở bước dựng bảng')
  expect(runResult(run('failed', step('ingest')))).toBe('bị ngắt giữa chừng')
  expect(runResult(run('done', step('check', { passed: 22 })))).toBe('xong, mọi luật đều đạt')
  expect(runResult(run('done', step('check', { passed: 20, failed: 2 })))).toBe('xong, 2 luật không đạt')
  expect(runResult(run('done', step('ingest')))).toBe('đã xong') // chỉ chọn chạy bước nạp trong Dagster
})

it('mỗi bước nói đã làm được gì', () => {
  expect(stepSentence(step('ingest', { unchanged_files: 5 }))).toBe('Không có file nào mới')
  expect(stepSentence(step('ingest', { fetched_files: 1, loaded_files: 1, rows: 1305 }))).toBe(
    'Lấy 1 file ở nguồn, nạp 1 file, 1.305 dòng',
  )
  expect(stepSentence(step('ingest', { failed_files: 2 }))).toBe('2 file không nạp được')
  expect(stepSentence(step('transform', { models: 14, warnings: 3 }))).toBe('Dựng xong 14 bảng, 3 dbt test không đạt')
  expect(stepSentence(step('check', { passed: 20, failed: 2 }))).toBe('2 trong 22 luật không đạt')
  expect(stepSentence(step('check', {}, 'failed'))).toContain('Bị lỗi')
})

it.each([
  ['2026-10-31T06:00:00.900Z', 'chưa tới 1 giây'],
  ['2026-10-31T06:00:14Z', '14 giây'],
  ['2026-10-31T06:02:00Z', '2 phút'],
  ['2026-10-31T07:01:05Z', '61 phút 5 giây'],
])('thời gian tới %s là %s', (to, words) => {
  expect(duration(to.endsWith('.900Z') ? '2026-10-31T06:00:00.500Z' : '2026-10-31T06:00:00Z', to)).toBe(words)
})
