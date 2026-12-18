export type Tool =
  | 'select'
  | 'line'
  | 'arrow'
  | 'scale'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'polygon';

export interface Point {
  x: number;
  y: number;
}

export interface StrokeStyle {
  color: string;
  width: number;
  opacity: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  dash: number[];
}

export interface FillStyle {
  color: string;
  opacity: number;
  enabled: boolean;
}

export interface SizeMm {
  w: number;
  h: number;
}

export type CanvasObject =
  | {
      id: string;
      type: 'path';
      points: Point[];
      style: StrokeStyle;
      soft: boolean;
      erase?: boolean;
    }
  | {
      id: string;
      type: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      style: StrokeStyle;
      sizeMm?: SizeMm;
      /** Scale/calibration tool line — changes size with underlay images. */
      calibrate?: boolean;
      /** Reference edge for drawing scale (mm per px). */
      scaleRef?: boolean;
    }
  | {
      id: string;
      type: 'rect';
      x: number;
      y: number;
      w: number;
      h: number;
      style: StrokeStyle;
      fill: FillStyle;
      sizeMm?: SizeMm;
      /** Reference object for drawing scale (mm per px). */
      scaleRef?: boolean;
      /** Inner fill section. */
      section?: boolean;
      parentId?: string;
      /** Preset key that created this section, e.g. "1200x600". */
      sectionPreset?: string;
    }
  | {
      id: string;
      type: 'ellipse';
      x: number;
      y: number;
      w: number;
      h: number;
      style: StrokeStyle;
      fill: FillStyle;
      sizeMm?: SizeMm;
      /** Reference object for drawing scale (mm per px). */
      scaleRef?: boolean;
      /** Inner circular/elliptical section. */
      section?: boolean;
      parentId?: string;
      sectionPreset?: string;
    }
  | {
      id: string;
      type: 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      style: StrokeStyle;
      sizeMm?: SizeMm;
      calibrate?: boolean;
      /** Reference edge for drawing scale (mm per px). */
      scaleRef?: boolean;
    }
  | {
      id: string;
      type: 'polygon';
      points: Point[];
      style: StrokeStyle;
      fill: FillStyle;
      closed: boolean;
      sizeMm?: SizeMm;
      /** Reference object for drawing scale (mm per px). */
      scaleRef?: boolean;
    }
  | {
      id: string;
      type: 'text';
      x: number;
      y: number;
      text: string;
      fontSize: number;
      fontFamily: string;
      style: StrokeStyle;
      fill: FillStyle;
    }
  | {
      id: string;
      type: 'image';
      x: number;
      y: number;
      w: number;
      h: number;
      src: string;
      /** Saved physical size after calibration / fit. */
      sizeMm?: SizeMm;
      /** After «Применить»: size fixed, no resize handles. */
      locked?: boolean;
      /** Hide underlay without deleting (default true). */
      visible?: boolean;
    };

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  objects: CanvasObject[];
}

export interface CanvasSettings {
  width: number;
  height: number;
  background: string;
  showGrid: boolean;
  gridSize: number;
  snapToGrid: boolean;
}

export interface ViewState {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export interface AppState {
  layers: Layer[];
  activeLayerId: string;
  selectedIds: string[];
  tool: Tool;
  stroke: StrokeStyle;
  /** Sides for polygon draw tool. */
  polygonSides: number;
  /** Left and right inset when placing sections, mm. */
  sectionInsetXMm: number;
  /** Top and bottom inset when placing sections, mm. */
  sectionInsetYMm: number;
  /** Minimum left/right inset captured when centering, mm. */
  sectionInsetFloorXMm: number;
  /** Minimum top/bottom inset captured when centering, mm. */
  sectionInsetFloorYMm: number;
  /** Center sections by gaps and insets. Works for every section type. */
  sectionCenterInset: boolean;
  /** Rectangle-only: recalculate right/bottom remainder and spread it evenly. */
  sectionCenterSize: boolean;
  /** Left/right inset captured when rectangle size centering was turned on. */
  sectionSizeFloorXMm: number;
  /** Top/bottom inset captured when rectangle size centering was turned on. */
  sectionSizeFloorYMm: number;
  /** Horizontal gap between neighboring sections, mm. */
  sectionGapXMm: number;
  /** Vertical gap between neighboring sections, mm. */
  sectionGapYMm: number;
  /** T-24 calculation and runner drawing start only after the subtitle click. */
  suspensionCalcActive: boolean;
  /** SOLO calculation starts only after the subtitle click. */
  soloCalcActive: boolean;
  settings: CanvasSettings;
  view: ViewState;
}
