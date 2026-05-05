import React, { useEffect, useRef, useState } from 'react';
import { Line, Arrow, Circle, Group, Path, Text, Rect, Label, Tag } from 'react-konva';
import { Connection, CanvasObject } from '../types';
import { ConnectionType, getConnectionTypeDefinition, getDefaultStyleForType } from '../lib/connectionTypes';

interface FlowAnimationConfig {
  mode: 'off' | 'sequential' | 'async';
  runId: number;
  speed?: number;
  dotColor?: string;
  dotRadius?: number;
}

interface ConnectionRendererProps {
  connections: Connection[];
  objects: CanvasObject[];
  groupDragState?: {
    groupId: string;
    objectNames: string[];
    offsetX: number;
    offsetY: number;
  } | null;
  activeConnectionIndex?: number | null;
  onConnectionClick?: (index: number) => void;
  flowAnimation?: FlowAnimationConfig;
}

interface Point {
  x: number;
  y: number;
}

/**
 * Helper function to get anchor position based on object and anchor point
 * Applies groupDragState offset for real-time visual updates during group drag
 */
const getAnchorPosition = (
  objName: string,
  position: string,
  objects: CanvasObject[],
  groupDragState?: {
    groupId: string;
    objectNames: string[];
    offsetX: number;
    offsetY: number;
  } | null
): { x: number; y: number } => {
  const obj = objects.find(o => o.name === objName);
  if (!obj) return { x: 0, y: 0 };

  // Apply group drag offset if this object is being dragged as part of a group
  const offsetX = groupDragState && groupDragState.objectNames.includes(objName) ? groupDragState.offsetX : 0;
  const offsetY = groupDragState && groupDragState.objectNames.includes(objName) ? groupDragState.offsetY : 0;

  let x = obj.x + offsetX;
  let y = obj.y + offsetY;

  if (obj.type === 'line' || obj.type === 'arrow') {
    const points = obj.points || [0, 0, obj.width, 0];
    if (position === 'start') {
      x += points[0];
      y += points[1];
    } else {
      x += points[2];
      y += points[3];
    }
  } else {
    switch (position) {
      case 'top':
        x += obj.width / 2;
        break;
      case 'right':
        x += obj.width;
        y += obj.height / 2;
        break;
      case 'bottom':
        x += obj.width / 2;
        y += obj.height;
        break;
      case 'left':
        y += obj.height / 2;
        break;
    }
  }

  return { x, y };
};

/**
 * Helper function to convert borderStyle to stroke dash array
 */
const getBorderDashArray = (borderStyle?: 'solid' | 'dashed' | 'dotted'): number[] | undefined => {
  switch (borderStyle) {
    case 'dashed':
      return [10, 5];
    case 'dotted':
      return [2, 4];
    case 'solid':
    default:
      return undefined;
  }
};

/**
 * Calculate midpoint between two points
 */
const getMidpoint = (x1: number, y1: number, x2: number, y2: number) => ({
  x: (x1 + x2) / 2,
  y: (y1 + y2) / 2,
});

const getAnchorDirection = (anchorPoint: string): { x: number; y: number } => {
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
};

/**
 * Calculate angle between two points
 */
const getAngle = (x1: number, y1: number, x2: number, y2: number) => {
  return Math.atan2(y2 - y1, x2 - x1);
};

/**
 * Resolve anchor points based on current object geometry so arrows always
 * approach target from the exterior-facing side.
 */
const resolveRenderAnchors = (
  fromObj: CanvasObject | undefined,
  toObj: CanvasObject | undefined,
  fallbackFromPoint: string,
  fallbackToPoint: string
): { fromPoint: string; toPoint: string } => {
  if (!fromObj || !toObj) {
    return { fromPoint: fallbackFromPoint, toPoint: fallbackToPoint };
  }

  const fromIsLinear = fromObj.type === 'line' || fromObj.type === 'arrow';
  const toIsLinear = toObj.type === 'line' || toObj.type === 'arrow';

  if (fromIsLinear || toIsLinear) {
    return { fromPoint: fallbackFromPoint, toPoint: fallbackToPoint };
  }

  const fromCenter = {
    x: fromObj.x + fromObj.width / 2,
    y: fromObj.y + fromObj.height / 2,
  };
  const toCenter = {
    x: toObj.x + toObj.width / 2,
    y: toObj.y + toObj.height / 2,
  };

  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;

  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0
      ? { fromPoint: 'right', toPoint: 'left' }
      : { fromPoint: 'left', toPoint: 'right' };
  }

  return dy > 0
    ? { fromPoint: 'bottom', toPoint: 'top' }
    : { fromPoint: 'top', toPoint: 'bottom' };
};

