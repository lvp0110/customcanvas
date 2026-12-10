import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from 'react';
import type {
  AppState,
  CanvasObject,
  CanvasSettings,
  FillStyle,
  Layer,
  StrokeStyle,
  Tool,
  ViewState,
} from '../types';
import { uid } from '../utils/id';
import { moveObject } from '../utils/draw';
import {
  applyScaleCalibration,
  hasLockedCalibration,
  prepareObjectForCalibratedCanvas,
  resizeLineWithUnderlayImages,
  resizeObjectKeepingCalibration,
  scaleContentToFixedCanvas,
} from '../utils/layout';
import { mmToPx } from '../utils/units';

const MAX_HISTORY = 50;

const defaultStroke: StrokeStyle = {
  color: '#000000',
  width: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  dash: [],
};

const defaultFill: FillStyle = {
  color: '#000000',
  opacity: 1,
  enabled: false,
};

function createLayer(name: string, objects: CanvasObject[] = []): Layer {
  return {
    id: uid('layer'),
    name,
    visible: true,
    locked: false,
    opacity: 1,
    objects,
  };
}

function createInitialState(): AppState {
  const layer = createLayer('Слой 1');
  return {
    layers: [layer],
    activeLayerId: layer.id,
    selectedIds: [],
    tool: 'select',
    stroke: defaultStroke,
    fill: defaultFill,
    fontSize: 24,
    fontFamily: 'DM Sans, sans-serif',
    polygonSides: 6,
    settings: {
      width: 1280,
      height: 720,
      background: '#ffffff',
      showGrid: true,
      gridSize: 20,
      snapToGrid: false,
    },
    view: { zoom: 1, offsetX: 0, offsetY: 0 },
    recentColors: ['#1a1a1a', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ffffff'],
  };
}

type HistorySnapshot = {
  layers: Layer[];
  activeLayerId: string;
  selectedIds: string[];
};

type StoreState = {
  present: AppState;
  past: HistorySnapshot[];
  future: HistorySnapshot[];
};

type Action =
  | { type: 'SET_TOOL'; tool: Tool }
  | { type: 'SET_POLYGON_SIDES'; sides: number }
  | { type: 'SET_STROKE'; patch: Partial<StrokeStyle> }
  | { type: 'SET_FILL'; patch: Partial<FillStyle> }
  | { type: 'SET_FONT'; fontSize?: number; fontFamily?: string }
  | { type: 'SET_SETTINGS'; patch: Partial<CanvasSettings> }
  | { type: 'SET_VIEW'; patch: Partial<ViewState> }
  | { type: 'SET_ACTIVE_LAYER'; id: string }
  | { type: 'SET_SELECTED'; ids: string[] }
  | { type: 'ADD_OBJECT'; object: CanvasObject; pushHistory?: boolean }
  | { type: 'ADD_OBJECT_AND_FIT'; object: CanvasObject }
  | { type: 'UPDATE_OBJECT'; id: string; object: CanvasObject; pushHistory?: boolean }
  | { type: 'UPDATE_OBJECT_AND_FIT'; id: string; object: CanvasObject }
  | { type: 'RESIZE_LINE_WITH_IMAGES'; lineId: string; lengthMm: number }
  | { type: 'APPLY_SCALE_CALIBRATION'; lineId: string; lengthMm: number }
  | { type: 'SET_CANVAS_VIEWPORT'; width: number; height: number }
  | { type: 'DELETE_SELECTED' }
  | { type: 'MOVE_SELECTED'; dx: number; dy: number; pushHistory?: boolean }
  | { type: 'CLEAR_ACTIVE_LAYER' }
  | { type: 'ADD_LAYER' }
  | { type: 'DELETE_LAYER'; id: string }
  | { type: 'DUPLICATE_LAYER'; id: string }
  | { type: 'RENAME_LAYER'; id: string; name: string }
  | { type: 'UPDATE_LAYER'; id: string; patch: Partial<Layer>; pushHistory?: boolean }
  | { type: 'REORDER_LAYER'; id: string; direction: 'up' | 'down' }
  | { type: 'PUSH_COLOR'; color: string }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'REPLACE_LAYERS'; layers: Layer[]; pushHistory?: boolean };

