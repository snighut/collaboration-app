import type { CanvasObject } from '../types';

export interface Point {
  x: number;
  y: number;
}

export interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface WrappedLabel {
  text: string;
  lines: string[];
  width: number;
  height: number;
}

export interface ConnectionPairInput {
  index: number;
  fromName: string;
  toName: string;
  fromPoint: string;
  toPoint: string;
  fromCenter: Point;
  toCenter: Point;
  fromSize: { width: number; height: number };
  toSize: { width: number; height: number };
}

export interface ConnectionSeparation {
  lane: number;
  pairCount: number;
  isBidirectionalLoop: boolean;
  fromPortOffset: Point;
  toPortOffset: Point;
  curveOffset: Point;
  railOffset: number;
  preferredT: number;
}

export interface ConnectionLayoutInput {
  index: number;
  fromName: string;
  toName: string;
  fromPos: Point;
  toPos: Point;
  fromPoint: string;
  toPoint: string;
  linePattern: 'orthogonal' | 'curved' | 'stepped' | 'straight';
  label: string;
  stepNum?: number;
  isExpanded: boolean;
  isHidden?: boolean;
  curveOffset?: Point;
  railOffset?: number;
  preferredT?: number;
  obstacles?: RectBox[];
}

export interface ConnectionLabelLayout {
  x: number;
  y: number;
  text: string;
  lines: string[];
  width: number;
  height: number;
  anchorT: number;
}

export const LABEL_FONT_SIZE = 11;
const LABEL_LINE_HEIGHT = 14;
const LABEL_PAD_X = 7;
const LABEL_PAD_Y = 4;
const CHAR_WIDTH_EST = 6.1;

export function getAnchorDirection(anchorPoint: string): Point {
  switch (anchorPoint) {
    case 'right':
      return { x: 1, y: 0 };
    case 'left':
      return { x: -1, y: 0 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'top':
      return { x: 0, y: -1 };
    default:
      return { x: 1, y: 0 };
  }
}

/**
 * Word-wrap connection labels into clean 1-2 lines (or full multi-line when expanded/active)
 * instead of awkwardly chopping mid-word at 26 characters.
 */
export function wrapConnectionLabel(
  raw: string,
  options: { expanded?: boolean; stepNum?: number } = {},
): WrappedLabel {
  const { expanded = false, stepNum } = options;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const prefixed = stepNum ? `${stepNum}. ${cleaned}` : cleaned;
  if (!prefixed) {
    return { text: '', lines: [], width: 0, height: 0 };
  }

  const maxCharsPerLine = expanded ? 32 : 20;
  const maxLines = expanded ? 4 : 2;

  const words = prefixed.split(' ');
  const lines: string[] = [];
  let current = '';
  let truncated = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }

    if (current) {
      if (lines.length + 1 >= maxLines) {
        truncated = true;
        break;
      }
      lines.push(current);
      if (word.length > maxCharsPerLine) {
        current = word.slice(0, maxCharsPerLine - 1) + '…';
        if (i < words.length - 1) {
          truncated = true;
          break;
        }
      } else {
        current = word;
      }
    } else {
      // Single very long word on an empty line
      const sliced = word.slice(0, maxCharsPerLine - 1) + '…';
      if (lines.length + 1 >= maxLines) {
        current = sliced;
        truncated = i < words.length - 1;
        break;
      }
      lines.push(sliced);
      current = '';
    }
  }

  if (current) {
    if (truncated && !current.endsWith('…')) {
      const trimmed =
        current.length >= maxCharsPerLine
          ? current.slice(0, maxCharsPerLine - 1).trimEnd()
          : current;
      lines.push(`${trimmed}…`);
    } else {
      lines.push(current);
    }
  } else if (truncated && lines.length > 0 && !lines[lines.length - 1].endsWith('…')) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] =
      last.length >= maxCharsPerLine
        ? `${last.slice(0, maxCharsPerLine - 1).trimEnd()}…`
        : `${last}…`;
  }

  const maxLineLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
  const width = Math.max(28, Math.ceil(maxLineLen * CHAR_WIDTH_EST) + LABEL_PAD_X * 2);
  const height = lines.length * LABEL_LINE_HEIGHT + LABEL_PAD_Y * 2;

  return {
    text: lines.join('\n'),
    lines,
    width,
    height,
  };
}

