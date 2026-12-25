import './menu.css'

/** Chữ cái đầu của họ và tên, nằm trên một khối. */
export function Avatar({ name, big = false }: { name: string; big?: boolean }) {
  const words = name.trim().split(/\s+/)
  const letters = words.length > 1 ? words[0][0] + words.at(-1)![0] : words[0].slice(0, 2)
  return (
    <span className={`avatar ${big ? 'avatar-big' : ''}`} aria-hidden="true">
      {letters.toUpperCase()}
    </span>
  )
}