const getDirectionalArrowPoints = (
  position: { x: number; y: number },
  anchorPoint: string,
  direction: 'into-target' | 'out-of-source',
  arrowLength: number = 18,
  outsideOffset: number = 1
): number[] => {
  const { x, y } = position;

  if (direction === 'into-target') {
    switch (anchorPoint) {
      case 'right':
        return [x + arrowLength + outsideOffset, y, x + outsideOffset, y];
      case 'left':
        return [x - arrowLength - outsideOffset, y, x - outsideOffset, y];
      case 'bottom':
        return [x, y + arrowLength + outsideOffset, x, y + outsideOffset];
      case 'top':
        return [x, y - arrowLength - outsideOffset, x, y - outsideOffset];
      default:
        return [x + arrowLength + outsideOffset, y, x + outsideOffset, y];
    }
  }

  switch (anchorPoint) {
    case 'right':
      return [x - arrowLength + outsideOffset, y, x + outsideOffset, y];
    case 'left':
      return [x + arrowLength - outsideOffset, y, x - outsideOffset, y];
    case 'bottom':
      return [x, y - arrowLength + outsideOffset, x, y + outsideOffset];
    case 'top':
      return [x, y + arrowLength - outsideOffset, x, y - outsideOffset];
    default:
      return [x - arrowLength + outsideOffset, y, x + outsideOffset, y];
  }
};

const getExteriorAnchorPosition = (
  position: { x: number; y: number },
  anchorPoint: string,
  clearance: number = 8
): { x: number; y: number } => {
  switch (anchorPoint) {
    case 'right':
      return { x: position.x + clearance, y: position.y };
    case 'left':
      return { x: position.x - clearance, y: position.y };
    case 'bottom':
      return { x: position.x, y: position.y + clearance };
    case 'top':
      return { x: position.x, y: position.y - clearance };
    default:
      return position;
  }
};

const getAdaptiveExteriorClearance = (
  obj: CanvasObject | undefined,
  anchorDistance: number,
  borderThickness: number
): number => {
  const baseClearance = 10;
  const sizeBoost = obj ? Math.min(Math.min(obj.width, obj.height) * 0.09, 9) : 0;
  const densityBoost = anchorDistance < 260 ? Math.min((260 - anchorDistance) / 10, 14) : 0;
  const strokeBoost = Math.min(Math.max(borderThickness - 2, 0), 3);
  const userBoost = obj?.type === 'user' ? 6 : 0;

  return Math.min(baseClearance + sizeBoost + densityBoost + strokeBoost + userBoost, 28);
};

/**
 * Render diamond shape for aggregation/composition
 */
const renderDiamond = (
  x: number,
  y: number,
  angle: number,
  filled: boolean,
  color: string,
  size: number = 12
) => {
  const points = [
    0, 0,
    size, size / 2,
    0, size,
    -size, size / 2,
  ];
  
  return (
    <Group x={x} y={y} rotation={(angle * 180) / Math.PI}>
      <Line
        points={points}
        closed={true}
        fill={filled ? color : 'white'}
        stroke={color}
        strokeWidth={2}
      />
    </Group>
  );
};

/**
 * Render hollow triangle for generalization/inheritance
 */
const renderHollowTriangle = (
  x: number,
  y: number,
  angle: number,
  color: string,
  size: number = 12
) => {
  const height = size * 1.5;
  const width = size;
  
  const points = [
    0, 0,
    -width / 2, height,
    width / 2, height,
  ];
  
  return (
    <Group x={x} y={y} rotation={(angle * 180) / Math.PI}>
      <Line
        points={points}
        closed={true}
        fill="white"
        stroke={color}
        strokeWidth={2}
      />
    </Group>
  );
};

/**
 * Render double-headed arrow for bidirectional connections
 */
const renderBidirectionalArrow = (
  points: number[],
  color: string,
  thickness: number,
  dashArray?: number[]
) => {
  return (
    <Group>
      <Arrow
        points={points}
        stroke={color}
        strokeWidth={thickness}
        fill={color}
        dash={dashArray}
        opacity={0.8}
        pointerLength={10}
        pointerWidth={10}
        pointerAtBeginning={true}
      />
    </Group>
  );
};