/**
 * Compute pair-aware lane separation (for bidirectional A <-> B loops and parallel A -> B edges)
 * plus distributed anchor port offsets on every node side so arrowheads never stack or overlap.
 */
export function computeConnectionSeparation(
  items: ConnectionPairInput[],
): Map<number, ConnectionSeparation> {
  const result = new Map<number, ConnectionSeparation>();

  // 1. Group by unordered node pair to assign consistent world-space lanes
  const pairGroups = new Map<string, ConnectionPairInput[]>();
  for (const item of items) {
    const pairKey =
      item.fromName <= item.toName
        ? `${item.fromName}::${item.toName}`
        : `${item.toName}::${item.fromName}`;
    const list = pairGroups.get(pairKey) || [];
    list.push(item);
    pairGroups.set(pairKey, list);
  }

  const pairMeta = new Map<
    number,
    {
      lane: number;
      pairCount: number;
      isBidirectionalLoop: boolean;
      normal: Point;
      curveOffset: Point;
      railOffset: number;
      preferredT: number;
    }
  >();

  for (const group of pairGroups.values()) {
    const count = group.length;
    if (count === 1) {
      const single = group[0];
      pairMeta.set(single.index, {
        lane: 0,
        pairCount: 1,
        isBidirectionalLoop: false,
        normal: { x: 0, y: 0 },
        curveOffset: { x: 0, y: 0 },
        railOffset: 0,
        preferredT: 0.5,
      });
      continue;
    }

    const forwardItems = group
      .filter((g) => g.fromName <= g.toName)
      .sort((a, b) => a.index - b.index);
    const reverseItems = group
      .filter((g) => g.fromName > g.toName)
      .sort((a, b) => a.index - b.index);
    const isBidirectionalLoop = forwardItems.length > 0 && reverseItems.length > 0;
    const ordered = [...forwardItems, ...reverseItems];

    // Canonical axis from lexicographically smaller node -> larger node
    const ref = forwardItems[0] || reverseItems[0];
    const canonFrom = ref.fromName <= ref.toName ? ref.fromCenter : ref.toCenter;
    const canonTo = ref.fromName <= ref.toName ? ref.toCenter : ref.fromCenter;
    const dx = canonTo.x - canonFrom.x;
    const dy = canonTo.y - canonFrom.y;
    const dist = Math.hypot(dx, dy) || 1;
    // World-space perpendicular unit normal to canonical vector
    const normal: Point = { x: -dy / dist, y: dx / dist };

    const bowMag =
      Math.min(Math.max(dist * 0.14, 28), 58) * (isBidirectionalLoop ? 1.15 : 0.92);

    ordered.forEach((item, rank) => {
      const lane =
        count === 2
          ? rank === 0
            ? -1
            : 1
          : count === 3
            ? (rank - 1) * 1.15
            : rank - (count - 1) / 2;

      // Stagger preferred label anchor along the separated paths
      let preferredT = 0.5;
      if (isBidirectionalLoop && count === 2) {
        // Both forward (A->B) and reverse (B->A) sit at t=0.44 from their own source,
        // placing them at opposite horizontal thirds (0.44 vs 0.56 in canonical space)
        preferredT = 0.44;
      } else {
        preferredT = 0.36 + (rank / Math.max(1, count - 1)) * 0.28;
      }

      pairMeta.set(item.index, {
        lane,
        pairCount: count,
        isBidirectionalLoop,
        normal,
        curveOffset: {
          x: normal.x * lane * bowMag,
          y: normal.y * lane * bowMag,
        },
        railOffset: lane * 22,
        preferredT,
      });
    });
  }

  // 2. Spread anchor ports along every node side that has multiple attached edges
  interface SideAttachment {
    connIndex: number;
    end: 'from' | 'to';
    otherCenter: Point;
    boxSpan: number;
    axis: 'x' | 'y';
    laneTieBreak: number;
  }

  const sideGroups = new Map<string, SideAttachment[]>();
  const registerSide = (
    nodeName: string,
    side: string,
    connIndex: number,
    end: 'from' | 'to',
    otherCenter: Point,
    nodeSize: { width: number; height: number },
  ) => {
    if (!['left', 'right', 'top', 'bottom'].includes(side)) return;
    const axis: 'x' | 'y' = side === 'left' || side === 'right' ? 'y' : 'x';
    const boxSpan = axis === 'y' ? nodeSize.height : nodeSize.width;
    const meta = pairMeta.get(connIndex);
    const laneTieBreak = meta
      ? meta.lane * (axis === 'y' ? meta.normal.y : meta.normal.x) * 80
      : 0;
    const key = `${nodeName}::${side}`;
    const list = sideGroups.get(key) || [];
    list.push({ connIndex, end, otherCenter, boxSpan, axis, laneTieBreak });
    sideGroups.set(key, list);
  };

  for (const item of items) {
    registerSide(item.fromName, item.fromPoint, item.index, 'from', item.toCenter, item.fromSize);
    registerSide(item.toName, item.toPoint, item.index, 'to', item.fromCenter, item.toSize);
  }

  const fromOffsets = new Map<number, Point>();
  const toOffsets = new Map<number, Point>();

  for (const attachments of sideGroups.values()) {
    if (attachments.length <= 1) continue;
    const axis = attachments[0].axis;
    const boxSpan = attachments[0].boxSpan;

    // Sort by geometric position of the opposite endpoint + pair lane tie-breaker to prevent border crossings
    const sorted = [...attachments].sort((a, b) => {
      const scoreA = a.otherCenter[axis] + a.laneTieBreak;
      const scoreB = b.otherCenter[axis] + b.laneTieBreak;
      if (Math.abs(scoreA - scoreB) > 1e-3) return scoreA - scoreB;
      return a.connIndex - b.connIndex;
    });

    const usableSpan = Math.min(Math.max(boxSpan * 0.62, 20), (sorted.length - 1) * 16);
    sorted.forEach((att, rank) => {
      const delta = (rank / Math.max(1, sorted.length - 1) - 0.5) * usableSpan;
      const offset: Point = axis === 'y' ? { x: 0, y: delta } : { x: delta, y: 0 };
      if (att.end === 'from') {
        fromOffsets.set(att.connIndex, offset);
      } else {
        toOffsets.set(att.connIndex, offset);
      }
    });
  }

  for (const item of items) {
    const meta = pairMeta.get(item.index)!;
    result.set(item.index, {
      lane: meta.lane,
      pairCount: meta.pairCount,
      isBidirectionalLoop: meta.isBidirectionalLoop,
      fromPortOffset: fromOffsets.get(item.index) || { x: 0, y: 0 },
      toPortOffset: toOffsets.get(item.index) || { x: 0, y: 0 },
      curveOffset: meta.curveOffset,
      railOffset: meta.railOffset,
      preferredT: meta.preferredT,
    });
  }

  return result;
}