function snapshot(state: AppState): HistorySnapshot {
  return {
    layers: structuredClone(state.layers),
    activeLayerId: state.activeLayerId,
    selectedIds: [...state.selectedIds],
  };
}

function withHistory(state: StoreState, nextPresent: AppState, push: boolean): StoreState {
  if (!push) return { ...state, present: nextPresent };
  return {
    present: nextPresent,
    past: [...state.past, snapshot(state.present)].slice(-MAX_HISTORY),
    future: [],
  };
}

function updateActiveLayer(
  present: AppState,
  updater: (layer: Layer) => Layer,
): AppState {
  return {
    ...present,
    layers: present.layers.map((l) =>
      l.id === present.activeLayerId ? updater(l) : l,
    ),
  };
}

function reducer(state: StoreState, action: Action): StoreState {
  const { present } = state;

  switch (action.type) {
    case 'SET_TOOL':
      return { ...state, present: { ...present, tool: action.tool } };
    case 'SET_POLYGON_SIDES':
      return {
        ...state,
        present: {
          ...present,
          polygonSides: Math.max(3, Math.min(12, Math.round(action.sides))),
        },
      };
    case 'SET_STROKE':
      return {
        ...state,
        present: { ...present, stroke: { ...present.stroke, ...action.patch } },
      };
    case 'SET_FILL':
      return {
        ...state,
        present: { ...present, fill: { ...present.fill, ...action.patch } },
      };
    case 'SET_FONT':
      return {
        ...state,
        present: {
          ...present,
          fontSize: action.fontSize ?? present.fontSize,
          fontFamily: action.fontFamily ?? present.fontFamily,
        },
      };
    case 'SET_SETTINGS':
      return {
        ...state,
        present: { ...present, settings: { ...present.settings, ...action.patch } },
      };
    case 'SET_VIEW':
      return {
        ...state,
        present: { ...present, view: { ...present.view, ...action.patch } },
      };
    case 'SET_ACTIVE_LAYER':
      return {
        ...state,
        present: { ...present, activeLayerId: action.id, selectedIds: [] },
      };
    case 'SET_SELECTED':
      return { ...state, present: { ...present, selectedIds: action.ids } };
    case 'ADD_OBJECT': {
      const next = updateActiveLayer(present, (layer) => ({
        ...layer,
        objects: [...layer.objects, action.object],
      }));
      return withHistory(state, next, action.pushHistory !== false);
    }
    case 'ADD_OBJECT_AND_FIT': {
      // After line calibration the drawing scale is fixed — place the shape
      // in that scale and do not refit/rescale the locked underlay image.
      if (hasLockedCalibration(present.layers)) {
        const object = prepareObjectForCalibratedCanvas(
          action.object,
          present.layers,
        );
        const next = updateActiveLayer(present, (layer) => ({
          ...layer,
          objects: [...layer.objects, object],
        }));
        return withHistory(
          state,
          { ...next, selectedIds: [], tool: 'select' },
          true,
        );
      }

      const withObject = updateActiveLayer(present, (layer) => ({
        ...layer,
        objects: [...layer.objects, action.object],
      }));
      const layers = scaleContentToFixedCanvas(
        withObject.layers,
        present.settings.width,
        present.settings.height,
      );
      return withHistory(
        state,
        {
          ...withObject,
          layers,
          selectedIds: [],
          view: { zoom: 1, offsetX: 0, offsetY: 0 },
        },
        true,
      );
    }
    case 'SET_CANVAS_VIEWPORT': {
      if (
        action.width === present.settings.width &&
        action.height === present.settings.height
      ) {
        return state;
      }
      // Keep calibrated drawing size fixed — only update the viewport box.
      if (hasLockedCalibration(present.layers)) {
        return {
          ...state,
          present: {
            ...present,
            settings: {
              ...present.settings,
              width: action.width,
              height: action.height,
            },
          },
        };
      }
      const layers = scaleContentToFixedCanvas(
        present.layers,
        action.width,
        action.height,
      );
      return {
        ...state,
        present: {
          ...present,
          layers,
          settings: {
            ...present.settings,
            width: action.width,
            height: action.height,
          },
          view: { zoom: 1, offsetX: 0, offsetY: 0 },
        },
      };
    }
    case 'UPDATE_OBJECT': {
      const next = {
        ...present,
        layers: present.layers.map((layer) => ({
          ...layer,
          objects: layer.objects.map((o) =>
            o.id === action.id ? action.object : o,
          ),
        })),
      };
      return withHistory(state, next, action.pushHistory === true);
    }
    case 'UPDATE_OBJECT_AND_FIT': {
      if (hasLockedCalibration(present.layers)) {
        const object = resizeObjectKeepingCalibration(
          action.object,
          present.layers,
        );
        const next = {
          ...present,
          layers: present.layers.map((layer) => ({
            ...layer,
            objects: layer.objects.map((o) =>
              o.id === action.id ? object : o,
            ),
          })),
        };
        return withHistory(state, next, true);
      }

      const withUpdate = {
        ...present,
        layers: present.layers.map((layer) => ({
          ...layer,
          objects: layer.objects.map((o) =>
            o.id === action.id ? action.object : o,
          ),
        })),
      };
      const layers = scaleContentToFixedCanvas(
        withUpdate.layers,
        present.settings.width,
        present.settings.height,
      );
      return withHistory(state, { ...withUpdate, layers }, true);
    }
    case 'RESIZE_LINE_WITH_IMAGES': {
      const lengthMm = Math.max(0.1, action.lengthMm);
      const layers = resizeLineWithUnderlayImages(
        present.layers,
        action.lineId,
        mmToPx(lengthMm),
        lengthMm,
        present.settings.width,
        present.settings.height,
      );
      if (!layers) return state;
      return withHistory(state, { ...present, layers }, true);
    }
    case 'APPLY_SCALE_CALIBRATION': {
      const lengthMm = Math.max(0.1, action.lengthMm);
      const scaled = resizeLineWithUnderlayImages(
        present.layers,
        action.lineId,
        mmToPx(lengthMm),
        lengthMm,
        present.settings.width,
        present.settings.height,
      );
      if (!scaled) return state;
      const layers = applyScaleCalibration(scaled, action.lineId);
      if (!layers) return state;
      return withHistory(
        state,
        {
          ...present,
          layers,
          selectedIds: [],
          tool: 'select',
        },
        true,
      );
    }
    case 'DELETE_SELECTED': {
      if (!present.selectedIds.length) return state;
      const ids = new Set(present.selectedIds);
      const next = {
        ...present,
        selectedIds: [],
        layers: present.layers.map((layer) =>
          layer.id === present.activeLayerId
            ? { ...layer, objects: layer.objects.filter((o) => !ids.has(o.id)) }
            : layer,
        ),
      };
      return withHistory(state, next, true);
    }
    case 'MOVE_SELECTED': {
      const ids = new Set(present.selectedIds);
      const next = {
        ...present,
        layers: present.layers.map((layer) =>
          layer.id === present.activeLayerId
            ? {
                ...layer,
                objects: layer.objects.map((o) =>
                  ids.has(o.id) ? moveObject(o, action.dx, action.dy) : o,
                ),
              }
            : layer,
        ),
      };
      return withHistory(state, next, action.pushHistory === true);
    }
    case 'CLEAR_ACTIVE_LAYER': {
      const next = updateActiveLayer(present, (layer) => ({ ...layer, objects: [] }));
      return withHistory(state, { ...next, selectedIds: [] }, true);
    }
    case 'ADD_LAYER': {
      const layer = createLayer(`Слой ${present.layers.length + 1}`);
      return withHistory(
        state,
        {
          ...present,
          layers: [...present.layers, layer],
          activeLayerId: layer.id,
          selectedIds: [],
        },
        true,
      );
    }
    case 'DELETE_LAYER': {
      if (present.layers.length <= 1) return state;
      const layers = present.layers.filter((l) => l.id !== action.id);
      const activeLayerId =
        present.activeLayerId === action.id ? layers[layers.length - 1].id : present.activeLayerId;
      return withHistory(state, { ...present, layers, activeLayerId, selectedIds: [] }, true);
    }
    case 'DUPLICATE_LAYER': {
      const source = present.layers.find((l) => l.id === action.id);
      if (!source) return state;
      const copy: Layer = {
        ...structuredClone(source),
        id: uid('layer'),
        name: `${source.name} копия`,
      };
      const idx = present.layers.findIndex((l) => l.id === action.id);
      const layers = [...present.layers];
      layers.splice(idx + 1, 0, copy);
      return withHistory(
        state,
        { ...present, layers, activeLayerId: copy.id, selectedIds: [] },
        true,
      );
    }
    case 'RENAME_LAYER': {
      return {
        ...state,
        present: {
          ...present,
          layers: present.layers.map((l) =>
            l.id === action.id ? { ...l, name: action.name } : l,
          ),
        },
      };
    }
    case 'UPDATE_LAYER': {
      const next = {
        ...present,
        layers: present.layers.map((l) =>
          l.id === action.id ? { ...l, ...action.patch, id: l.id } : l,
        ),
      };
      return withHistory(state, next, action.pushHistory !== false);
    }
    case 'REORDER_LAYER': {
      const idx = present.layers.findIndex((l) => l.id === action.id);
      if (idx < 0) return state;
      const target = action.direction === 'up' ? idx + 1 : idx - 1;
      if (target < 0 || target >= present.layers.length) return state;
      const layers = [...present.layers];
      const [item] = layers.splice(idx, 1);
      layers.splice(target, 0, item);
      return withHistory(state, { ...present, layers }, true);
    }
    case 'PUSH_COLOR': {
      const recentColors = [
        action.color,
        ...present.recentColors.filter((c) => c !== action.color),
      ].slice(0, 12);
      return { ...state, present: { ...present, recentColors } };
    }
    case 'REPLACE_LAYERS': {
      return withHistory(
        state,
        { ...present, layers: action.layers, selectedIds: [] },
        action.pushHistory !== false,
      );
    }
    case 'UNDO': {
      if (!state.past.length) return state;
      const previous = state.past[state.past.length - 1];
      return {
        present: {
          ...present,
          layers: previous.layers,
          activeLayerId: previous.activeLayerId,
          selectedIds: previous.selectedIds,
        },
        past: state.past.slice(0, -1),
        future: [snapshot(present), ...state.future],
      };
    }
    case 'REDO': {
      if (!state.future.length) return state;
      const next = state.future[0];
      return {
        present: {
          ...present,
          layers: next.layers,
          activeLayerId: next.activeLayerId,
          selectedIds: next.selectedIds,
        },
        past: [...state.past, snapshot(present)],
        future: state.future.slice(1),
      };
    }
    default:
      return state;
  }
}

