import {
  BaseEdge,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/base.css'
import { useMemo, useRef, useState } from 'react'
import type { Lineage, LineageNode } from '../api/client'
import { Block, Slab } from '../blocks/Blocks'
import { inFlowOrder, layoutByDepth, relatedTables } from '../lib/layout'
import { centerInside } from '../lib/scroll'
import { pipe, spotOf, toScreen, UNIT, type Spot } from './ground'
import { isOnlyAffected, LAYERS, tableState } from './tables'
import './LineageMap.css'

type Props = { lineage: Lineage; selected: string | undefined; onSelect: (name: string) => void }

/** Bản đồ các bảng: mỗi bảng là một khối, mỗi đường ống là một chỗ bảng này đọc bảng kia. */
export function LineageMap({ lineage, selected, onSelect }: Props) {
  const [hovered, setHovered] = useState<string>()
  const scroller = useRef<HTMLDivElement>(null)
  // Kéo bằng chuột thì dời sơ đồ. Chạm bằng tay thì cuộn trang như thường.
  const [mouse] = useState(() => window.matchMedia('(hover: hover)').matches)
  const { spots, ground, tables } = useMemo(() => placeTables(lineage.nodes), [lineage.nodes])

  // Đang chỉ vào bảng nào thì chỉ các bảng trước và sau nó còn rõ.
  const focus = hovered ?? selected
  const related = useMemo(
    () => (focus === undefined ? null : relatedTables(lineage.nodes, focus)),
    [lineage.nodes, focus],
  )

  const nodes: MapNode[] = [
    ground,
    ...tables.map((table): TableFlowNode => {
      const { x, z } = spots.get(table.name)!
      const [centerX, centerY] = toScreen(x + 0.5, 0, z + 0.5)
      return {
        id: table.name,
        type: 'table',
        position: { x: centerX - UNIT, y: centerY - 1.6 * UNIT },
        width: 212,
        height: 2.2 * UNIT,
        // Bảng ở gần người xem thì đè lên bảng ở xa.
        zIndex: Math.round(x + z),
        data: {
          table,
          selected: table.name === selected,
          faded: related !== null && !related.has(table.name),
          onSelect: () => onSelect(table.name),
          onHover: (on: boolean) => setHovered(on ? table.name : undefined),
        },
      }
    }),
  ]

  const doubtful = new Set(tables.filter((table) => tableState(table) !== null).map((table) => table.name))
  const lanes = laneOf(lineage, spots)
  const edges = lineage.edges.map(({ source, target }): PipeEdge => {
    const faded = related !== null && !(related.has(source) && related.has(target))
    return {
      id: `${source}>${target}`,
      type: 'pipe',
      source,
      target,
      className: `${doubtful.has(source) ? 'pipe-wrong' : ''} ${faded ? 'pipe-faded' : ''} ${related && !faded ? 'pipe-focus' : ''}`,
      data: { path: pipe(spots.get(source)!, spots.get(target)!, lanes.get(source) ?? 0) },
    }
  })

  // Màn hình hẹp phải cuộn ngang: bắt đầu ở bảng đang chọn, hoặc bảng đầu tiên có lỗi.
  const showImportant = () =>
    centerInside(scroller.current!, scroller.current!.querySelector('.map-selected, .map-wrong'))

  return (
    <div className="map-scroll" ref={scroller}>
      <div className="map-canvas">
        <ReactFlow
          className="lineage-map"
          onInit={showImportant}
          panOnDrag={mouse}
          zoomOnPinch={mouse}
          zoomOnDoubleClick={false}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          edgesFocusable={false}
          // Lăn chuột là cuộn trang; phóng to bằng nút.
          zoomOnScroll={false}
          preventScrolling={false}
          minZoom={0.2}
          maxZoom={1.8}
          fitView
          fitViewOptions={{ padding: 0.01, maxZoom: 1.25 }}
        >
          {mouse && <Controls showInteractive={false} position="bottom-left" />}
        </ReactFlow>
      </div>
    </div>
  )
}

type TableFlowNode = Node<
  { table: LineageNode; selected: boolean; faded: boolean; onSelect: () => void; onHover: (on: boolean) => void },
  'table'
>
type Layer = { key: string; label: string; from: Spot; to: Spot }
type GroundNode = Node<{ layers: Layer[]; box: [number, number, number, number] }, 'ground'>
type MapNode = TableFlowNode | GroundNode
type PipeEdge = Edge<{ path: string }, 'pipe'>

/** Chỗ đứng của từng bảng, và ba khoảng đất cho ba tầng dữ liệu. */
function placeTables(unsorted: LineageNode[]) {
  const layout = layoutByDepth(unsorted)
  const tables = inFlowOrder(unsorted)
  const counts = new Map<number, number>()
  for (const { column } of layout.values()) counts.set(column, (counts.get(column) ?? 0) + 1)
  const longest = Math.max(...counts.values())
  const spots = new Map(
    [...layout].map(([name, { column, row }]) => [name, spotOf(column, row, counts.get(column)!, longest)]),
  )

  const depth = Math.max(...[...spots.values()].map((spot) => spot.z)) + 2.3
  const layers = Object.entries(LAYERS).flatMap(([layer, { label }]): Layer[] => {
    const xs = tables.filter((table) => table.layer === layer).map((table) => spots.get(table.name)!.x)
    if (xs.length === 0) return []
    return [{ key: layer, label, from: { x: Math.min(...xs) - 1.5, z: -1.1 }, to: { x: Math.max(...xs) + 3.6, z: depth } }]
  })
  const corners = layers.flatMap(({ from, to }) => [
    toScreen(from.x, 0, from.z),
    toScreen(to.x, 0, from.z),
    toScreen(to.x, 0, to.z),
    toScreen(from.x, 0, to.z),
  ])
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const box: [number, number, number, number] = [
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys) + 0.4 * UNIT,
  ]
  const ground: GroundNode = {
    id: 'ground',
    type: 'ground',
    position: { x: box[0], y: box[1] },
    width: box[2],
    height: box[3],
    zIndex: -1,
    data: { layers, box },
  }
  return { spots, ground, tables }
}