function segmentIntersectsBox(a: Point, b: Point, box: RectBox): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (maxX <= box.x1 || minX >= box.x2 || maxY <= box.y1 || minY >= box.y2) {
    return false;
  }
  // Axis-aligned segments (orthogonal polylines)
  if (Math.abs(a.x - b.x) < 1e-3 || Math.abs(a.y - b.y) < 1e-3) {
    return true;
  }
  return true;
}

function polylineHitsObstacles(points: Point[], obstacles: RectBox[]): boolean {
  if (obstacles.length === 0 || points.length < 2) return false;
  for (let i = 0; i < points.length - 1; i++) {
    for (const box of obstacles) {
      if (segmentIntersectsBox(points[i], points[i + 1], box)) return true;
    }
  }
  return false;
}

/**
 * Compute the polyline vertices for an orthogonal connection path.
 * Shared by both SVG path rendering and label placement so labels always sit on the true path.
 * When `obstacles` are provided, long-span edges automatically detour cleanly around blocking nodes.
 */
export function getOrthogonalPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string,
  railOffset: number = 0,
  obstacles: RectBox[] = [],
): Point[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const minSegment = 30;
  const isFromHorizontal = fromPoint === 'left' || fromPoint === 'right';
  const isToHorizontal = toPoint === 'left' || toPoint === 'right';

  const areFacingEachOther = () => {
    if (fromPoint === 'right' && toPoint === 'left' && dx > 0) return true;
    if (fromPoint === 'left' && toPoint === 'right' && dx < 0) return true;
    if (fromPoint === 'bottom' && toPoint === 'top' && dy > 0) return true;
    if (fromPoint === 'top' && toPoint === 'bottom' && dy < 0) return true;
    return false;
  };

  if (isFromHorizontal && isToHorizontal) {
    const fromGoingRight = fromPoint === 'right';
    const toGoingRight = toPoint === 'right';
    if (fromGoingRight === toGoingRight) {
      // Same-side bow (e.g. right -> right) should bow outward beyond both anchors
      if (fromPoint === 'right' && toPoint === 'right') {
        const bowX =
          Math.max(x1, x2) +
          Math.max(minSegment + 24, Math.min(Math.abs(dy) * 0.2, 85)) +
          Math.abs(railOffset);
        return [
          { x: x1, y: y1 },
          { x: bowX, y: y1 },
          { x: bowX, y: y2 },
          { x: x2, y: y2 },
        ];
      }
      if (fromPoint === 'left' && toPoint === 'left') {
        const bowX =
          Math.min(x1, x2) -
          Math.max(minSegment + 24, Math.min(Math.abs(dy) * 0.2, 85)) -
          Math.abs(railOffset);
        return [
          { x: x1, y: y1 },
          { x: bowX, y: y1 },
          { x: bowX, y: y2 },
          { x: x2, y: y2 },
        ];
      }
      const midX = x1 + dx / 2 + railOffset;
      return [
        { x: x1, y: y1 },
        { x: midX, y: y1 },
        { x: midX, y: y2 },
        { x: x2, y: y2 },
      ];
    }
    if (areFacingEachOther()) {
      // When nearly colinear horizontally (a tight horizontal A <-> B loop),
      // bow into a clean top/bottom rail if railOffset is non-zero so the two segments separate visually.
      if (Math.abs(dy) < 18 && Math.abs(railOffset) > 1) {
        const exitX = x1 + (fromGoingRight ? minSegment : -minSegment);
        const entryX = x2 + (toGoingRight ? minSegment : -minSegment);
        const midY = (y1 + y2) / 2 + railOffset * 1.35;
        return [
          { x: x1, y: y1 },
          { x: exitX, y: y1 },
          { x: exitX, y: midY },
          { x: entryX, y: midY },
          { x: entryX, y: y2 },
          { x: x2, y: y2 },
        ];
      }
      const clampedShift = Math.max(-Math.abs(dx) * 0.28, Math.min(Math.abs(dx) * 0.28, railOffset));
      const midX = x1 + dx / 2 + clampedShift;
      const defaultPath: Point[] = [
        { x: x1, y: y1 },
        { x: midX, y: y1 },
        { x: midX, y: y2 },
        { x: x2, y: y2 },
      ];

      // Obstacle-avoiding corridor routing when long-span horizontal edges pierce intermediate boxes
      if (obstacles.length > 0 && Math.abs(dx) > 90 && polylineHitsObstacles(defaultPath, obstacles)) {
        const exitX = x1 + (fromGoingRight ? Math.min(minSegment, Math.abs(dx) * 0.25) : -Math.min(minSegment, Math.abs(dx) * 0.25));
        const entryX = x2 + (toGoingRight ? Math.min(minSegment, Math.abs(dx) * 0.25) : -Math.min(minSegment, Math.abs(dx) * 0.25));
        const spanMinX = Math.min(exitX, entryX);
        const spanMaxX = Math.max(exitX, entryX);
        const spanObstacles = obstacles.filter((b) => b.x2 > spanMinX && b.x1 < spanMaxX);
        if (spanObstacles.length > 0) {
          const candidateYs: number[] = [];
          const minTop = Math.min(...spanObstacles.map((b) => b.y1));
          const maxBottom = Math.max(...spanObstacles.map((b) => b.y2));
          const lanePad = Math.abs(railOffset) * 0.6;
          candidateYs.push(minTop - 22 - lanePad, maxBottom + 22 + lanePad);
          // Also check open horizontal channels between vertically stacked obstacles
          const sortedByY = [...spanObstacles].sort((a, b) => a.y1 - b.y1);
          for (let i = 0; i < sortedByY.length - 1; i++) {
            const gapTop = sortedByY[i].y2;
            const gapBot = sortedByY[i + 1].y1;
            if (gapBot - gapTop >= 26) {
              candidateYs.push((gapTop + gapBot) / 2);
            }
          }
          // Also try passing just above/below each individual blocking obstacle
          for (const b of spanObstacles) {
            candidateYs.push(b.y1 - 18, b.y2 + 18);
          }

          let bestPath: Point[] | null = null;
          let bestCost = Number.POSITIVE_INFINITY;
          for (const routeY of candidateYs) {
            const candidate: Point[] = [
              { x: x1, y: y1 },
              { x: exitX, y: y1 },
              { x: exitX, y: routeY },
              { x: entryX, y: routeY },
              { x: entryX, y: y2 },
              { x: x2, y: y2 },
            ];
            if (!polylineHitsObstacles(candidate, obstacles)) {
              const cost = Math.abs(routeY - y1) + Math.abs(routeY - y2);
              if (cost < bestCost) {
                bestCost = cost;
                bestPath = candidate;
              }
            }
          }
          if (bestPath) return bestPath;
        }
      }

      return defaultPath;
    }
    const offset = Math.max(minSegment, Math.abs(dy) / 2 + 20) + Math.abs(railOffset);
    const shouldGoAbove = dy <= 0;
    const routeY = shouldGoAbove ? Math.min(y1, y2) - offset : Math.max(y1, y2) + offset;
    const exitX = x1 + (fromGoingRight ? minSegment : -minSegment);
    const entryX = x2 + (toGoingRight ? minSegment : -minSegment);
    return [
      { x: x1, y: y1 },
      { x: exitX, y: y1 },
      { x: exitX, y: routeY },
      { x: entryX, y: routeY },
      { x: entryX, y: y2 },
      { x: x2, y: y2 },
    ];
  }

  if (!isFromHorizontal && !isToHorizontal) {
    const fromGoingDown = fromPoint === 'bottom';
    const toGoingDown = toPoint === 'bottom';
    if (fromGoingDown === toGoingDown || areFacingEachOther()) {
      if (Math.abs(dx) < 18 && Math.abs(railOffset) > 1) {
        const exitY = y1 + (fromGoingDown ? minSegment : -minSegment);
        const entryY = y2 + (toGoingDown ? minSegment : -minSegment);
        const midX = (x1 + x2) / 2 + railOffset * 1.35;
        return [
          { x: x1, y: y1 },
          { x: x1, y: exitY },
          { x: midX, y: exitY },
          { x: midX, y: entryY },
          { x: x2, y: entryY },
          { x: x2, y: y2 },
        ];
      }
      const clampedShift = Math.max(-Math.abs(dy) * 0.28, Math.min(Math.abs(dy) * 0.28, railOffset));
      const midY = y1 + dy / 2 + clampedShift;
      return [
        { x: x1, y: y1 },
        { x: x1, y: midY },
        { x: x2, y: midY },
        { x: x2, y: y2 },
      ];
    }
    const offset = Math.max(minSegment, Math.abs(dx) / 2 + 20) + Math.abs(railOffset);
    const shouldGoLeft = dx <= 0;
    const routeX = shouldGoLeft ? Math.min(x1, x2) - offset : Math.max(x1, x2) + offset;
    const exitY = y1 + (fromGoingDown ? minSegment : -minSegment);
    const entryY = y2 + (toGoingDown ? minSegment : -minSegment);
    return [
      { x: x1, y: y1 },
      { x: x1, y: exitY },
      { x: routeX, y: exitY },
      { x: routeX, y: entryY },
      { x: x2, y: entryY },
      { x: x2, y: y2 },
    ];
  }

  if (isFromHorizontal && !isToHorizontal) {
    const fromGoingRight = fromPoint === 'right';
    const canUseSimpleL =
      (fromGoingRight && dx > minSegment) || (!fromGoingRight && dx < -minSegment);
    if (canUseSimpleL) {
      return [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
      ];
    }
    const extendX = x1 + (fromGoingRight ? minSegment : -minSegment);
    return [
      { x: x1, y: y1 },
      { x: extendX, y: y1 },
      { x: extendX, y: y2 },
      { x: x2, y: y2 },
    ];
  }

  const fromGoingDown = fromPoint === 'bottom';
  const canUseSimpleL =
    (fromGoingDown && dy > minSegment) || (!fromGoingDown && dy < -minSegment);
  if (canUseSimpleL) {
    return [
      { x: x1, y: y1 },
      { x: x1, y: y2 },
      { x: x2, y: y2 },
    ];
  }
  const extendY = y1 + (fromGoingDown ? minSegment : -minSegment);
  return [
    { x: x1, y: y1 },
    { x: x1, y: extendY },
    { x: x2, y: extendY },
    { x: x2, y: y2 },
  ];
}

