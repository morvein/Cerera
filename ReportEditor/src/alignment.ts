import type { Node as PMNode } from '@tiptap/pm/model'
import { numeric, pxPerMm } from './model'
import type { Page } from './pagination'

export interface TextDrag {
  pos: number
  node: PMNode
  clientX: number
  centerOffset: number | null
}

export interface AlignmentGuide {
  index: number
  position: number
  y: number
  x: number | null
  indent: number | null
}

export function isAlignableText(node: PMNode) {
  return node.type.name === 'paragraph' || node.type.name === 'heading'
}

export function alignmentGuide(page: Page, x: number, y: number, zoom: number, clientX: number, drag: TextDrag | null): AlignmentGuide | null {
  const slots = page.parts.flatMap(part => {
    const top = page.bodyTop + part.y
    const start = part.start === 0 ? [{ position: part.block.pos, y: top }] : []
    const end = part.end === part.block.height ? [{ position: part.block.pos + part.block.node.nodeSize, y: top + part.end - part.start }] : []
    return [...start, ...end]
  })
  const slot = slots.reduce<(typeof slots)[number] | null>((closest, point) =>
    !closest || Math.abs(y - point.y) < Math.abs(y - closest.y) ? point : closest, null)
  if (!slot) return null

  const { left, width, right } = page.geometry
  const anchors = [left, ...page.parts.flatMap(part => {
    if (!isAlignableText(part.block.node) || part.block.pos === drag?.pos) return []
    return [left + part.block.left + numeric(part.block.node.attrs.left, 0, 0, 100) * pxPerMm]
  })]
  if (!drag) {
    const match = closestAnchor([...anchors, width / 2, width - right], x, 8 / zoom)
    return { index: page.index, ...slot, x: match, indent: null }
  }

  const initial = numeric(drag.node.attrs.left, 0, 0, 100)
  const delta = clientX - drag.clientX
  const sideways = Math.abs(delta) > 4
  const reserved = numeric(drag.node.attrs.right, 0, 0, 100) * pxPerMm
  const limit = Math.max(0, Math.min(100, (width - left - right - reserved) / pxPerMm - 18))
  const wanted = numeric(initial + (sideways ? delta / zoom / pxPerMm : 0), initial, 0, limit)
  const centerColumn = drag.centerOffset === null ? null : width / 2 - drag.centerOffset
  const eligible = centerColumn === null ? anchors : [...anchors, centerColumn]
  const match = closestAnchor(eligible.filter(anchor => anchor >= left && anchor <= left + limit * pxPerMm), left + wanted * pxPerMm, (sideways ? 8 : .5) / zoom)
  const indent = match === null ? wanted : (match - left) / pxPerMm
  return { index: page.index, ...slot, x: match !== null && match === centerColumn ? width / 2 : match, indent: Math.round(indent * 1000) / 1000 }
}

function closestAnchor(anchors: number[], x: number, tolerance: number) {
  let match: number | null = null
  let distance = tolerance
  for (const anchor of anchors) {
    const candidate = Math.abs(x - anchor)
    if (candidate > distance) continue
    distance = candidate
    match = anchor
  }
  return match
}