type CanvasContextValue = {
  state: AppState;
  canUndo: boolean;
  canRedo: boolean;
  activeLayer: Layer;
  dispatch: React.Dispatch<Action>;
  undo: () => void;
  redo: () => void;
};

const CanvasContext = createContext<CanvasContextValue | null>(null);

export function CanvasProvider({ children }: { children: ReactNode }) {
  const [store, dispatch] = useReducer(reducer, undefined, () => ({
    present: createInitialState(),
    past: [] as HistorySnapshot[],
    future: [] as HistorySnapshot[],
  }));

  const undo = useCallback(() => dispatch({ type: 'UNDO' }), []);
  const redo = useCallback(() => dispatch({ type: 'REDO' }), []);

  const activeLayer = useMemo(
    () =>
      store.present.layers.find((l) => l.id === store.present.activeLayerId) ??
      store.present.layers[0],
    [store.present.layers, store.present.activeLayerId],
  );

  const value = useMemo(
    () => ({
      state: store.present,
      canUndo: store.past.length > 0,
      canRedo: store.future.length > 0,
      activeLayer,
      dispatch,
      undo,
      redo,
    }),
    [store, activeLayer, undo, redo],
  );

  return <CanvasContext.Provider value={value}>{children}</CanvasContext.Provider>;
}

export function useCanvas() {
  const ctx = useContext(CanvasContext);
  if (!ctx) throw new Error('useCanvas must be used within CanvasProvider');
  return ctx;
}