export function polylineToSvgPath(points: Point[], cornerRadius: number = 10): string {
  if (points.length === 0) return '';
  if (points.length <= 2 || cornerRadius <= 0) {
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
      .join(' ');
  }
  const cmds: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const d1x = curr.x - prev.x;
    const d1y = curr.y - prev.y;
    const d2x = next.x - curr.x;
    const d2y = next.y - curr.y;
    const len1 = Math.hypot(d1x, d1y);
    const len2 = Math.hypot(d2x, d2y);
    if (len1 < 1e-3 || len2 < 1e-3) {
      cmds.push(`L ${curr.x} ${curr.y}`);
      continue;
    }
    // Check if nearly colinear (no corner to round)
    const dot = (d1x * d2x + d1y * d2y) / (len1 * len2);
    if (dot > 0.995) {
      cmds.push(`L ${curr.x} ${curr.y}`);
      continue;
    }
    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    const pBeforeX = curr.x - (d1x / len1) * r;
    const pBeforeY = curr.y - (d1y / len1) * r;
    const pAfterX = curr.x + (d2x / len2) * r;
    const pAfterY = curr.y + (d2y / len2) * r;
    cmds.push(`L ${pBeforeX} ${pBeforeY}`);
    cmds.push(`Q ${curr.x} ${curr.y} ${pAfterX} ${pAfterY}`);
  }
  const last = points[points.length - 1];
  cmds.push(`L ${last.x} ${last.y}`);
  return cmds.join(' ');
}

