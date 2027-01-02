// lib/canvasReducer.ts

import type { CanvasObject, Connection, DesignGroup } from '../types';

export interface CanvasState {
  id?: string;
  name: string;
  description: string;
  thumbnail: string | null;
  context?: Record<string, unknown>;
  objects: CanvasObject[];
  connections: Connection[];
  designGroups: DesignGroup[];
  isPublic?: boolean;
  isOwner?: boolean;
  x: number;
  y: number;
}

/**
 * Helper to determine which objects are within a design group's bounds
 * An object is considered "in" a group if its center point falls within the group's boundaries
 */
export function getObjectsInGroup(
  group: DesignGroup,
  objects: CanvasObject[],
  groupWidth: number = 200,
  groupHeight: number = 150
): CanvasObject[] {
  const groupX = group.uidata?.x || 0;
  const groupY = group.uidata?.y || 0;
  
  return objects.filter(obj => {
    // Calculate object center
    const objCenterX = obj.x + obj.width / 2;
    const objCenterY = obj.y + obj.height / 2;
    
    // Check if center is within group bounds
    return (
      objCenterX >= groupX &&
      objCenterX <= groupX + groupWidth &&
      objCenterY >= groupY &&
      objCenterY <= groupY + groupHeight
    );
  });
}

export type CanvasAction =
  | { type: 'SET_STATE'; payload: Partial<CanvasState>; recordHistory?: boolean; clearHistory?: boolean; coalesceKey?: string }
  | { type: 'UPDATE_STAGE'; payload: { x: number; y: number } }
  | { type: 'ADD_OBJECT'; payload: CanvasObject; recordHistory?: boolean; coalesceKey?: string }
  | { type: 'UPDATE_OBJECT'; name: string; updates: Partial<CanvasObject>; recordHistory?: boolean; coalesceKey?: string }
  | { type: 'REMOVE_OBJECT'; name: string; recordHistory?: boolean }
  | { type: 'ADD_CONNECTION'; payload: Connection; recordHistory?: boolean }
  | { type: 'UPDATE_CONNECTION'; index?: number; name?: string; updates: Partial<Connection>; recordHistory?: boolean; coalesceKey?: string }
  | { type: 'REMOVE_CONNECTION'; id: string; recordHistory?: boolean }
  | { type: 'ADD_DESIGN_GROUP'; payload: DesignGroup; recordHistory?: boolean }
  | { type: 'UPDATE_DESIGN_GROUP'; id: string; updates: Partial<DesignGroup>; recordHistory?: boolean; coalesceKey?: string }
  | { type: 'REMOVE_DESIGN_GROUP'; id: string; recordHistory?: boolean }
  | { type: 'DRAG_DESIGN_GROUP'; id: string; deltaX: number; deltaY: number; objectNames: string[]; recordHistory?: boolean }
  | { type: 'RESET' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'CLEAR_HISTORY' };

export interface CanvasSnapshot {
  objects: CanvasObject[];
  connections: Connection[];
  designGroups: DesignGroup[];
  context?: Record<string, unknown>;
}

export interface CanvasHistoryState {
  present: CanvasState;
  past: CanvasSnapshot[];
  future: CanvasSnapshot[];
  lastCoalesceKey?: string | null;
  lastCoalesceAt?: number;
}

export const MAX_CANVAS_HISTORY = 50;
const COALESCE_WINDOW_MS = 1500;

