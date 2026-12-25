import type { CSSProperties } from 'react'
import type { EvalResult, EvalRunDetail } from '../api/client'
import { Block, Slab } from '../blocks/Blocks'
import { cubeInTower, iso } from '../blocks/iso'
import { countRight, isRight, METHODS } from '../lib/evaluation'
import { methodLabels } from '../lib/labels'
import { useSeen } from '../lib/useSeen'
import './MethodTowers.css'

/** Mỗi phương pháp một hoặc hai tháp, mỗi khối là một ca. Ca đúng xếp dưới, ca sai chất lên trên. */
export function MethodTowers({ details }: { details: EvalRunDetail[] }) {
  const [ref, seen] = useSeen<HTMLUListElement>(0.2)
  const towers = details.map((run) => ({
    run,
    parts: [
      { label: 'Có lỗi thật', results: run.results.filter((result) => result.fault_type !== 'not_an_error') },
      { label: 'Ngày lạ, dữ liệu đúng', results: run.results.filter((result) => result.fault_type === 'not_an_error') },
    ].filter(({ results }) => results.length > 0),
  }))
  const tallest = Math.max(1, ...towers.flatMap(({ parts }) => parts.map(({ results }) => results.length)))
  const side = tallest > 60 ? 3 : 2
  const levels = Math.ceil(tallest / side ** 2)

  return (
    <ul className={`methods ${seen ? 'seen' : ''}`} ref={ref} aria-label="So sánh các cách tìm nguyên nhân">
      {towers.map(({ run, parts }) => (
        <li key={run.run_id}>
          <div className="method-towers">
            {parts.map(({ label, results }) => (
              <figure key={label}>
                <CaseTower results={results} side={side} levels={levels} />
                {parts.length > 1 && (
                  <figcaption>
                    <b>
                      {countRight(results)}/{results.length}
                    </b>
                    {label}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
          <h2>{methodLabels[run.method]}</h2>
          <p className="method-score">
            Đúng {run.both_correct} trên {run.attempts}
          </p>
          <p>{METHODS.find(({ key }) => key === run.method)?.note}</p>
        </li>
      ))}
    </ul>
  )
}

function CaseTower({ results, side, levels }: { results: EvalResult[]; side: number; levels: number }) {
  const edge = 0.45
  const [half] = iso(side + edge, 0, -edge)
  return (
    <svg viewBox={`${-half - 0.1} ${-levels - 0.2} ${2 * half + 0.2} ${levels + side + edge + 0.7}`} aria-hidden="true">
      <Slab from={[-edge, -edge]} to={[side + edge, side + edge]} />
      {results
        .toSorted((a, b) => Number(isRight(b)) - Number(isRight(a)))
        .map((result, index) => (
          <Block
            key={`${result.scenario_id}-${result.attempt}`}
            at={cubeInTower(index, side)}
            className={`block-drop ${isRight(result) ? '' : 'block-wrong'}`}
            style={{ '--wait': `${index * 24}ms` } as CSSProperties}
          />
        ))}
    </svg>
  )
}