export function getCurvedControlGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string,
  curveOffset: Point = { x: 0, y: 0 },
): {
  p0: Point;
  lead1: Point;
  c1: Point;
  c2: Point;
  lead2: Point;
  p3: Point;
} {
  const fromDir = getAnchorDirection(fromPoint);
  const toDir = getAnchorDirection(toPoint);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const distance = Math.hypot(dx, dy);
  const hasBow = Math.hypot(curveOffset.x, curveOffset.y) > 1;

  // Detect facing horizontal / vertical anchors so control handles never overshoot
  // past the midpoint and curl backwards on close or steeply offset node pairs.
  const facingHorizontal =
    (fromPoint === 'right' && toPoint === 'left' && dx > 0) ||
    (fromPoint === 'left' && toPoint === 'right' && dx < 0);
  const facingVertical =
    (fromPoint === 'bottom' && toPoint === 'top' && dy > 0) ||
    (fromPoint === 'top' && toPoint === 'bottom' && dy < 0);

  let lead = hasBow
    ? Math.min(Math.max(distance * 0.08, 8), 18)
    : Math.min(Math.max(distance * 0.16, 12), 36);
  let control = Math.min(Math.max(distance * 0.32, 24), 120);

  if (facingHorizontal) {
    const absDx = Math.abs(dx);
    lead = Math.min(lead, Math.max(4, absDx * 0.12));
    control = Math.min(control, Math.max(10, absDx * 0.36));
  } else if (facingVertical) {
    const absDy = Math.abs(dy);
    lead = Math.min(lead, Math.max(4, absDy * 0.12));
    control = Math.min(control, Math.max(10, absDy * 0.36));
  }

  const lead1 = { x: x1 + fromDir.x * lead, y: y1 + fromDir.y * lead };
  const lead2 = { x: x2 + toDir.x * lead, y: y2 + toDir.y * lead };
  const c1 = {
    x: lead1.x + fromDir.x * control + curveOffset.x,
    y: lead1.y + fromDir.y * control + curveOffset.y,
  };
  const c2 = {
    x: lead2.x + toDir.x * control + curveOffset.x,
    y: lead2.y + toDir.y * control + curveOffset.y,
  };

  return {
    p0: { x: x1, y: y1 },
    lead1,
    c1,
    c2,
    lead2,
    p3: { x: x2, y: y2 },
  };
}