/** Mỗi bảng nguồn có đường ống phải rẽ thì đi một làn riêng, để không chồng lên ống của bảng khác. */
function laneOf({ edges }: Lineage, spots: Map<string, Spot>) {
  const lanes = new Map<string, number>()
  const used = new Map<number, number>()
  for (const { source, target } of edges) {
    const { x, z } = spots.get(source)!
    if (lanes.has(source) || Math.abs(spots.get(target)!.z - z) < 0.01) continue
    lanes.set(source, used.get(x) ?? 0)
    used.set(x, (used.get(x) ?? 0) + 1)
  }
  return lanes
}

const nodeTypes = { table: TableNode, ground: Ground }
const edgeTypes = { pipe: Pipe }

function TableNode({ data: { table, selected, faded, onSelect, onHover } }: NodeProps<TableFlowNode>) {
  const state = tableState(table)
  const failing = state !== null && !isOnlyAffected(table)
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <button
        className={`map-table nopan ${failing ? 'map-wrong' : ''} ${faded ? 'map-faded' : ''} ${selected ? 'map-selected' : ''}`}
        // React Flow tắt chuột ở mọi bảng không kéo được, nên phải tự bật lại.
        style={{ pointerEvents: 'auto' }}
        aria-pressed={selected}
        aria-label={state ? `${table.name}, ${state}` : table.name}
        onClick={onSelect}
        onPointerEnter={(event) => event.pointerType === 'mouse' && onHover(true)}
        onPointerLeave={() => onHover(false)}
        onFocus={() => onHover(true)}
        onBlur={() => onHover(false)}
      >
        <svg width={2 * UNIT} height={2.2 * UNIT} viewBox="-1 -1.1 2 2.2" aria-hidden="true">
          <Block at={[0, 0, 0]} className={failing ? 'block-wrong' : state ? 'block-affected' : ''} />
        </svg>
        <span>
          <b>{table.name.replace(/^\w+\./, '')}</b>
          {state && <small>{state}</small>}
        </span>
      </button>
      <Handle type="source" position={Position.Right} />
    </>
  )
}

function Ground({ data: { layers, box } }: NodeProps<GroundNode>) {
  return (
    <svg
      className="map-ground"
      width={box[2]}
      height={box[3]}
      viewBox={box.map((value) => value / UNIT).join(' ')}
      aria-hidden="true"
    >
      {layers.map(({ key, label, from, to }) => {
        const [textX, textY] = toScreen(from.x + 0.4, 0, to.z - 0.34).map((value) => value / UNIT)
        return (
          <g key={key}>
            <Slab from={[from.x, from.z]} to={[to.x, to.z]} />
            <text transform={`matrix(.866 .5 -.866 .5 ${textX} ${textY})`}>{label}</text>
          </g>
        )
      })}
    </svg>
  )
}

function Pipe({ id, data }: EdgeProps<PipeEdge>) {
  return <BaseEdge id={id} path={data!.path} interactionWidth={0} />
}