/**
 * Generate smooth curved path with improved bezier curves (like eraser.io)
 */
const getSmoothCurvedPath = (x1: number, y1: number, x2: number, y2: number): string => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const distance = Math.sqrt(dx * dx + dy * dy);
  
  // Calculate control points for smooth S-curve
  // Control points are offset horizontally for natural flow
  const controlOffset = Math.min(distance * 0.5, 150); // Cap the offset for very long lines
  
  const isHorizontal = Math.abs(dx) > Math.abs(dy);
  
  if (isHorizontal) {
    // For horizontal connections, control points offset in X direction
    const controlX1 = x1 + controlOffset;
    const controlX2 = x2 - controlOffset;
    return `M ${x1} ${y1} C ${controlX1} ${y1}, ${controlX2} ${y2}, ${x2} ${y2}`;
  } else {
    // For vertical connections, control points offset in Y direction
    const controlY1 = y1 + controlOffset;
    const controlY2 = y2 - controlOffset;
    return `M ${x1} ${y1} C ${x1} ${controlY1}, ${x2} ${controlY2}, ${x2} ${y2}`;
  }
};

const pointsToPath = (points: Point[]): string => {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');
};

const sampleCubicBezier = (
  start: Point,
  control1: Point,
  control2: Point,
  end: Point,
  samples: number = 24
): Point[] => {
  const points: Point[] = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const inv = 1 - t;
    const x =
      inv * inv * inv * start.x +
      3 * inv * inv * t * control1.x +
      3 * inv * t * t * control2.x +
      t * t * t * end.x;
    const y =
      inv * inv * inv * start.y +
      3 * inv * inv * t * control1.y +
      3 * inv * t * t * control2.y +
      t * t * t * end.y;
    points.push({ x, y });
  }
  return points;
};

const getCurvedRoutePointsWithAnchors = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string
): Point[] => {
  const fromDir = getAnchorDirection(fromPoint);
  const toDir = getAnchorDirection(toPoint);

  const dx = x2 - x1;
  const dy = y2 - y1;
  const distance = Math.sqrt(dx * dx + dy * dy);

  const lead = Math.min(Math.max(distance * 0.2, 18), 48);
  const control = Math.min(Math.max(distance * 0.35, 32), 140);

  const start: Point = { x: x1, y: y1 };
  const fromLead: Point = { x: x1 + fromDir.x * lead, y: y1 + fromDir.y * lead };
  const toLead: Point = { x: x2 + toDir.x * lead, y: y2 + toDir.y * lead };
  const control1: Point = { x: fromLead.x + fromDir.x * control, y: fromLead.y + fromDir.y * control };
  const control2: Point = { x: toLead.x + toDir.x * control, y: toLead.y + toDir.y * control };
  const end: Point = { x: x2, y: y2 };

  const bezierPoints = sampleCubicBezier(fromLead, control1, control2, toLead, 26);

  return [start, fromLead, ...bezierPoints.slice(1, -1), toLead, end];
};

const getSteppedRoutePoints = (x1: number, y1: number, x2: number, y2: number): Point[] => {
  const midX = (x1 + x2) / 2;
  return [
    { x: x1, y: y1 },
    { x: midX, y: y1 },
    { x: midX, y: y2 },
    { x: x2, y: y2 },
  ];
};

const getOrthogonalRoutePoints = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string
): Point[] => {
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

    if (fromGoingRight === toGoingRight || areFacingEachOther()) {
      const midX = x1 + dx / 2;
      return [
        { x: x1, y: y1 },
        { x: midX, y: y1 },
        { x: midX, y: y2 },
        { x: x2, y: y2 },
      ];
    }

    const offset = Math.max(minSegment, Math.abs(dy) / 2 + 20);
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
      const midY = y1 + dy / 2;
      return [
        { x: x1, y: y1 },
        { x: x1, y: midY },
        { x: x2, y: midY },
        { x: x2, y: y2 },
      ];
    }

    const offset = Math.max(minSegment, Math.abs(dx) / 2 + 20);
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
    const canUseSimpleL = (fromGoingRight && dx > minSegment) || (!fromGoingRight && dx < -minSegment);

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

  if (!isFromHorizontal && isToHorizontal) {
    const fromGoingDown = fromPoint === 'bottom';
    const canUseSimpleL = (fromGoingDown && dy > minSegment) || (!fromGoingDown && dy < -minSegment);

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

  const midX = x1 + dx / 2;
  return [
    { x: x1, y: y1 },
    { x: midX, y: y1 },
    { x: midX, y: y2 },
    { x: x2, y: y2 },
  ];
};

