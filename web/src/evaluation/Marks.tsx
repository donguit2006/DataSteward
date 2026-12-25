import './Marks.css'

/** Một dãy ô, mỗi ô là một ca: xanh là đúng, cam là sai. Phải có chữ đi kèm. */
export function Marks({ marks }: { marks: boolean[] }) {
  return (
    <span className="marks" aria-hidden="true">
      {marks.map((right, index) => (
        <i key={index} className={right ? '' : 'mark-wrong'} />
      ))}
    </span>
  )
}