function deepClone<T>(value: T): T {
  if (value === undefined || value === null) return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fallback below
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function extractCanvasSnapshot(state: CanvasState): CanvasSnapshot {
  return {
    objects: deepClone(state.objects || []),
    connections: deepClone(state.connections || []),
    designGroups: deepClone(state.designGroups || []),
    context: state.context ? deepClone(state.context) : undefined,
  };
}

export function createInitialCanvasHistoryState(present: CanvasState): CanvasHistoryState {
  return {
    present,
    past: [],
    future: [],
    lastCoalesceKey: null,
    lastCoalesceAt: 0,
  };
}

const STRUCTURAL_MUTATION_TYPES = new Set<CanvasAction['type']>([
  'ADD_OBJECT',
  'UPDATE_OBJECT',
  'REMOVE_OBJECT',
  'ADD_CONNECTION',
  'UPDATE_CONNECTION',
  'REMOVE_CONNECTION',
  'ADD_DESIGN_GROUP',
  'UPDATE_DESIGN_GROUP',
  'REMOVE_DESIGN_GROUP',
  'DRAG_DESIGN_GROUP',
]);

export function canvasHistoryReducer(
  history: CanvasHistoryState,
  action: CanvasAction,
): CanvasHistoryState {
  return canvasHistoryReducerAt(history, action, Date.now());
}

export function canvasHistoryReducerAt(
  history: CanvasHistoryState,
  action: CanvasAction,
  now: number,
): CanvasHistoryState {
  if (action.type === 'CLEAR_HISTORY') {
    return {
      ...history,
      past: [],
      future: [],
      lastCoalesceKey: null,
      lastCoalesceAt: 0,
    };
  }

  if (action.type === 'UNDO') {
    if (history.past.length === 0) return history;
    const previous = history.past[history.past.length - 1];
    const nextPast = history.past.slice(0, -1);
    const currentSnapshot = extractCanvasSnapshot(history.present);
    const nextFuture = [currentSnapshot, ...history.future].slice(0, MAX_CANVAS_HISTORY);
    return {
      present: {
        ...history.present,
        objects: deepClone(previous.objects),
        connections: deepClone(previous.connections),
        designGroups: deepClone(previous.designGroups),
        context: previous.context ? deepClone(previous.context) : undefined,
      },
      past: nextPast,
      future: nextFuture,
      lastCoalesceKey: null,
      lastCoalesceAt: 0,
    };
  }

  if (action.type === 'REDO') {
    if (history.future.length === 0) return history;
    const [nextSnapshot, ...restFuture] = history.future;
    const currentSnapshot = extractCanvasSnapshot(history.present);
    const nextPast = [...history.past, currentSnapshot].slice(-MAX_CANVAS_HISTORY);
    return {
      present: {
        ...history.present,
        objects: deepClone(nextSnapshot.objects),
        connections: deepClone(nextSnapshot.connections),
        designGroups: deepClone(nextSnapshot.designGroups),
        context: nextSnapshot.context ? deepClone(nextSnapshot.context) : undefined,
      },
      past: nextPast,
      future: restFuture,
      lastCoalesceKey: null,
      lastCoalesceAt: 0,
    };
  }

  const nextPresent = canvasReducer(history.present, action);

  if (action.type === 'RESET') {
    return {
      present: nextPresent,
      past: [],
      future: [],
      lastCoalesceKey: null,
      lastCoalesceAt: 0,
    };
  }

  if (action.type === 'UPDATE_STAGE') {
    return {
      ...history,
      present: nextPresent,
    };
  }

  if (action.type === 'SET_STATE') {
    if (action.clearHistory) {
      return {
        present: nextPresent,
        past: [],
        future: [],
        lastCoalesceKey: null,
        lastCoalesceAt: 0,
      };
    }
    if (action.recordHistory !== true) {
      return {
        ...history,
        present: nextPresent,
      };
    }
  } else if (!STRUCTURAL_MUTATION_TYPES.has(action.type) || action.recordHistory === false) {
    return {
      ...history,
      present: nextPresent,
    };
  }

  const coalesceKey = 'coalesceKey' in action ? action.coalesceKey ?? null : null;
  const shouldCoalesce =
    Boolean(coalesceKey) &&
    coalesceKey === history.lastCoalesceKey &&
    typeof history.lastCoalesceAt === 'number' &&
    now - history.lastCoalesceAt <= COALESCE_WINDOW_MS &&
    history.past.length > 0;

  if (shouldCoalesce) {
    return {
      ...history,
      present: nextPresent,
      future: [],
      lastCoalesceAt: now,
    };
  }

  const prevSnapshot = extractCanvasSnapshot(history.present);
  const nextPast = [...history.past, prevSnapshot].slice(-MAX_CANVAS_HISTORY);

  return {
    present: nextPresent,
    past: nextPast,
    future: [],
    lastCoalesceKey: coalesceKey,
    lastCoalesceAt: coalesceKey ? now : 0,
  };
}

export function canvasReducer(state: CanvasState, action: CanvasAction): CanvasState {
  switch (action.type) {
    case 'SET_STATE':
      return { ...state, ...action.payload };
    case 'UPDATE_STAGE':
      return { ...state, x: action.payload.x, y: action.payload.y };
    case 'ADD_OBJECT':
      return { ...state, objects: [...state.objects, action.payload] };
    case 'UPDATE_OBJECT':
      return {
        ...state,
        objects: state.objects.map(obj => obj.name === action.name ? { ...obj, ...action.updates } : obj)
      };
    case 'REMOVE_OBJECT':
      return {
        ...state,
        objects: state.objects.filter(obj => obj.name !== action.name),
        connections: state.connections.filter(conn => {
          const fromName = typeof conn.from === 'string' ? conn.from : conn.from.name;
          const toName = typeof conn.to === 'string' ? conn.to : conn.to.name;
          return fromName !== action.name && toName !== action.name;
        })
      };
    case 'ADD_CONNECTION':
      return { ...state, connections: [...state.connections, action.payload] };
    case 'UPDATE_CONNECTION':
      return {
        ...state,
        connections: state.connections.map((conn, idx) => {
          const matches =
            typeof action.index === 'number'
              ? idx === action.index
              : action.name !== undefined && conn.name === action.name;
          return matches ? { ...conn, ...action.updates } : conn;
        })
      };
    case 'REMOVE_CONNECTION':
      return { ...state, connections: state.connections.filter((_, idx) => idx !== Number(action.id)) };
    case 'ADD_DESIGN_GROUP':
      return { ...state, designGroups: [...state.designGroups, action.payload] };
    case 'UPDATE_DESIGN_GROUP':
      return {
        ...state,
        designGroups: state.designGroups.map(group => 
          group.id === action.id ? { ...group, ...action.updates } : group
        )
      };
    case 'REMOVE_DESIGN_GROUP':
      return {
        ...state,
        designGroups: state.designGroups.filter(group => group.id !== action.id)
      };
    case 'DRAG_DESIGN_GROUP': {
      // Move the design group and all objects within it by the delta amount
      const { id, deltaX, deltaY, objectNames } = action;
      
      return {
        ...state,
        // Update design group position
        designGroups: state.designGroups.map(group => {
          if (group.id !== id) return group;
          return {
            ...group,
            uidata: {
              ...group.uidata,
              x: (group.uidata?.x || 0) + deltaX,
              y: (group.uidata?.y || 0) + deltaY,
            }
          };
        }),
        // Update positions of all objects that belong to this group
        objects: state.objects.map(obj => {
          if (!objectNames.includes(obj.name)) return obj;
          return {
            ...obj,
            x: obj.x + deltaX,
            y: obj.y + deltaY,
          };
        }),
      };
    }
    case 'RESET':
      return {
        name: '',
        description: '',
        thumbnail: null,
        context: undefined,
        objects: [],
        connections: [],
        designGroups: [],
        x: 0,
        y: 0,
      };
    default:
      return state;
  }
}