const getPointAlongPolyline = (points: Point[], progress: number): Point | null => {
  if (points.length < 2) return null;
  if (progress <= 0) return points[0];
  if (progress >= 1) return points[points.length - 1];

  const lengths: number[] = [];
  let totalLength = 0;

  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    const segmentLength = Math.sqrt(dx * dx + dy * dy);
    lengths.push(segmentLength);
    totalLength += segmentLength;
  }

  if (totalLength === 0) return points[0];

  const targetLength = totalLength * progress;
  let traversed = 0;

  for (let i = 0; i < lengths.length; i += 1) {
    const segmentLength = lengths[i];
    if (traversed + segmentLength >= targetLength) {
      const localT = (targetLength - traversed) / segmentLength;
      const start = points[i];
      const end = points[i + 1];
      return {
        x: start.x + (end.x - start.x) * localT,
        y: start.y + (end.y - start.y) * localT,
      };
    }
    traversed += segmentLength;
  }

  return points[points.length - 1];
};

const getSmoothCurvedPathWithAnchors = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string
): string => {
  const points = getCurvedRoutePointsWithAnchors(x1, y1, x2, y2, fromPoint, toPoint);
  return pointsToPath(points);
};

/**
 * Generate curved path points (legacy - keeping for compatibility)
 */
const getCurvedPath = (x1: number, y1: number, x2: number, y2: number): string => {
  return getSmoothCurvedPath(x1, y1, x2, y2);
};

/**
 * Generate stepped path points (for message queues)
 */
const getSteppedPath = (x1: number, y1: number, x2: number, y2: number): string => {
  return pointsToPath(getSteppedRoutePoints(x1, y1, x2, y2));
};

/**
 * Generate orthogonal (rectilinear) path with 90-degree corners like Eraser.io
 * This intelligently routes based on anchor positions for natural-looking connections
 */
const getOrthogonalPath = (
  x1: number, 
  y1: number, 
  x2: number, 
  y2: number,
  fromPoint: string,
  toPoint: string
): string => {
  return pointsToPath(getOrthogonalRoutePoints(x1, y1, x2, y2, fromPoint, toPoint));
};

/**
 * Main ConnectionRenderer component - renders styled connections between canvas objects
 */
