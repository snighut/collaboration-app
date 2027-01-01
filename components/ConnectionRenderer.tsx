import React, { useMemo } from 'react';
import { Line, Arrow, Circle, Group, Path, Text, Label, Tag } from 'react-konva';
import { Connection, CanvasObject } from '../types';
import { ConnectionType, getConnectionTypeDefinition, getDefaultStyleForType } from '../lib/connectionTypes';
import {
  computeConnectionLabelLayouts,
  computeConnectionSeparation,
  getCurvedControlGeometry,
  getOrthogonalPoints,
  LABEL_FONT_SIZE,
  polylineToSvgPath,
  type ConnectionLayoutInput,
  type ConnectionPairInput,
  type Point,
  type RectBox,
} from '../lib/connectionLabelLayout';

interface ConnectionRendererProps {
  connections: Connection[];
  objects: CanvasObject[];
  designGroups?: Array<{ x?: number; y?: number; width?: number; height?: number; uidata?: { x?: number; y?: number; width?: number; height?: number } }>;
  groupDragState?: {
    groupId: string;
    objectNames: string[];
    offsetX: number;
    offsetY: number;
  } | null;
  activeConnectionIndex?: number | null;
  hoveredConnectionIndex?: number | null;
  editingConnectionIndex?: number | null;
  onConnectionClick?: (index: number) => void;
  onConnectionDoubleClick?: (index: number, labelWorldPos: { x: number; y: number }) => void;
  onConnectionHover?: (index: number | null) => void;
  highlightedIndices?: Set<number> | null;
  stepMap?: Record<number, number> | null;
  brokenIndices?: Set<number> | null;
  mitigatedIndices?: Set<number> | null;
  forceLinePattern?: 'orthogonal' | 'curved' | null;
  labelMode?: 'all' | 'focus';
  isDarkMode?: boolean;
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
  fallbackToPoint: string,
  objects: CanvasObject[] = []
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

  // Same-column vertical edge: if another node sits vertically between fromObj and toObj,
  // bow cleanly around the right side instead of piercing straight through sibling nodes.
  if (Math.abs(dx) < 55 && Math.abs(dy) > Math.max(fromObj.height, toObj.height) + 60) {
    const minY = Math.min(fromCenter.y, toCenter.y);
    const maxY = Math.max(fromCenter.y, toCenter.y);
    const hasSiblingBetween = objects.some((other) => {
      if (
        other.name === fromObj.name ||
        other.name === toObj.name ||
        other.type === 'line' ||
        other.type === 'arrow'
      ) {
        return false;
      }
      const ocx = other.x + other.width / 2;
      const ocy = other.y + other.height / 2;
      return Math.abs(ocx - fromCenter.x) < 70 && ocy > minY + 30 && ocy < maxY - 30;
    });
    if (hasSiblingBetween) {
      return { fromPoint: 'right', toPoint: 'right' };
    }
  }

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

const getSmoothCurvedPathWithAnchors = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string,
  curveOffset?: Point
): string => {
  const { p0, lead1, c1, c2, lead2, p3 } = getCurvedControlGeometry(
    x1,
    y1,
    x2,
    y2,
    fromPoint,
    toPoint,
    curveOffset,
  );
  return `M ${p0.x} ${p0.y} L ${lead1.x} ${lead1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${lead2.x} ${lead2.y} L ${p3.x} ${p3.y}`;
};

/**
 * Generate stepped path points (for message queues)
 */
const getSteppedPath = (x1: number, y1: number, x2: number, y2: number, railOffset: number = 0): string => {
  const midX = (x1 + x2) / 2 + railOffset;
  return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
};

/**
 * Generate orthogonal (rectilinear) path with 90-degree corners like Eraser.io
 * Uses shared polyline geometry so edge paths and label positions match identically.
 */
const getOrthogonalPath = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fromPoint: string,
  toPoint: string,
  railOffset: number = 0,
  obstacles: RectBox[] = []
): string => {
  return polylineToSvgPath(getOrthogonalPoints(x1, y1, x2, y2, fromPoint, toPoint, railOffset, obstacles));
};

/**
 * Main ConnectionRenderer component - renders styled connections between canvas objects
 */
