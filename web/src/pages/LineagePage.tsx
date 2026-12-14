import { useQuery } from '@tanstack/react-query'
import { Background, Controls, Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, unwrap, type Lineage, type LineageNode } from '../api/client'
import { Empty, QueryState } from '../components/QueryState'
import { SqlBlock } from '../components/SqlBlock'
import { formatDate } from '../lib/labels'
import { layoutByDepth } from '../lib/layout'

export default function LineagePage() {
  const query = useQuery({ queryKey: ['lineage'], queryFn: () => unwrap(api.GET('/api/lineage')) })
  return (
    <>
      <h1>Lineage</h1>
      <QueryState query={query}>
        {(lineage) =>
          lineage.nodes.length === 0 ? <Empty>Chưa có bảng nào.</Empty> : <LineageView lineage={lineage} />
        }
      </QueryState>
    </>
  )
}

function LineageView({ lineage }: { lineage: Lineage }) {
  const [params, setParams] = useSearchParams()
  const selected = lineage.nodes.find((node) => node.name === params.get('table'))
  const failingCount = lineage.nodes.filter((node) => node.failing_checks.length > 0).length

  const nodes = useMemo(() => {
    const positions = layoutByDepth(lineage.nodes)
    return lineage.nodes.map((table): TableFlowNode => {
      const { column, row } = positions.get(table.name)!
      return {
        id: table.name,
        type: 'table',
        position: { x: column * 250, y: row * 90 },
        width: 205,
        height: 56,
        data: {
          table,
          selected: table.name === selected?.name,
          onSelect: () => setParams({ table: table.name }),
        },
      }
    })
  }, [lineage.nodes, selected?.name, setParams])
  const edges = useMemo(
    () => lineage.edges.map(({ source, target }) => ({ id: `${source}>${target}`, source, target })),
    [lineage.edges],
  )

  return (
    <>
      <p className="muted">
        {lineage.business_date
          ? `Kiểm tra gần nhất: dữ liệu ngày ${formatDate(lineage.business_date)}, ${failingCount} bảng có luật không đạt.`
          : 'Chưa có lần kiểm tra nào, nên chưa có bảng nào được đánh dấu.'}{' '}
        Bấm vào một bảng để xem chi tiết.
      </p>
      <div className="lineage">
        <div className="lineage-graph">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            minZoom={0.3}
            fitView
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        {selected && <TableDetail table={selected} />}
      </div>
    </>
  )
}

type TableFlowNode = Node<{ table: LineageNode; selected: boolean; onSelect: () => void }, 'table'>

const nodeTypes = { table: TableNode }

function TableNode({ data: { table, selected, onSelect } }: NodeProps<TableFlowNode>) {
  const failing = table.failing_checks.length
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <button
        className={`table-node nopan ${failing > 0 ? 'table-node-failing' : ''}`}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <code>{table.name}</code>
        {failing > 0 && <span>✕ {failing} luật không đạt</span>}
      </button>
      <Handle type="source" position={Position.Right} />
    </>
  )
}

function TableDetail({ table }: { table: LineageNode }) {
  return (
    <aside className="card" aria-label={`Chi tiết ${table.name}`}>
      <p className="eyebrow">Bảng ở schema {table.layer}</p>
      <h2>
        <code>{table.name}</code>
      </h2>
      <p>{table.description || 'Chưa có mô tả.'}</p>
      {table.failing_checks.length > 0 && (
        <>
          <h3>Luật không đạt</h3>
          <ul>
            {table.failing_checks.map((check) => (
              <li key={check.check_name}>
                <code>{check.check_name}</code>{' '}
                {check.incident_id !== null && (
                  <Link to={`/incidents/${check.incident_id}`}>Sự cố #{check.incident_id}</Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {table.depends_on.length > 0 && (
        <>
          <h3>Lấy dữ liệu từ</h3>
          <ul>
            {table.depends_on.map((parent) => (
              <li key={parent}>
                <Link to={`/lineage?table=${parent}`}>{parent}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {table.sql && (
        <>
          <h3>SQL</h3>
          <SqlBlock sql={table.sql} />
        </>
      )}
    </aside>
  )
}