function samplePolyline(points: Point[], t: number): { point: Point; tangent: Point } {
  if (points.length < 2) {
    return { point: points[0] || { x: 0, y: 0 }, tangent: { x: 1, y: 0 } };
  }
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLengths.push(len);
    total += len;
  }
  if (total < 1e-4) {
    return { point: points[0], tangent: { x: 1, y: 0 } };
  }

  const target = Math.max(0, Math.min(1, t)) * total;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (acc + len >= target || i === segLengths.length - 1) {
      const localT = len > 1e-4 ? (target - acc) / len : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        point: {
          x: a.x + (b.x - a.x) * localT,
          y: a.y + (b.y - a.y) * localT,
        },
        tangent: len > 1e-4 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 },
      };
    }
    acc += len;
  }
  return { point: points[points.length - 1], tangent: { x: 1, y: 0 } };
}

function sampleCubicBezier(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  t: number,
): { point: Point; tangent: Point } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  const x = uuu * p0.x + 3 * uu * t * c1.x + 3 * u * tt * c2.x + ttt * p3.x;
  const y = uuu * p0.y + 3 * uu * t * c1.y + 3 * u * tt * c2.y + ttt * p3.y;

  const dx = 3 * uu * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * tt * (p3.x - c2.x);
  const dy = 3 * uu * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * tt * (p3.y - c2.y);
  const len = Math.hypot(dx, dy);

  return {
    point: { x, y },
    tangent: len > 1e-4 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 },
  };
}

