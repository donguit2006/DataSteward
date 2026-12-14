/** Cột của mỗi bảng = đường đi dài nhất từ bảng nguồn, nên mũi tên luôn đi từ trái sang phải. */
export function layoutByDepth(tables: { name: string; depends_on: string[] }[]) {
  const byName = new Map(tables.map((table) => [table.name, table]))
  const depths = new Map<string, number>()

  function depthOf(name: string): number {
    const known = depths.get(name)
    if (known !== undefined) return known
    const parents = byName.get(name)?.depends_on ?? []
    const depth = parents.length === 0 ? 0 : 1 + Math.max(...parents.map(depthOf))
    depths.set(name, depth)
    return depth
  }

  const rows = new Map<number, number>()
  return new Map(
    tables.map(({ name }) => {
      const column = depthOf(name)
      const row = rows.get(column) ?? 0
      rows.set(column, row + 1)
      return [name, { column, row }]
    }),
  )
}
