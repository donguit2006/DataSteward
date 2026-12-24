import type { EvalRun, Method } from '../api/client'

// Màu đi theo phương pháp, không theo thứ tự có mặt.
export const METHODS: { key: Method; color: string }[] = [
  { key: 'agent', color: 'var(--series-1)' },
  { key: 'llm_single', color: 'var(--series-2)' },
  { key: 'rules', color: 'var(--series-3)' },
  { key: 'playbook', color: 'var(--series-4)' },
]

/** Mỗi phương pháp lấy lượt có nhiều kịch bản nhất, rồi nhiều lần lặp nhất, rồi mới nhất. */
export function bestRuns(runs: EvalRun[]): EvalRun[] {
  return METHODS.flatMap(({ key }) =>
    runs
      .filter((run) => run.method === key)
      .toSorted((a, b) => b.scenarios - a.scenarios || b.attempts - a.attempts || b.run_id - a.run_id)
      .slice(0, 1),
  )
}

/** "7/9 (78%)". Kèm phần trăm vì các phương pháp có thể chạy số lần khác nhau. */
export const formatShare = (correct: number, total: number) =>
  total === 0 ? 'chưa chạy' : `${correct}/${total} (${Math.round((100 * correct) / total)}%)`