/**
 * Sample an exact point + unit tangent along the rendered connection path.
 */
export function sampleConnectionPath(
  linePattern: 'orthogonal' | 'curved' | 'stepped' | 'straight',
  fromPos: Point,
  toPos: Point,
  fromPoint: string,
  toPoint: string,
  t: number,
  curveOffset?: Point,
  railOffset?: number,
  obstacles?: RectBox[],
): { point: Point; tangent: Point } {
  if (linePattern === 'curved') {
    const geom = getCurvedControlGeometry(
      fromPos.x,
      fromPos.y,
      toPos.x,
      toPos.y,
      fromPoint,
      toPoint,
      curveOffset,
    );
    return sampleCubicBezier(geom.lead1, geom.c1, geom.c2, geom.lead2, t);
  }
  if (linePattern === 'stepped') {
    const midX = (fromPos.x + toPos.x) / 2 + (railOffset || 0);
    return samplePolyline(
      [
        fromPos,
        { x: midX, y: fromPos.y },
        { x: midX, y: toPos.y },
        toPos,
      ],
      t,
    );
  }
  if (linePattern === 'straight') {
    return samplePolyline([fromPos, toPos], t);
  }
  return samplePolyline(
    getOrthogonalPoints(
      fromPos.x,
      fromPos.y,
      toPos.x,
      toPos.y,
      fromPoint,
      toPoint,
      railOffset,
      obstacles,
    ),
    t,
  );
}

function overlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  if (ox <= 0) return 0;
  const oy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (oy <= 0) return 0;
  return ox * oy;
}

function makeBox(cx: number, cy: number, width: number, height: number, pad: number = 0): RectBox {
  return {
    x1: cx - width / 2 - pad,
    y1: cy - height / 2 - pad,
    x2: cx + width / 2 + pad,
    y2: cy + height / 2 + pad,
  };
}

/**
 * Compute collision-free, path-accurate label coordinates across ALL connections in one pass.
 */
