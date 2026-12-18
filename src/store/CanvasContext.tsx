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
  calibrateDrawingByLine,
  findLockedScaleImage,
  hasLockedCalibration,
  markScaleRef,
  prepareObjectForCalibratedCanvas,
  resizeLineWithUnderlayImages,
  resizeObjectKeepingCalibration,
  scaleContentToFixedCanvas,
} from '../utils/layout';
import {
  canFillWithSections,
  fillShapeWithSections,
  findActiveSectionPreset,
  isSectionOfParent,
  parseSectionPreset,
  polygonFromClosedLines,
  sectionPresetKey,
  shapeHasSectionPreset,
  type CircleLayoutPrefer,
  type SectionShape,
} from '../utils/shapes';
import { getStoredTheme, remapThemeInkOnLayers, THEME_CANVAS } from '../utils/theme';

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
  const themeCanvas = THEME_CANVAS[getStoredTheme()];
  return {
    layers: [layer],
    activeLayerId: layer.id,
    selectedIds: [],
    tool: 'select',
    stroke: { ...defaultStroke, color: themeCanvas.ink },
    fill: defaultFill,
    fontSize: 24,
    fontFamily: 'DM Sans, sans-serif',
    polygonSides: 6,
    sectionInsetXMm: 0,
    sectionInsetYMm: 0,
    sectionInsetFloorXMm: 0,
    sectionInsetFloorYMm: 0,
    sectionCenterInset: false,
    sectionCenterSize: false,
    sectionSizeFloorXMm: 0,
    sectionSizeFloorYMm: 0,
    sectionGapXMm: 0,
    sectionGapYMm: 0,
    settings: {
      width: 1280,
      height: 720,
      background: themeCanvas.background,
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
  | {
      type: 'SET_SECTION_LAYOUT';
      insetXMm?: number;
      insetYMm?: number;
      gapXMm?: number;
      gapYMm?: number;
      /** Center sections by gaps and insets. */
      centerInset?: boolean;
      /** Rectangle-only size centering. */
      centerSize?: boolean;
      /** Rebuild sections for this parent after layout change. */
      rebuildParentId?: string;
      /** For circles: which field the user edited (even re-pack). */
      circlePrefer?: CircleLayoutPrefer;
    }
  | { type: 'SET_STROKE'; patch: Partial<StrokeStyle> }
  | { type: 'SET_FILL'; patch: Partial<FillStyle> }
  | { type: 'SET_FONT'; fontSize?: number; fontFamily?: string }
  | { type: 'SET_SETTINGS'; patch: Partial<CanvasSettings> }
  | { type: 'SET_VIEW'; patch: Partial<ViewState> }
  | { type: 'SET_ACTIVE_LAYER'; id: string }
  | { type: 'SET_SELECTED'; ids: string[] }
  | { type: 'ADD_OBJECT'; object: CanvasObject; pushHistory?: boolean }
  | { type: 'ADD_OBJECTS'; objects: CanvasObject[] }
  | {
      type: 'TOGGLE_SHAPE_SECTIONS';
      parentId?: string;
      /** Promote a closed line loop into a polygon, then fill. */
      seedLineId?: string;
      sectionMm: { w: number; h: number };
      sectionShape?: SectionShape;
    }
  | { type: 'ADD_OBJECT_AND_FIT'; object: CanvasObject }
  | { type: 'UPDATE_OBJECT'; id: string; object: CanvasObject; pushHistory?: boolean }
  | { type: 'UPDATE_OBJECT_AND_FIT'; id: string; object: CanvasObject }
  | { type: 'RESIZE_LINE_WITH_IMAGES'; lineId: string; lengthMm: number }
  | { type: 'CALIBRATE_DRAWING_BY_LINE'; lineId: string; lengthMm: number }
  | { type: 'APPLY_SCALE_CALIBRATION'; lineId: string; lengthMm: number }
  | { type: 'SET_IMAGES_VISIBLE'; visible: boolean }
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
  | { type: 'REMAP_THEME_COLORS'; fromInk: string; toInk: string }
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

/** After parent resize/fit, rebuild its sections so editing stays consistent. */
function rebuildSectionsForParent(
  layers: Layer[],
  parentId: string,
  insetXMm: number,
  insetYMm: number,
  gapXMm: number,
  gapYMm: number,
  centerInset: boolean,
  centerSize: boolean,
): { layers: Layer[]; insetXMm: number; insetYMm: number } {
  const layer = layers.find((l) => l.objects.some((o) => o.id === parentId));
  if (!layer) return { layers, insetXMm, insetYMm };
  const parent = layer.objects.find((o) => o.id === parentId);
  const preset = findActiveSectionPreset(layer.objects, parentId);
  const sectionMm = preset ? parseSectionPreset(preset) : null;
  if (!parent || !canFillWithSections(parent) || !preset || !sectionMm) {
    return { layers, insetXMm, insetYMm };
  }
  const withoutOld = layer.objects.filter((o) => !isSectionOfParent(o, parentId));
  const layersForFill = layers.map((l) =>
    l.id === layer.id ? { ...l, objects: withoutOld } : l,
  );
  const filled = fillShapeWithSections(
    parent,
    sectionMm,
    layersForFill,
    preset,
    { insetXMm, insetYMm, gapXMm, gapYMm, centerInset, centerSize },
    sectionMm.shape,
    false,
    'gap',
  );
  if (!filled.objects.length) return { layers, insetXMm, insetYMm };
  return {
    layers: layers.map((l) =>
      l.id === layer.id
        ? { ...l, objects: [...withoutOld, ...filled.objects] }
        : l,
    ),
    insetXMm: centerInset ? filled.insetXMm : insetXMm,
    insetYMm: centerInset ? filled.insetYMm : insetYMm,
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
    case 'SET_SECTION_LAYOUT': {
      const insetXMm =
        action.insetXMm !== undefined
          ? Math.max(0, action.insetXMm)
          : present.sectionInsetXMm;
      const insetYMm =
        action.insetYMm !== undefined
          ? Math.max(0, action.insetYMm)
          : present.sectionInsetYMm;
      const gapXMm =
        action.gapXMm !== undefined
          ? Math.max(0, action.gapXMm)
          : present.sectionGapXMm;
      const gapYMm =
        action.gapYMm !== undefined
          ? Math.max(0, action.gapYMm)
          : present.sectionGapYMm;
      const centerInset =
        action.centerInset !== undefined
          ? action.centerInset
          : present.sectionCenterInset;
      const centerSize =
        action.centerSize !== undefined
          ? action.centerSize
          : present.sectionCenterSize;
      const turningCenterOn = centerInset && !present.sectionCenterInset;
      const insetFloorXMm = centerInset
        ? turningCenterOn
          ? present.sectionCenterSize
            ? present.sectionSizeFloorXMm
            : insetXMm
          : present.sectionInsetFloorXMm
        : insetXMm;
      const insetFloorYMm = centerInset
        ? turningCenterOn
          ? present.sectionCenterSize
            ? present.sectionSizeFloorYMm
            : insetYMm
          : present.sectionInsetFloorYMm
        : insetYMm;
      const turningSizeOn = centerSize && !present.sectionCenterSize;
      const sizeFloorXMm = centerSize
        ? turningSizeOn
          ? present.sectionCenterInset
            ? present.sectionInsetFloorXMm
            : insetXMm
          : present.sectionSizeFloorXMm
        : insetXMm;
      const sizeFloorYMm = centerSize
        ? turningSizeOn
          ? present.sectionCenterInset
            ? present.sectionInsetFloorYMm
            : insetYMm
          : present.sectionSizeFloorYMm
        : insetYMm;
      const fillInsetXMm = centerSize
        ? sizeFloorXMm
        : centerInset
          ? insetFloorXMm
          : insetXMm;
      const fillInsetYMm = centerSize
        ? sizeFloorYMm
        : centerInset
          ? insetFloorYMm
          : insetYMm;
      let nextPresent: AppState = {
        ...present,
        sectionInsetXMm: insetXMm,
        sectionInsetYMm: insetYMm,
        sectionInsetFloorXMm: insetFloorXMm,
        sectionInsetFloorYMm: insetFloorYMm,
        sectionSizeFloorXMm: sizeFloorXMm,
        sectionSizeFloorYMm: sizeFloorYMm,
        sectionCenterInset: centerInset,
        sectionCenterSize: centerSize,
        sectionGapXMm: gapXMm,
        sectionGapYMm: gapYMm,
      };

      if (action.rebuildParentId) {
        const active = nextPresent.layers.find(
          (l) => l.id === nextPresent.activeLayerId,
        );
        const parent = active?.objects.find((o) => o.id === action.rebuildParentId);
        const preset = active
          ? findActiveSectionPreset(active.objects, action.rebuildParentId)
          : null;
        const sectionMm = preset ? parseSectionPreset(preset) : null;

        if (active && parent && canFillWithSections(parent) && preset && sectionMm) {
          const withoutOld = active.objects.filter(
            (o) => !isSectionOfParent(o, action.rebuildParentId!),
          );
          const layersForFill = nextPresent.layers.map((l) =>
            l.id === active.id ? { ...l, objects: withoutOld } : l,
          );
          const circlePrefer = action.circlePrefer ?? 'gap';
          // Circles: keep diameter, redistribute evenly; update fields from result.
          const filled = fillShapeWithSections(
            parent,
            sectionMm,
            layersForFill,
            preset,
            {
              insetXMm: fillInsetXMm,
              insetYMm: fillInsetYMm,
              gapXMm,
              gapYMm,
              centerInset,
              centerSize,
            },
            sectionMm.shape,
            false,
            circlePrefer,
          );
          if (!filled.objects.length) return state;
          nextPresent = {
            ...nextPresent,
            sectionInsetXMm:
              centerInset || sectionMm.shape === 'circle'
                ? filled.insetXMm
                : insetXMm,
            sectionInsetYMm:
              centerInset || sectionMm.shape === 'circle'
                ? filled.insetYMm
                : insetYMm,
            sectionInsetFloorXMm: insetFloorXMm,
            sectionInsetFloorYMm: insetFloorYMm,
            sectionSizeFloorXMm: sizeFloorXMm,
            sectionSizeFloorYMm: sizeFloorYMm,
            sectionCenterInset: centerInset,
            sectionCenterSize: centerSize,
            sectionGapXMm:
              centerSize && sectionMm.shape !== 'circle' ? gapXMm : filled.gapXMm,
            sectionGapYMm:
              centerSize && sectionMm.shape !== 'circle' ? gapYMm : filled.gapYMm,
            layers: nextPresent.layers.map((l) =>
              l.id === active.id
                ? { ...l, objects: [...withoutOld, ...filled.objects] }
                : l,
            ),
            selectedIds: [action.rebuildParentId],
            tool: 'select',
          };
          return withHistory(state, nextPresent, true);
        }
      }

      return { ...state, present: nextPresent };
    }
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
    case 'ADD_OBJECTS': {
      if (!action.objects.length) return state;
      const next = updateActiveLayer(present, (layer) => ({
        ...layer,
        objects: [...layer.objects, ...action.objects],
      }));
      return withHistory(
        state,
        {
          ...next,
          selectedIds: action.objects.map((o) => o.id),
          tool: 'select',
        },
        true,
      );
    }
    case 'TOGGLE_SHAPE_SECTIONS': {
      const active = present.layers.find((l) => l.id === present.activeLayerId);
      if (!active) return state;

      let workingObjects = active.objects;
      let parentId = action.parentId ?? '';

      // Closed figure from snapped lines → replace lines with a fillable polygon.
      if (action.seedLineId) {
        const promoted = polygonFromClosedLines(
          workingObjects,
          action.seedLineId,
          present.layers,
        );
        if (!promoted) return state;
        const lineIdSet = new Set(promoted.lineIds);
        workingObjects = [
          ...workingObjects.filter((o) => !lineIdSet.has(o.id)),
          promoted.polygon,
        ];
        parentId = promoted.polygon.id;
      }

      const parent = workingObjects.find((o) => o.id === parentId);
      if (!parent || !canFillWithSections(parent)) return state;

      const sectionShape = action.sectionShape ?? 'rect';
      const preset = sectionPresetKey(
        action.sectionMm.w,
        action.sectionMm.h,
        sectionShape,
      );
      const isOn = shapeHasSectionPreset(workingObjects, parentId, preset);

      if (isOn) {
        const nextObjects = workingObjects.filter(
          (o) =>
            !(
              isSectionOfParent(o, parentId) &&
              'sectionPreset' in o &&
              o.sectionPreset === preset
            ),
        );
        const next = updateActiveLayer(present, (layer) => ({
          ...layer,
          objects: nextObjects,
        }));
        return withHistory(
          state,
          { ...next, selectedIds: [parentId], tool: 'select' },
          true,
        );
      }

      const withoutOld = workingObjects.filter(
        (o) => !isSectionOfParent(o, parentId),
      );
      const layersForFill = present.layers.map((l) =>
        l.id === active.id ? { ...l, objects: withoutOld } : l,
      );
      const filled = fillShapeWithSections(
        parent,
        action.sectionMm,
        layersForFill,
        preset,
        {
          insetXMm: present.sectionCenterSize
            ? present.sectionSizeFloorXMm
            : present.sectionCenterInset
              ? present.sectionInsetFloorXMm
              : present.sectionInsetXMm,
          insetYMm: present.sectionCenterSize
            ? present.sectionSizeFloorYMm
            : present.sectionCenterInset
              ? present.sectionInsetFloorYMm
              : present.sectionInsetYMm,
          gapXMm: present.sectionGapXMm,
          gapYMm: present.sectionGapYMm,
          centerInset: present.sectionCenterInset,
          centerSize: present.sectionCenterSize,
        },
        sectionShape,
      );
      if (!filled.objects.length) return state;

      const next = updateActiveLayer(present, (layer) => ({
        ...layer,
        objects: [...withoutOld, ...filled.objects],
      }));
      return withHistory(
        state,
        {
          ...next,
          sectionInsetXMm:
            sectionShape === 'circle' || present.sectionCenterInset
              ? filled.insetXMm
              : present.sectionInsetXMm,
          sectionInsetYMm:
            sectionShape === 'circle' || present.sectionCenterInset
              ? filled.insetYMm
              : present.sectionInsetYMm,
          sectionGapXMm:
            sectionShape === 'circle' ? filled.gapXMm : present.sectionGapXMm,
          sectionGapYMm:
            sectionShape === 'circle' ? filled.gapYMm : present.sectionGapYMm,
          selectedIds: [parentId],
          tool: 'select',
        },
        true,
      );
    }
    case 'ADD_OBJECT_AND_FIT': {
      // Scale already locked — size in that scale; refit to canvas unless a plan image is locked.
      if (hasLockedCalibration(present.layers)) {
        const object = prepareObjectForCalibratedCanvas(
          action.object,
          present.layers,
        );
        const withObject = updateActiveLayer(present, (layer) => ({
          ...layer,
          objects: [...layer.objects, object],
        }));
        const layers = findLockedScaleImage(present.layers)
          ? withObject.layers
          : scaleContentToFixedCanvas(
              withObject.layers,
              present.settings.width,
              present.settings.height,
            );
        return withHistory(
          state,
          { ...withObject, layers, selectedIds: [], tool: 'select' },
          true,
        );
      }

      const withObject = updateActiveLayer(present, (layer) => ({
        ...layer,
        objects: [...layer.objects, action.object],
      }));
      let layers = scaleContentToFixedCanvas(
        withObject.layers,
        present.settings.width,
        present.settings.height,
      );
      // First sized shape locks the drawing scale for later additions.
      if (
        'sizeMm' in action.object &&
        action.object.sizeMm &&
        action.object.sizeMm.w > 0
      ) {
        layers = markScaleRef(layers, action.object.id);
      }
      return withHistory(
        state,
        {
          ...withObject,
          layers,
          selectedIds: [],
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
      // Locked plan image: keep drawing pixels fixed, only resize the viewport box.
      if (findLockedScaleImage(present.layers)) {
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
    case 'SET_IMAGES_VISIBLE': {
      let changed = false;
      const layers = present.layers.map((layer) => ({
        ...layer,
        objects: layer.objects.map((o) => {
          if (o.type !== 'image') return o;
          const nextVisible = action.visible;
          if ((o.visible !== false) === nextVisible) return o;
          changed = true;
          return { ...o, visible: nextVisible };
        }),
      }));
      if (!changed) return state;
      const hiddenIds = new Set(
        layers.flatMap((l) =>
          l.objects
            .filter((o) => o.type === 'image' && o.visible === false)
            .map((o) => o.id),
        ),
      );
      const next = {
        ...present,
        layers,
        selectedIds: present.selectedIds.filter((id) => !hiddenIds.has(id)),
      };
      return withHistory(state, next, true);
    }
    case 'UPDATE_OBJECT_AND_FIT': {
      if (hasLockedCalibration(present.layers)) {
        const object = resizeObjectKeepingCalibration(
          action.object,
          present.layers,
        );
        const withUpdate = {
          ...present,
          layers: present.layers.map((layer) => ({
            ...layer,
            objects: layer.objects.map((o) =>
              o.id === action.id ? object : o,
            ),
          })),
        };
        const fitted = findLockedScaleImage(present.layers)
          ? withUpdate.layers
          : scaleContentToFixedCanvas(
              withUpdate.layers,
              present.settings.width,
              present.settings.height,
            );
        const rebuilt = rebuildSectionsForParent(
          fitted,
          action.id,
          present.sectionCenterSize
            ? present.sectionSizeFloorXMm
            : present.sectionCenterInset
              ? present.sectionInsetFloorXMm
              : present.sectionInsetXMm,
          present.sectionCenterSize
            ? present.sectionSizeFloorYMm
            : present.sectionCenterInset
              ? present.sectionInsetFloorYMm
              : present.sectionInsetYMm,
          present.sectionGapXMm,
          present.sectionGapYMm,
          present.sectionCenterInset,
          present.sectionCenterSize,
        );
        return withHistory(
          state,
          {
            ...withUpdate,
            layers: rebuilt.layers,
            sectionInsetXMm: rebuilt.insetXMm,
            sectionInsetYMm: rebuilt.insetYMm,
          },
          true,
        );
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
      let layers = scaleContentToFixedCanvas(
        withUpdate.layers,
        present.settings.width,
        present.settings.height,
      );
      if (
        'sizeMm' in action.object &&
        action.object.sizeMm &&
        action.object.sizeMm.w > 0
      ) {
        layers = markScaleRef(layers, action.id);
      }
      const rebuilt = rebuildSectionsForParent(
        layers,
        action.id,
        present.sectionCenterSize
          ? present.sectionSizeFloorXMm
          : present.sectionCenterInset
            ? present.sectionInsetFloorXMm
            : present.sectionInsetXMm,
        present.sectionCenterSize
          ? present.sectionSizeFloorYMm
          : present.sectionCenterInset
            ? present.sectionInsetFloorYMm
            : present.sectionInsetYMm,
        present.sectionGapXMm,
        present.sectionGapYMm,
        present.sectionCenterInset,
        present.sectionCenterSize,
      );
      return withHistory(
        state,
        {
          ...withUpdate,
          layers: rebuilt.layers,
          sectionInsetXMm: rebuilt.insetXMm,
          sectionInsetYMm: rebuilt.insetYMm,
        },
        true,
      );
    }
    case 'RESIZE_LINE_WITH_IMAGES': {
      const lengthMm = Math.max(0.1, action.lengthMm);
      const layers = resizeLineWithUnderlayImages(
        present.layers,
        action.lineId,
        lengthMm,
      );
      if (!layers) return state;
      return withHistory(state, { ...present, layers }, true);
    }
    case 'CALIBRATE_DRAWING_BY_LINE': {
      const lengthMm = Math.max(0.1, action.lengthMm);
      const layers = calibrateDrawingByLine(
        present.layers,
        action.lineId,
        lengthMm,
      );
      if (!layers) return state;
      return withHistory(
        state,
        {
          ...present,
          layers,
          selectedIds: [action.lineId],
        },
        true,
      );
    }
    case 'APPLY_SCALE_CALIBRATION': {
      const lengthMm = Math.max(0.1, action.lengthMm);
      const scaled = resizeLineWithUnderlayImages(
        present.layers,
        action.lineId,
        lengthMm,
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
    case 'REMAP_THEME_COLORS': {
      const layers = remapThemeInkOnLayers(
        present.layers,
        action.fromInk,
        action.toInk,
      );
      return {
        ...state,
        present: {
          ...present,
          layers,
          stroke: { ...present.stroke, color: action.toInk },
        },
      };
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
