type Table = { name: string; depends_on: string[] }

/**
 * Cột của mỗi bảng = đường đi dài nhất từ bảng nguồn, nên dữ liệu luôn chảy về một phía.
 * Trong một cột, bảng đứng ngang tầm các bảng mà nó lấy dữ liệu, để đường nối ít cắt nhau.
 */
export function layoutByDepth(tables: Table[]) {
  const parentsOf = new Map(tables.map((table) => [table.name, table.depends_on]))
  const depths = new Map<string, number>()

  function depthOf(name: string): number {
    const known = depths.get(name)
    if (known !== undefined) return known
    const parents = parentsOf.get(name) ?? []
    const depth = parents.length === 0 ? 0 : 1 + Math.max(...parents.map(depthOf))
    depths.set(name, depth)
    return depth
  }

  const columns: string[][] = []
  for (const { name } of tables) (columns[depthOf(name)] ??= []).push(name)

  const level = new Map<string, number>() // 0 là đầu cột, 1 là cuối cột
  const positions = new Map<string, { column: number; row: number }>()
  columns.forEach((names, column) => {
    const parentLevel = (name: string) => {
      const levels = (parentsOf.get(name) ?? []).map((parent) => level.get(parent) ?? 0)
      return levels.reduce((sum, value) => sum + value, 0) / Math.max(1, levels.length)
    }
    names
      .toSorted((a, b) => parentLevel(a) - parentLevel(b))
      .forEach((name, row) => {
        level.set(name, row / Math.max(1, names.length - 1))
        positions.set(name, { column, row })
      })
  })
  return positions
}

/** Xếp theo chiều dữ liệu chảy: bảng nguồn trước, báo cáo sau. */
export function inFlowOrder<T extends Table>(tables: T[]): T[] {
  const spots = layoutByDepth(tables)
  const order = ({ name }: T) => spots.get(name)!.column * tables.length + spots.get(name)!.row
  return tables.toSorted((a, b) => order(a) - order(b))
}

/** Mọi bảng đứng trước và đứng sau một bảng, gồm cả chính nó. */
export function relatedTables(tables: Table[], name: string) {
  const related = new Set([name])
  const walk = (from: string, next: (name: string) => string[]) => {
    for (const other of next(from)) {
      if (related.has(other)) continue
      related.add(other)
      walk(other, next)
    }
  }
  walk(name, (current) => tables.find((table) => table.name === current)?.depends_on ?? [])
  walk(name, (current) => tables.filter((table) => table.depends_on.includes(current)).map((table) => table.name))
  return related
}
