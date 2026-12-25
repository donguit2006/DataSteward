import { useRef, useState } from 'react'
import { FIELDS, type FieldName } from './rules'

/** Giá trị của một nhóm ô nhập, và ô nào đang sai. */
export function useFields<Name extends FieldName>(names: readonly Name[], initial: Partial<Record<Name, string>> = {}) {
  const start = () => Object.fromEntries(names.map((name) => [name, initial[name] ?? ''])) as Record<Name, string>
  const form = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState(start)
  const [visited, setVisited] = useState<readonly Name[]>([]) // chỉ báo sai sau khi người dùng đã rời ô đó
  const right = names.filter((name) => FIELDS[name].check(values[name]))
  const wrong = visited.filter((name) => !right.includes(name))

  /** Đúng hết thì trả về true. Còn sai thì báo hết ra và đưa con trỏ tới ô sai đầu tiên. */
  function checkAll() {
    const first = names.find((name) => !right.includes(name))
    if (!first) return true
    setVisited(names)
    form.current!.querySelector<HTMLElement>(`#${first}`)!.focus()
    return false
  }

  /** Các thuộc tính của một ô, để viết <Field {...fields.bind('email')} />. */
  const bind = (name: Name) => ({
    name,
    value: values[name],
    wrong: wrong.includes(name),
    onChange: (value: string) => setValues((old) => ({ ...old, [name]: value })),
    onLeave: () => values[name] && setVisited((old) => [...old, name]),
  })

  function clear() {
    setValues(start)
    setVisited([])
  }

  return { form, values, right, wrong, checkAll, bind, clear }
}