export function computeConnectionLabelLayouts(
  inputs: ConnectionLayoutInput[],
  objects: CanvasObject[],
  designGroups: Array<{
    x?: number;
    y?: number;
    uidata?: { x?: number; y?: number };
  }> = [],
): Map<number, ConnectionLabelLayout> {
  const layouts = new Map<number, ConnectionLabelLayout>();

  // Precompute static obstacle boxes (nodes + design group header pills)
  const nodeBoxes: RectBox[] = [];
  for (const obj of objects) {
    if (obj.type === 'line' || obj.type === 'arrow') continue;
    const pad = 10;
    nodeBoxes.push({
      x1: obj.x - pad,
      y1: obj.y - pad,
      x2: obj.x + obj.width + pad,
      y2: obj.y + obj.height + pad,
    });
  }

  const groupHeaderBoxes: RectBox[] = [];
  for (const g of designGroups) {
    const gx = g.x ?? g.uidata?.x;
    const gy = g.y ?? g.uidata?.y;
    if (typeof gx !== 'number' || typeof gy !== 'number') continue;
    groupHeaderBoxes.push({
      x1: gx - 6,
      y1: gy - 32,
      x2: gx + 210,
      y2: gy + 10,
    });
  }

  // Group direct siblings so parallel edges between the same pair immediately stagger
  const siblingGroups = new Map<string, number[]>();
  for (const item of inputs) {
    const key = [item.fromName, item.toName].sort().join('::');
    const list = siblingGroups.get(key) || [];
    list.push(item.index);
    siblingGroups.set(key, list);
  }

  // Place shorter edges first (they have fewer candidate spots along the path);
  // longer arcs have abundant room along their curve to slide cleanly around placed labels.
  const ordered = [...inputs].sort((a, b) => {
    const da = Math.hypot(a.toPos.x - a.fromPos.x, a.toPos.y - a.fromPos.y);
    const db = Math.hypot(b.toPos.x - b.fromPos.x, b.toPos.y - b.fromPos.y);
    return da - db;
  });

  const placedLabelBoxes: RectBox[] = [];

  for (const item of ordered) {
    const wrapped = wrapConnectionLabel(item.label, {
      expanded: item.isExpanded,
      stepNum: item.stepNum,
    });

    const hasVisualBox = !item.isHidden && wrapped.width > 0;
    const boxW = wrapped.width || 24;
    const boxH = wrapped.height || 24;

    const pairKey = [item.fromName, item.toName].sort().join('::');
    const siblings = siblingGroups.get(pairKey) || [item.index];
    const siblingRank = Math.max(0, siblings.indexOf(item.index));
    const siblingCount = siblings.length;

    const baseT =
      typeof item.preferredT === 'number'
        ? item.preferredT
        : siblingCount > 1
          ? 0.35 + (siblingRank / Math.max(1, siblingCount - 1)) * 0.3
          : 0.5;

    const tCandidates = Array.from(
      new Set([baseT, 0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8]),
    );
    const perpOffsets = [0, -22, 22, -40, 40];

    let bestScore = Number.POSITIVE_INFINITY;
    let bestPoint: Point = sampleConnectionPath(
      item.linePattern,
      item.fromPos,
      item.toPos,
      item.fromPoint,
      item.toPoint,
      baseT,
      item.curveOffset,
      item.railOffset,
      item.obstacles,
    ).point;
    let bestT = baseT;

    if (hasVisualBox) {
      for (const t of tCandidates) {
        const { point, tangent } = sampleConnectionPath(
          item.linePattern,
          item.fromPos,
          item.toPos,
          item.fromPoint,
          item.toPoint,
          t,
          item.curveOffset,
          item.railOffset,
          item.obstacles,
        );
        const perpX = -tangent.y;
        const perpY = tangent.x;

        for (const offset of perpOffsets) {
          const cx = point.x + perpX * offset;
          const cy = point.y + perpY * offset;
          const candidateBox = makeBox(cx, cy, boxW, boxH, 4);

          let score = Math.abs(t - baseT) * 70 + Math.abs(offset) * 3.2;

          for (const nb of nodeBoxes) {
            const area = overlapArea(candidateBox, nb);
            if (area > 0) score += 12000 + area * 12;
          }

          for (const lb of placedLabelBoxes) {
            const area = overlapArea(candidateBox, lb);
            if (area > 0) score += 9000 + area * 14;
          }

          for (const gb of groupHeaderBoxes) {
            const area = overlapArea(candidateBox, gb);
            if (area > 0) score += 3500 + area * 6;
          }

          if (score < bestScore) {
            bestScore = score;
            bestPoint = { x: cx, y: cy };
            bestT = t;
            // Fast exit if completely collision-free right on the preferred midpoint
            if (score < 1) break;
          }
        }
        if (bestScore < 1) break;
      }

      placedLabelBoxes.push(makeBox(bestPoint.x, bestPoint.y, boxW, boxH, 4));
    }

    layouts.set(item.index, {
      x: bestPoint.x,
      y: bestPoint.y,
      text: wrapped.text,
      lines: wrapped.lines,
      width: wrapped.width,
      height: wrapped.height,
      anchorT: bestT,
    });
  }

  return layouts;
}