const ConnectionRenderer: React.FC<ConnectionRendererProps> = ({
  connections,
  objects,
  groupDragState,
  activeConnectionIndex,
  onConnectionClick,
  flowAnimation,
}) => {
  const [animationClock, setAnimationClock] = useState(0);
  const animationStartRef = useRef<number>(null);

  useEffect(() => {
    if (!flowAnimation || flowAnimation.mode === 'off') {
      animationStartRef.current = null;
      setAnimationClock(0);
      return;
    }

    const startTime = performance.now();
    animationStartRef.current = startTime;
    setAnimationClock(startTime);

    let rafId = 0;
    const tick = (time: number) => {
      setAnimationClock(time);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [flowAnimation?.mode, flowAnimation?.runId, flowAnimation?.speed]);
  
  const renderConnectionComponent = (conn: Connection, index: number) => {
    // All the logic from the original .map() callback

        // Extract from and to names
        const fromName = typeof conn.from === 'string' ? conn.from : conn.from.name;
        const toName = typeof conn.to === 'string' ? conn.to : conn.to.name;

        const fromObj = objects.find(o => o.name === fromName);
        const toObj = objects.find(o => o.name === toName);
        const resolvedAnchors = resolveRenderAnchors(fromObj, toObj, conn.fromPoint, conn.toPoint);

        // Determine connection type and get default styles
        const connectionType = (conn.connectionType as ConnectionType) || ConnectionType.DEFAULT;
        const typeDefinition = getConnectionTypeDefinition(connectionType);
        const defaultStyle = typeDefinition?.defaultStyle || getDefaultStyleForType(ConnectionType.DEFAULT);

        // Merge default styles with custom uidata styles
        const borderColor = conn.uidata?.borderColor || defaultStyle.borderColor;
        const borderThickness = conn.uidata?.borderThickness || defaultStyle.borderThickness;
        const borderStyle = conn.uidata?.borderStyle || defaultStyle.borderStyle;
        const arrowType = conn.uidata?.arrowType || defaultStyle.arrowType;
        const linePattern = conn.uidata?.linePattern || defaultStyle.linePattern;
        const dashArray = getBorderDashArray(borderStyle);

        // Get anchor positions (with group drag offset applied) and push into exterior space
        const fromAnchorPos = getAnchorPosition(fromName, resolvedAnchors.fromPoint, objects, groupDragState);
        const toAnchorPos = getAnchorPosition(toName, resolvedAnchors.toPoint, objects, groupDragState);
        const anchorDistance = Math.hypot(toAnchorPos.x - fromAnchorPos.x, toAnchorPos.y - fromAnchorPos.y);
        const fromClearance = getAdaptiveExteriorClearance(fromObj, anchorDistance, borderThickness);
        const toClearance = getAdaptiveExteriorClearance(toObj, anchorDistance, borderThickness);
        const fromPos = fromAnchorPos;
        const toPos = getExteriorAnchorPosition(toAnchorPos, resolvedAnchors.toPoint, toClearance);

        const angle = getAngle(fromPos.x, fromPos.y, toPos.x, toPos.y);
        const midpoint = getMidpoint(fromPos.x, fromPos.y, toPos.x, toPos.y);

        // --- BEGIN: Calculate label offset for multiple connections ---
        const labelOffset = { x: 0, y: 0 };
        const siblingConnections = connections.filter(
          (c) =>
            c.name &&
            (((typeof c.from === 'string' ? c.from : c.from.name) === fromName && (typeof c.to === 'string' ? c.to : c.to.name) === toName) ||
              ((typeof c.from === 'string' ? c.from : c.from.name) === toName && (typeof c.to === 'string' ? c.to : c.to.name) === fromName))
        );

        if (siblingConnections.length > 1) {
          const siblingIndex = siblingConnections.findIndex(c => c === conn);
          const perpAngle = angle + Math.PI / 2;
          const isHorizontalish = Math.abs(Math.cos(angle)) > 0.7071; // cos(45deg)

          const offsetDistance = isHorizontalish
            ? 22 // Stack vertically for horizontal-ish lines (based on label height)
            : 90; // Stack horizontally for vertical-ish lines (based on typical label width)

          const totalSpread = (siblingConnections.length - 1) * offsetDistance;
          const currentOffset = siblingIndex * offsetDistance - totalSpread / 2;

          labelOffset.x = Math.cos(perpAngle) * currentOffset;
          labelOffset.y = Math.sin(perpAngle) * currentOffset;
        }
        // --- END: Calculate label offset ---

        // Default to orthogonal (90-degree corners) for professional appearance
        const effectiveLinePattern = linePattern || 'orthogonal';

        // Calculate path data based on line pattern (used for highlight and hit area)
        const getPathData = (): string => {
          if (effectiveLinePattern === 'curved') {
            return getSmoothCurvedPathWithAnchors(
              fromPos.x,
              fromPos.y,
              toPos.x,
              toPos.y,
              resolvedAnchors.fromPoint,
              resolvedAnchors.toPoint
            );
          }
          if (effectiveLinePattern === 'stepped') {
            return getSteppedPath(fromPos.x, fromPos.y, toPos.x, toPos.y);
          }
          // orthogonal or straight
          return getOrthogonalPath(
            fromPos.x,
            fromPos.y,
            toPos.x,
            toPos.y,
            resolvedAnchors.fromPoint,
            resolvedAnchors.toPoint
          );
        };

        const pathData = getPathData();

        const renderFlowDot = () => {
          if (!flowAnimation || flowAnimation.mode === 'off') return null;
          if (connections.length === 0 || animationStartRef.current === null) return null;

          const speed = Math.max(flowAnimation.speed || 1, 0.25);
          const baseSegmentDuration = 1700 / speed;
          const elapsed = Math.max(0, animationClock - animationStartRef.current);

          let progress: number | null = null;

          if (flowAnimation.mode === 'sequential') {
            const activeIndex = Math.floor(elapsed / baseSegmentDuration) % connections.length;
            if (activeIndex !== index) {
              return null;
            }
            progress = (elapsed % baseSegmentDuration) / baseSegmentDuration;
          } else {
            const asyncCycleDuration = baseSegmentDuration * 1.1;
            const staggerMs = 220;
            progress = ((elapsed + index * staggerMs) % asyncCycleDuration) / asyncCycleDuration;
          }

          const routePoints =
            effectiveLinePattern === 'curved'
              ? getCurvedRoutePointsWithAnchors(
                  fromPos.x,
                  fromPos.y,
                  toPos.x,
                  toPos.y,
                  resolvedAnchors.fromPoint,
                  resolvedAnchors.toPoint
                )
              : effectiveLinePattern === 'stepped'
                ? getSteppedRoutePoints(fromPos.x, fromPos.y, toPos.x, toPos.y)
                : getOrthogonalRoutePoints(
                    fromPos.x,
                    fromPos.y,
                    toPos.x,
                    toPos.y,
                    resolvedAnchors.fromPoint,
                    resolvedAnchors.toPoint
                  );

          const point = getPointAlongPolyline(routePoints, progress);
          if (!point) return null;

          const radius = flowAnimation.dotRadius || 7;
          const color = flowAnimation.dotColor || '#0EA5E9';

          return (
            <Group>
              <Circle x={point.x} y={point.y} radius={radius + 3} fill={color} opacity={0.2} />
              <Circle x={point.x} y={point.y} radius={radius} fill={color} opacity={0.95} />
            </Group>
          );
        };

        // Render based on arrow type and line pattern
        const renderConnection = () => {
          // Default to orthogonal (90-degree corners) for professional appearance
          const effectiveLinePattern = linePattern || 'orthogonal';
          
          // Handle different line patterns
          if (effectiveLinePattern === 'curved') {
            const pathData = getSmoothCurvedPathWithAnchors(
              fromPos.x,
              fromPos.y,
              toPos.x,
              toPos.y,
              resolvedAnchors.fromPoint,
              resolvedAnchors.toPoint
            );
            const targetArrowPoints = [toPos.x, toPos.y, toAnchorPos.x, toAnchorPos.y];
            const sourceArrowPoints = getDirectionalArrowPoints(fromAnchorPos, resolvedAnchors.fromPoint, 'out-of-source', 18, 0);
            
            // Render the curved path
            const baseCurve = (
              <Path
                data={pathData}
                stroke={borderColor}
                strokeWidth={borderThickness}
                dash={dashArray}
                opacity={0.8}
              />
            );

            // Add arrow heads based on arrow type
            if (arrowType === 'filled' || arrowType === 'open') {
              return (
                <Group key={`connection-${index}`}>
                  {baseCurve}
                  <Arrow
                    points={targetArrowPoints}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={arrowType === 'filled' ? borderColor : 'transparent'}
                    pointerLength={10}
                    pointerWidth={10}
                  />
                </Group>
              );
            } else if (arrowType === 'double') {
              return (
                <Group key={`connection-${index}`}>
                  {baseCurve}
                  <Arrow
                    points={sourceArrowPoints}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={borderColor}
                    pointerLength={10}
                    pointerWidth={10}
                  />
                  <Arrow
                    points={targetArrowPoints}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={borderColor}
                    pointerLength={10}
                    pointerWidth={10}
                  />
                </Group>
              );
            } else if (arrowType === 'diamond' || arrowType === 'hollow-diamond') {
              return (
                <Group key={`connection-${index}`}>
                  {baseCurve}
                  {renderDiamond(fromPos.x, fromPos.y, angle, arrowType === 'diamond', borderColor)}
                </Group>
              );
            } else if (arrowType === 'hollow-triangle') {
              return (
                <Group key={`connection-${index}`}>
                  {baseCurve}
                  {renderHollowTriangle(toPos.x, toPos.y, angle, borderColor)}
                </Group>
              );
            }
            
            return (
              <Group key={`connection-${index}`}>
                {baseCurve}
              </Group>
            );
          }

          if (effectiveLinePattern === 'stepped') {
            const pathData = getSteppedPath(fromPos.x, fromPos.y, toPos.x, toPos.y);
            const targetArrowPoints = [toPos.x, toPos.y, toAnchorPos.x, toAnchorPos.y];
            return (
              <Group key={`connection-${index}`}>
                <Path
                  data={pathData}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  dash={dashArray}
                  opacity={0.8}
                />
                {arrowType === 'filled' && (
                  <Arrow
                    points={targetArrowPoints}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={borderColor}
                    pointerLength={10}
                    pointerWidth={10}
                  />
                )}
              </Group>
            );
          }

          // Use orthogonal routing (90-degree corners) by default or when explicitly set
          if (effectiveLinePattern === 'orthogonal' || effectiveLinePattern === 'straight') {
            const pathData = getOrthogonalPath(
              fromPos.x, 
              fromPos.y, 
              toPos.x, 
              toPos.y,
              resolvedAnchors.fromPoint,
              resolvedAnchors.toPoint
            );
            
            // Render the orthogonal path
            const basePath = (
              <Path
                data={pathData}
                stroke={borderColor}
                strokeWidth={borderThickness}
                dash={dashArray}
                opacity={0.8}
                lineCap="round"
                lineJoin="round"
              />
            );

            // Calculate arrow direction based on toPoint anchor
            // Arrow should point INTO the target object from outside
            const getArrowPoints = () => {
              return [toPos.x, toPos.y, toAnchorPos.x, toAnchorPos.y];
            };

            const getStartArrowPoints = () => {
              return getDirectionalArrowPoints(fromAnchorPos, resolvedAnchors.fromPoint, 'out-of-source', 18, 0);
            };

            // Add arrow heads based on arrow type
            if (arrowType === 'filled' || arrowType === 'open') {
              return (
                <Group key={`connection-${index}`}>
                  {basePath}
                  <Arrow
                    points={getArrowPoints()}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={arrowType === 'filled' ? borderColor : 'transparent'}
                    pointerLength={12}
                    pointerWidth={12}
                  />
                </Group>
              );
            } else if (arrowType === 'double') {
              return (
                <Group key={`connection-${index}`}>
                  {basePath}
                  <Arrow
                    points={getStartArrowPoints()}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={borderColor}
                    pointerLength={12}
                    pointerWidth={12}
                  />
                  <Arrow
                    points={getArrowPoints()}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    fill={borderColor}
                    pointerLength={12}
                    pointerWidth={12}
                  />
                </Group>
              );
            } else if (arrowType === 'diamond' || arrowType === 'hollow-diamond') {
              // Calculate angle and offset position based on fromPoint direction for orthogonal paths
              let diamondAngle = 0;
              let diamondX = fromPos.x;
              let diamondY = fromPos.y;
              const diamondOffset = 10; // Offset to position diamond outside the object
              
              switch (resolvedAnchors.fromPoint) {
                case 'right':
                  diamondAngle = Math.PI / 2; // pointing right
                  diamondX += diamondOffset;
                  break;
                case 'left':
                  diamondAngle = -Math.PI / 2; // pointing left
                  diamondX -= diamondOffset;
                  break;
                case 'bottom':
                  diamondAngle = Math.PI; // pointing down
                  diamondY += diamondOffset;
                  break;
                case 'top':
                  diamondAngle = 0; // pointing up
                  diamondY -= diamondOffset;
                  break;
              }
              return (
                <Group key={`connection-${index}`}>
                  {basePath}
                  {renderDiamond(diamondX, diamondY, diamondAngle, arrowType === 'diamond', borderColor)}
                </Group>
              );
            } else if (arrowType === 'hollow-triangle') {
              // Calculate angle and offset position based on toPoint direction for orthogonal paths
              let triangleAngle = 0;
              let triangleX = toPos.x;
              let triangleY = toPos.y;
              const triangleOffset = 2; // Offset to position triangle outside the object
              
              switch (resolvedAnchors.toPoint) {
                case 'right':
                  triangleAngle = -Math.PI / 2; // pointing left (into right side)
                  triangleX += triangleOffset;
                  break;
                case 'left':
                  triangleAngle = Math.PI / 2; // pointing right (into left side)
                  triangleX -= triangleOffset;
                  break;
                case 'bottom':
                  triangleAngle = Math.PI; // pointing up (into bottom side)
                  triangleY += triangleOffset;
                  break;
                case 'top':
                  triangleAngle = Math.PI; // pointing down (into top side)
                  triangleY -= triangleOffset;
                  break;
              }
              return (
                <Group key={`connection-${index}`}>
                  {basePath}
                  {renderHollowTriangle(triangleX, triangleY, triangleAngle, borderColor)}
                </Group>
              );
            }
            
            return (
              <Group key={`connection-${index}`}>
                {basePath}
              </Group>
            );
          }

          // Legacy: Handle different arrow types with straight lines (deprecated)
          switch (arrowType) {
            case 'diamond':
              // Composition: filled diamond at source
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toPos.x, toPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={0.8}
                  />
                  {renderDiamond(fromPos.x, fromPos.y, angle, true, borderColor)}
                </Group>
              );

            case 'hollow-diamond':
              // Aggregation: hollow diamond at source
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toPos.x, toPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={0.8}
                  />
                  {renderDiamond(fromPos.x, fromPos.y, angle, false, borderColor)}
                </Group>
              );

            case 'hollow-triangle':
              // Generalization/Inheritance: hollow triangle at target
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toPos.x, toPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={0.8}
                  />
                  {renderHollowTriangle(toPos.x, toPos.y, angle, borderColor)}
                </Group>
              );

            case 'double':
              // Bidirectional: arrows at both ends
              return renderBidirectionalArrow(
                [fromPos.x, fromPos.y, toPos.x, toPos.y],
                borderColor,
                borderThickness,
                dashArray
              );

            case 'open':
              // Open arrow (not filled)
              return (
                <Arrow
                  key={`connection-${index}`}
                  points={[fromPos.x, fromPos.y, toPos.x, toPos.y]}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  fill="transparent"
                  dash={dashArray}
                  opacity={0.8}
                  pointerLength={10}
                  pointerWidth={10}
                />
              );

            case 'filled':
            default:
              // Standard filled arrow
              return (
                <Arrow
                  key={`connection-${index}`}
                  points={[fromPos.x, fromPos.y, toPos.x, toPos.y]}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  fill={borderColor}
                  dash={dashArray}
                  opacity={0.8}
                  pointerLength={10}
                  pointerWidth={10}
                />
              );
          }
        };

        const isActive = activeConnectionIndex === index;
        let isDimmed = false;

        // Dim connections only if they are siblings of the active connection
        if (activeConnectionIndex !== null && !isActive) {
          const activeConn = connections[activeConnectionIndex];
          if (activeConn) {
            const activeFromName = typeof activeConn.from === 'string' ? activeConn.from : activeConn.from.name;
            const activeToName = typeof activeConn.to === 'string' ? activeConn.to : activeConn.to.name;

            const isSiblingOfActive =
              (fromName === activeFromName && toName === activeToName) ||
              (fromName === activeToName && toName === activeFromName);

            if (isSiblingOfActive) isDimmed = true;
          }
        }

        return (
          <Group 
            key={`connection-wrapper-${index}`}
            onClick={() => onConnectionClick?.(index)}
            onTap={() => onConnectionClick?.(index)}
            opacity={isDimmed ? 0.3 : 1}
          >
            {/* Selection highlight - thicker path behind the connection following actual shape */}
            {isActive && (
              <Path
                data={pathData}
                stroke="#3B82F6"
                strokeWidth={(borderThickness || 2) + 6}
                opacity={0.4}
                lineCap="round"
                lineJoin="round"
              />
            )}
            {/* Invisible hit area for easier clicking - follows actual path shape */}
            <Path
              data={pathData}
              stroke="transparent"
              strokeWidth={20}
              hitStrokeWidth={20}
            />
            {renderConnection()}
            {renderFlowDot()}
            {/* Render connection label at midpoint with background */}
            {conn.name && (
              <Label
                x={midpoint.x + labelOffset.x}
                y={midpoint.y + labelOffset.y}
                offset={{
                  x: (conn.name.length * 5.5 + 8) / 2,
                  y: 12,
                }}
              >
                <Tag
                  fill={'rgba(255, 255, 255, 0.9)'}
                  stroke={'#e5e7eb'}
                  strokeWidth={1}
                  cornerRadius={3}
                />
                <Text
                  text={conn.name}
                  fontSize={10}
                  fontFamily="Inter, system-ui, sans-serif"
                  padding={4}
                  fill="#374151"
                />
              </Label>
            )}
          </Group>
        );
  };

  // Separate active connection to render it last (on top)
  const activeConnection = activeConnectionIndex !== null ? connections[activeConnectionIndex] : null;

  return (
    <>
      {/* Render all inactive connections first */}
      {connections.map((conn, index) => {
        if (index === activeConnectionIndex) return null;
        return renderConnectionComponent(conn, index);
      })}
      {/* Render the active connection last so it appears on top */}
      {activeConnection && activeConnectionIndex !== null &&
        renderConnectionComponent(activeConnection, activeConnectionIndex)
      }
    </>
  );
};

export default ConnectionRenderer;
