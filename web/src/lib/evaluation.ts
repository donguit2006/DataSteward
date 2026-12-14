import type { EvalRun, Method } from '../api/client'

// Màu đi theo phương pháp, không theo thứ tự có mặt.
export const METHODS: { key: Method; color: string }[] = [
  { key: 'agent', color: 'var(--series-1)' },
  { key: 'llm_single', color: 'var(--series-2)' },
  { key: 'rules', color: 'var(--series-3)' },
]

/** Mỗi phương pháp lấy lượt có nhiều kịch bản nhất, bằng nhau thì lấy lượt mới nhất. */
export function bestRuns(runs: EvalRun[]): EvalRun[] {
  return METHODS.flatMap(({ key }) =>
    runs
      .filter((run) => run.method === key)
      .toSorted((a, b) => b.scenarios - a.scenarios || b.run_id - a.run_id)
      .slice(0, 1),
  )
}