const ConnectionRenderer: React.FC<ConnectionRendererProps> = ({
  connections,
  objects,
  designGroups = [],
  groupDragState,
  activeConnectionIndex = null,
  hoveredConnectionIndex = null,
  editingConnectionIndex = null,
  onConnectionClick,
  onConnectionDoubleClick,
  onConnectionHover,
  highlightedIndices = null,
  stepMap = null,
  brokenIndices = null,
  mitigatedIndices = null,
  forceLinePattern = null,
  labelMode = 'all',
  isDarkMode = true,
}) => {
  // Precompute static geometry + collision-free label layouts WITHOUT depending on
  // hover/selection/editing state so hovering or clicking NEVER shifts or flickers labels.
  const baseConnections = useMemo(() => {
    const preResolved = connections.map((conn, index) => {
      const fromName = typeof conn.from === 'string' ? conn.from : conn.from.name;
      const toName = typeof conn.to === 'string' ? conn.to : conn.to.name;
      const fromObj = objects.find((o) => o.name === fromName);
      const toObj = objects.find((o) => o.name === toName);
      const resolvedAnchors = resolveRenderAnchors(fromObj, toObj, conn.fromPoint, conn.toPoint, objects);
      const fromDragX = groupDragState && groupDragState.objectNames.includes(fromName) ? groupDragState.offsetX : 0;
      const fromDragY = groupDragState && groupDragState.objectNames.includes(fromName) ? groupDragState.offsetY : 0;
      const toDragX = groupDragState && groupDragState.objectNames.includes(toName) ? groupDragState.offsetX : 0;
      const toDragY = groupDragState && groupDragState.objectNames.includes(toName) ? groupDragState.offsetY : 0;
      const fromCenter: Point = fromObj
        ? { x: fromObj.x + fromDragX + fromObj.width / 2, y: fromObj.y + fromDragY + fromObj.height / 2 }
        : { x: 0, y: 0 };
      const toCenter: Point = toObj
        ? { x: toObj.x + toDragX + toObj.width / 2, y: toObj.y + toDragY + toObj.height / 2 }
        : { x: 0, y: 0 };
      return {
        conn,
        index,
        fromName,
        toName,
        fromObj,
        toObj,
        resolvedAnchors,
        fromCenter,
        toCenter,
      };
    });

    const pairInputs: ConnectionPairInput[] = preResolved.map((r) => ({
      index: r.index,
      fromName: r.fromName,
      toName: r.toName,
      fromPoint: r.resolvedAnchors.fromPoint,
      toPoint: r.resolvedAnchors.toPoint,
      fromCenter: r.fromCenter,
      toCenter: r.toCenter,
      fromSize: { width: r.fromObj?.width || 100, height: r.fromObj?.height || 80 },
      toSize: { width: r.toObj?.width || 100, height: r.toObj?.height || 80 },
    }));
    const separationMap = computeConnectionSeparation(pairInputs);

    const allNodeObstacleBoxes = objects
      .filter((o) => o.type !== 'line' && o.type !== 'arrow')
      .map((o) => {
        const dx = groupDragState && groupDragState.objectNames.includes(o.name) ? groupDragState.offsetX : 0;
        const dy = groupDragState && groupDragState.objectNames.includes(o.name) ? groupDragState.offsetY : 0;
        const pad = 10;
        return {
          name: o.name,
          box: {
            x1: o.x + dx - pad,
            y1: o.y + dy - pad,
            x2: o.x + dx + o.width + pad,
            y2: o.y + dy + o.height + pad,
          } as RectBox,
        };
      });

    const geomList = preResolved.map(({ conn, index, fromName, toName, toObj, resolvedAnchors }) => {
      const separation = separationMap.get(index)!;
      const obstacles = allNodeObstacleBoxes
        .filter((entry) => entry.name !== fromName && entry.name !== toName)
        .map((entry) => entry.box);
      const connectionType = (conn.connectionType as ConnectionType) || ConnectionType.DEFAULT;
      const typeDefinition = getConnectionTypeDefinition(connectionType);
      const defaultStyle = typeDefinition?.defaultStyle || getDefaultStyleForType(ConnectionType.DEFAULT);

      const borderColor = conn.uidata?.borderColor || defaultStyle.borderColor;
      const borderThickness = conn.uidata?.borderThickness || defaultStyle.borderThickness;
      const borderStyle = conn.uidata?.borderStyle || defaultStyle.borderStyle;
      const arrowType = conn.uidata?.arrowType || defaultStyle.arrowType;
      const linePattern = conn.uidata?.linePattern || defaultStyle.linePattern;
      const effectiveLinePattern = (forceLinePattern || linePattern || 'orthogonal') as
        | 'orthogonal'
        | 'curved'
        | 'stepped'
        | 'straight';
      const dashArray = getBorderDashArray(borderStyle);

      const rawFromAnchorPos = getAnchorPosition(fromName, resolvedAnchors.fromPoint, objects, groupDragState);
      const rawToAnchorPos = getAnchorPosition(toName, resolvedAnchors.toPoint, objects, groupDragState);
      const fromAnchorPos = {
        x: rawFromAnchorPos.x + separation.fromPortOffset.x,
        y: rawFromAnchorPos.y + separation.fromPortOffset.y,
      };
      const toAnchorPos = {
        x: rawToAnchorPos.x + separation.toPortOffset.x,
        y: rawToAnchorPos.y + separation.toPortOffset.y,
      };
      const anchorDistance = Math.hypot(toAnchorPos.x - fromAnchorPos.x, toAnchorPos.y - fromAnchorPos.y);
      const toClearance = getAdaptiveExteriorClearance(toObj, anchorDistance, borderThickness);
      const fromPos = fromAnchorPos;
      const toPos = getExteriorAnchorPosition(toAnchorPos, resolvedAnchors.toPoint, toClearance);
      const angle = getAngle(fromPos.x, fromPos.y, toPos.x, toPos.y);
      const stepNum = stepMap ? stepMap[index] : undefined;

      return {
        conn,
        index,
        fromName,
        toName,
        resolvedAnchors,
        borderColor,
        borderThickness,
        arrowType,
        effectiveLinePattern,
        dashArray,
        fromAnchorPos,
        toAnchorPos,
        fromPos,
        toPos,
        angle,
        stepNum,
        separation,
        obstacles,
      };
    });

    const layoutInputs: ConnectionLayoutInput[] = geomList.map((g) => ({
      index: g.index,
      fromName: g.fromName,
      toName: g.toName,
      fromPos: g.fromPos,
      toPos: g.toPos,
      fromPoint: g.resolvedAnchors.fromPoint,
      toPoint: g.resolvedAnchors.toPoint,
      linePattern: g.effectiveLinePattern,
      label: g.conn.name || '',
      stepNum: g.stepNum,
      // Always keep consistent 2-line wrapping geometry so hover/click never causes jitter or reflow
      isExpanded: false,
      isHidden: false,
      curveOffset: g.separation.curveOffset,
      railOffset: g.separation.railOffset,
      preferredT: g.separation.preferredT,
      obstacles: g.obstacles,
    }));

    const labelLayouts = computeConnectionLabelLayouts(layoutInputs, objects, designGroups);
    return geomList.map((g) => ({
      ...g,
      labelLayout: labelLayouts.get(g.index)!,
    }));
  }, [
    connections,
    objects,
    designGroups,
    groupDragState,
    stepMap,
    forceLinePattern,
  ]);

  const preparedConnections = useMemo(() => {
    return baseConnections.map((g) => {
      const isActive = activeConnectionIndex === g.index;
      const isHovered = hoveredConnectionIndex === g.index;
      const isFlowHighlighted = highlightedIndices ? highlightedIndices.has(g.index) : false;
      const isBroken = brokenIndices ? brokenIndices.has(g.index) : false;
      const isMitigated = mitigatedIndices ? mitigatedIndices.has(g.index) : false;

      const showLabel =
        labelMode === 'all' ||
        isActive ||
        isHovered ||
        isFlowHighlighted ||
        isBroken ||
        isMitigated ||
        Boolean(g.stepNum);

      return {
        ...g,
        isActive,
        isHovered,
        isFlowHighlighted,
        isBroken,
        isMitigated,
        showLabel,
      };
    });
  }, [
    baseConnections,
    activeConnectionIndex,
    hoveredConnectionIndex,
    highlightedIndices,
    brokenIndices,
    mitigatedIndices,
    labelMode,
  ]);

  const renderConnectionComponent = (prepared: (typeof preparedConnections)[number]) => {
    const {
      conn,
      index,
      fromName,
      toName,
      resolvedAnchors,
      borderColor,
      borderThickness,
      arrowType,
      effectiveLinePattern,
      dashArray,
      fromAnchorPos,
      toAnchorPos,
      fromPos,
      toPos,
      angle,
      isActive,
      isHovered,
      isFlowHighlighted,
      isBroken,
      isMitigated,
      stepNum,
      showLabel,
      labelLayout,
      separation,
      obstacles,
    } = prepared;

        // Calculate path data based on line pattern (used for highlight and hit area)
        const getPathData = (): string => {
          if (effectiveLinePattern === 'curved') {
            return getSmoothCurvedPathWithAnchors(
              fromPos.x,
              fromPos.y,
              toPos.x,
              toPos.y,
              resolvedAnchors.fromPoint,
              resolvedAnchors.toPoint,
              separation.curveOffset
            );
          }
          if (effectiveLinePattern === 'stepped') {
            return getSteppedPath(fromPos.x, fromPos.y, toPos.x, toPos.y, separation.railOffset);
          }
          if (effectiveLinePattern === 'straight') {
            return `M ${fromPos.x} ${fromPos.y} L ${toPos.x} ${toPos.y}`;
          }
          return getOrthogonalPath(
            fromPos.x,
            fromPos.y,
            toPos.x,
            toPos.y,
            resolvedAnchors.fromPoint,
            resolvedAnchors.toPoint,
            separation.railOffset,
            obstacles
          );
        };

        const pathData = getPathData();

        // Render based on arrow type and line pattern (uses outer effectiveLinePattern so forceLinePattern applies)
        const renderConnection = () => {
          // Handle different line patterns
          if (effectiveLinePattern === 'curved') {
            const targetArrowPoints = [toPos.x, toPos.y, toAnchorPos.x, toAnchorPos.y];
            const sourceArrowPoints = getDirectionalArrowPoints(fromAnchorPos, resolvedAnchors.fromPoint, 'out-of-source', 18, 0);
            
            // Render the curved path
            const baseCurve = (
              <Path
                data={pathData}
                stroke={borderColor}
                strokeWidth={borderThickness}
                dash={dashArray}
                opacity={isHovered || isActive ? 1 : 0.85}
                listening={false}
                perfectDrawEnabled={false}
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
            const targetArrowPoints = [toPos.x, toPos.y, toAnchorPos.x, toAnchorPos.y];
            return (
              <Group key={`connection-${index}`}>
                <Path
                  data={pathData}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  dash={dashArray}
                  opacity={isHovered || isActive ? 1 : 0.85}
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

          // Orthogonal routing (90-degree corners)
          if (effectiveLinePattern === 'orthogonal') {
            const basePath = (
              <Path
                data={pathData}
                stroke={borderColor}
                strokeWidth={borderThickness}
                dash={dashArray}
                opacity={isHovered || isActive ? 1 : 0.85}
                lineCap="round"
                lineJoin="round"
                listening={false}
                perfectDrawEnabled={false}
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
              let diamondAngle = 0;
              let diamondX = fromPos.x;
              let diamondY = fromPos.y;
              const diamondOffset = 10;
              
              switch (resolvedAnchors.fromPoint) {
                case 'right':
                  diamondAngle = Math.PI / 2;
                  diamondX += diamondOffset;
                  break;
                case 'left':
                  diamondAngle = -Math.PI / 2;
                  diamondX -= diamondOffset;
                  break;
                case 'bottom':
                  diamondAngle = Math.PI;
                  diamondY += diamondOffset;
                  break;
                case 'top':
                  diamondAngle = 0;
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
              let triangleAngle = 0;
              let triangleX = toPos.x;
              let triangleY = toPos.y;
              const triangleOffset = 2;
              
              switch (resolvedAnchors.toPoint) {
                case 'right':
                  triangleAngle = -Math.PI / 2;
                  triangleX += triangleOffset;
                  break;
                case 'left':
                  triangleAngle = Math.PI / 2;
                  triangleX -= triangleOffset;
                  break;
                case 'bottom':
                  triangleAngle = Math.PI;
                  triangleY += triangleOffset;
                  break;
                case 'top':
                  triangleAngle = Math.PI;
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

          // Straight line routing
          switch (arrowType) {
            case 'diamond':
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={isHovered || isActive ? 1 : 0.85}
                  />
                  {renderDiamond(fromPos.x, fromPos.y, angle, true, borderColor)}
                </Group>
              );

            case 'hollow-diamond':
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={isHovered || isActive ? 1 : 0.85}
                  />
                  {renderDiamond(fromPos.x, fromPos.y, angle, false, borderColor)}
                </Group>
              );

            case 'hollow-triangle':
              return (
                <Group key={`connection-${index}`}>
                  <Line
                    points={[fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y]}
                    stroke={borderColor}
                    strokeWidth={borderThickness}
                    dash={dashArray}
                    opacity={isHovered || isActive ? 1 : 0.85}
                  />
                  {renderHollowTriangle(toAnchorPos.x, toAnchorPos.y, angle, borderColor)}
                </Group>
              );

            case 'double':
              return renderBidirectionalArrow(
                [fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y],
                borderColor,
                borderThickness,
                dashArray
              );

            case 'open':
              return (
                <Arrow
                  key={`connection-${index}`}
                  points={[fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y]}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  fill="transparent"
                  dash={dashArray}
                  opacity={isHovered || isActive ? 1 : 0.85}
                  pointerLength={10}
                  pointerWidth={10}
                />
              );

            case 'filled':
            default:
              return (
                <Arrow
                  key={`connection-${index}`}
                  points={[fromPos.x, fromPos.y, toAnchorPos.x, toAnchorPos.y]}
                  stroke={borderColor}
                  strokeWidth={borderThickness}
                  fill={borderColor}
                  dash={dashArray}
                  opacity={isHovered || isActive ? 1 : 0.85}
                  pointerLength={10}
                  pointerWidth={10}
                />
              );
          }
        };

        const isFlowFiltered = highlightedIndices !== null;
        let isDimmed = false;

        if (isFlowFiltered && !isFlowHighlighted && !isActive && !isHovered) {
          isDimmed = true;
        } else if ((brokenIndices || mitigatedIndices) && !isBroken && !isMitigated && !isActive && !isHovered) {
          isDimmed = true;
        } else if (activeConnectionIndex !== null && !isActive) {
          const activeConn = connections[activeConnectionIndex];
          if (activeConn) {
            const activeFromName = typeof activeConn.from === 'string' ? activeConn.from : activeConn.from.name;
            const activeToName = typeof activeConn.to === 'string' ? activeConn.to : activeConn.to.name;
            const isSiblingOfActive =
              (fromName === activeFromName && toName === activeToName) ||
              (fromName === activeToName && toName === activeFromName);
            if (isSiblingOfActive) isDimmed = true;
          }
        } else if (hoveredConnectionIndex !== null && !isHovered && !isActive) {
          const hoveredConn = connections[hoveredConnectionIndex];
          if (hoveredConn) {
            const hoveredFromName = typeof hoveredConn.from === 'string' ? hoveredConn.from : hoveredConn.from.name;
            const hoveredToName = typeof hoveredConn.to === 'string' ? hoveredConn.to : hoveredConn.to.name;
            const isSiblingOfHovered =
              (fromName === hoveredFromName && toName === hoveredToName) ||
              (fromName === hoveredToName && toName === hoveredFromName);
            if (isSiblingOfHovered) isDimmed = true;
          }
        }

        const pillFill = isActive
          ? 'rgba(13, 148, 136, 0.96)'
          : isHovered
            ? isDarkMode
              ? 'rgba(15, 23, 42, 0.98)'
              : 'rgba(255, 255, 255, 0.98)'
            : isDarkMode
              ? 'rgba(15, 23, 42, 0.9)'
              : 'rgba(255, 255, 255, 0.94)';

        const pillStroke = isActive
          ? '#2dd4bf'
          : isHovered
            ? borderColor || '#2dd4bf'
            : isDarkMode
              ? 'rgba(148, 163, 184, 0.42)'
              : 'rgba(148, 163, 184, 0.6)';

        const textFill =
          isActive || isFlowHighlighted
            ? '#ffffff'
            : isDarkMode
              ? '#f1f5f9'
              : '#0f172a';

        return (
          <Group
            key={`connection-wrapper-${index}`}
            onClick={(e) => {
              e.cancelBubble = true;
              onConnectionClick?.(index);
            }}
            onTap={(e) => {
              e.cancelBubble = true;
              onConnectionClick?.(index);
            }}
            onDblClick={(e) => {
              e.cancelBubble = true;
              onConnectionDoubleClick?.(index, { x: labelLayout.x, y: labelLayout.y });
            }}
            onDblTap={(e) => {
              e.cancelBubble = true;
              onConnectionDoubleClick?.(index, { x: labelLayout.x, y: labelLayout.y });
            }}
            onMouseEnter={(e) => {
              const container = e.target.getStage()?.container();
              if (container) container.style.cursor = 'pointer';
              onConnectionHover?.(index);
            }}
            onMouseLeave={(e) => {
              const container = e.target.getStage()?.container();
              if (container) container.style.cursor = '';
              onConnectionHover?.(null);
            }}
            opacity={isDimmed ? (isFlowFiltered ? 0.12 : 0.25) : 1}
          >
            {/* Active / hover / flow walkthrough / outage highlight halo (always mounted with listening=false to avoid Konva child-index churn on hover) */}
            <Path
              visible={isActive || isHovered || isFlowHighlighted || isBroken || isMitigated}
              listening={false}
              perfectDrawEnabled={false}
              data={pathData}
              stroke={
                isBroken
                  ? '#EF4444'
                  : isMitigated
                    ? '#F59E0B'
                    : isFlowHighlighted
                      ? '#14B8A6'
                      : isActive
                        ? '#14B8A6'
                        : borderColor || '#38BDF8'
              }
              strokeWidth={(borderThickness || 2) + (isBroken || isFlowHighlighted ? 5 : isActive ? 5 : 4)}
              dash={isBroken || isMitigated ? [8, 5] : undefined}
              opacity={isBroken ? 0.85 : isFlowHighlighted ? 0.55 : isActive ? 0.42 : 0.25}
              lineCap="round"
              lineJoin="round"
            />
            {/* Invisible hit area for easier clicking & double-clicking along the path */}
            <Path
              data={pathData}
              stroke="transparent"
              strokeWidth={20}
              hitStrokeWidth={20}
              perfectDrawEnabled={false}
            />
            {renderConnection()}
            {/* Path-accurate, collision-free wrapped label */}
            {showLabel && conn.name?.trim() && editingConnectionIndex !== index && labelLayout.text && (
              <Label
                x={labelLayout.x}
                y={labelLayout.y}
                offset={{
                  x: labelLayout.width / 2,
                  y: labelLayout.height / 2,
                }}
              >
                <Tag
                  fill={pillFill}
                  stroke={pillStroke}
                  strokeWidth={1.25}
                  cornerRadius={6}
                  shadowEnabled={false}
                  perfectDrawEnabled={false}
                />
                <Text
                  text={labelLayout.text}
                  fontSize={LABEL_FONT_SIZE}
                  fontStyle="500"
                  fontFamily="Inter, system-ui, sans-serif"
                  lineHeight={1.25}
                  align="center"
                  padding={5}
                  fill={textFill}
                  perfectDrawEnabled={false}
                />
              </Label>
            )}
            {/* Numbered step circle when edge has no label during flow walkthrough */}
            {!conn.name?.trim() && stepNum && (
              <Group x={labelLayout.x} y={labelLayout.y} listening={false}>
                <Circle x={0} y={0} radius={11} fill="#0D9488" stroke="#FFFFFF" strokeWidth={1.5} />
                <Text
                  x={-11}
                  y={-5}
                  width={22}
                  text={String(stepNum)}
                  fontSize={10}
                  fontStyle="bold"
                  fill="#FFFFFF"
                  align="center"
                />
              </Group>
            )}
          </Group>
        );
  };

  // Keep stable React tree order on hover so Konva never unmounts/remounts <Group>
  // (which previously caused mouseenter/mouseleave flicker loops).
  return (
    <>
      {preparedConnections.map((prepared) => renderConnectionComponent(prepared))}
    </>
  );
};

export default ConnectionRenderer;
