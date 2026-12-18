import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlignHorizontalSpaceAround,
  Circle,
  Hexagon,
  Minus,
  Square,
  Triangle,
  ArrowUpRight,
} from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject, Tool } from '../types';
import { getObjectBounds } from '../utils/draw';
import {
  lengthPxToMmScaled,
  pxSizeToMmCalibrated,
  sizeMmToPxCalibrated,
} from '../utils/layout';
import {
  buildShapeFromBounds,
  canFillWithSections,
  findActiveSectionPreset,
  hasClosedLineFigure,
  parseSectionPreset,
  regularPolygon,
  sectionPresetKey,
  shapeHasSectionPreset,
  trianglePoints,
  type CircleLayoutPrefer,
  type DrawShapeKind,
  type SectionPresetDef,
} from '../utils/shapes';
import { roundMm } from '../utils/units';

type SectionTarget =
  | { kind: 'shape'; id: string }
  | { kind: 'line-loop'; seedId: string };

const SECTION_PRESETS: SectionPresetDef[] = [
  { w: 1200, h: 600, label: '1200×600', shape: 'rect' },
  { w: 600, h: 600, label: '600×600', shape: 'rect' },
  { w: 800, h: 800, label: 'Ø800', shape: 'circle' },
  { w: 1180, h: 1180, label: 'Ø1180', shape: 'circle' },
];

const TYPICAL_SECTION_KEYS = new Set(
  SECTION_PRESETS.map((preset) =>
    sectionPresetKey(preset.w, preset.h, preset.shape),
  ),
);

type ShapeKind = DrawShapeKind | 'line' | 'arrow';

const SHAPES: { id: ShapeKind; label: string; icon: ReactNode }[] = [
  { id: 'rect', label: 'Прямоугольник', icon: <Square size={16} /> },
  { id: 'ellipse', label: 'Эллипс', icon: <Circle size={16} /> },
  { id: 'triangle', label: 'Треугольник', icon: <Triangle size={16} /> },
  { id: 'polygon', label: 'Многоугольник', icon: <Hexagon size={16} /> },
  { id: 'line', label: 'Линия', icon: <Minus size={16} /> },
  { id: 'arrow', label: 'Стрелка', icon: <ArrowUpRight size={16} /> },
];

function lineLengthPx(obj: Extract<CanvasObject, { type: 'line' | 'arrow' }>) {
  return Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
}

function isShapeKind(tool: Tool): tool is DrawShapeKind {
  return tool === 'rect' || tool === 'ellipse' || tool === 'triangle' || tool === 'polygon';
}

export function AddShapePanel() {
  const { state, activeLayer, dispatch } = useCanvas();
  const {
    settings,
    selectedIds,
    tool,
    polygonSides,
    layers,
    sectionInsetXMm,
    sectionInsetYMm,
    sectionCenterInset,
    sectionCenterSize,
    sectionSizeFloorXMm,
    sectionSizeFloorYMm,
    sectionGapXMm,
    sectionGapYMm,
  } = state;

  const [widthMm, setWidthMm] = useState<number | ''>('');
  const [heightMm, setHeightMm] = useState<number | ''>('');
  const [lineLengthMm, setLineLengthMm] = useState<number | ''>('');
  const [sectionWMm, setSectionWMm] = useState<number | ''>('');
  const [sectionHMm, setSectionHMm] = useState<number | ''>('');
  const [customSectionKind, setCustomSectionKind] = useState<
    'rect' | 'circle' | null
  >(null);

  const kind: ShapeKind = (() => {
    if (
      tool === 'line' ||
      tool === 'arrow' ||
      tool === 'rect' ||
      tool === 'ellipse' ||
      tool === 'triangle' ||
      tool === 'polygon'
    ) {
      return tool;
    }
    return 'rect';
  })();

  const isLineTool = kind === 'line' || kind === 'arrow';

  const selected = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return activeLayer.objects.find((o) => o.id === selectedIds[0]) ?? null;
  }, [activeLayer.objects, selectedIds]);

  const selectedBounds = selected ? getObjectBounds(selected) : null;
  const selectedIsLine = selected?.type === 'line' || selected?.type === 'arrow';
  const selectedIsCalibrate =
    selectedIsLine && selected && 'calibrate' in selected && !!selected.calibrate;
  const selectedIsSection =
    (selected?.type === 'rect' || selected?.type === 'ellipse') &&
    !!selected.section;
  const selectedIsEditableShape =
    !!selected &&
    !!selectedBounds &&
    selected.type !== 'image' &&
    selected.type !== 'path' &&
    selected.type !== 'text' &&
    !selectedIsCalibrate &&
    !selectedIsSection;

  // Sync size fields from selection
  useEffect(() => {
    if (
      selectedIsLine &&
      selected &&
      (selected.type === 'line' || selected.type === 'arrow') &&
      !selected.calibrate
    ) {
      const len =
        selected.sizeMm?.w && selected.sizeMm.w > 0
          ? selected.sizeMm.w
          : lengthPxToMmScaled(lineLengthPx(selected), layers, selected);
      setLineLengthMm(roundMm(len));
      setWidthMm('');
      setHeightMm('');
      return;
    }

    if (
      selected &&
      selectedBounds &&
      !selectedIsLine &&
      !selectedIsSection &&
      selected.type !== 'image' &&
      selected.type !== 'path' &&
      selected.type !== 'text'
    ) {
      const fromDeclared =
        'sizeMm' in selected && selected.sizeMm && selected.sizeMm.w > 0 && selected.sizeMm.h > 0
          ? { w: selected.sizeMm.w, h: selected.sizeMm.h }
          : pxSizeToMmCalibrated(selectedBounds.w, selectedBounds.h, layers);
      setWidthMm(roundMm(fromDeclared.w));
      setHeightMm(roundMm(fromDeclared.h));
      setLineLengthMm('');
      return;
    }

    // Selecting a section: show parent figure size in the fields.
    if (
      selectedIsSection &&
      (selected?.type === 'rect' || selected?.type === 'ellipse') &&
      selected.parentId
    ) {
      const parent = activeLayer.objects.find((o) => o.id === selected.parentId);
      if (parent) {
        const pb = getObjectBounds(parent);
        const fromDeclared =
          'sizeMm' in parent && parent.sizeMm && parent.sizeMm.w > 0 && parent.sizeMm.h > 0
            ? { w: parent.sizeMm.w, h: parent.sizeMm.h }
            : pxSizeToMmCalibrated(pb.w, pb.h, layers);
        setWidthMm(roundMm(fromDeclared.w));
        setHeightMm(roundMm(fromDeclared.h));
        setLineLengthMm('');
        return;
      }
    }

    setWidthMm('');
    setHeightMm('');
    setLineLengthMm('');
  }, [
    selected,
    selectedIsLine,
    selectedIsSection,
    selectedBounds,
    isLineTool,
    selectedIds,
    layers,
    activeLayer.objects,
  ]);

  const selectKind = (next: ShapeKind) => {
    dispatch({ type: 'SET_TOOL', tool: next });
    dispatch({ type: 'SET_SELECTED', ids: [] });
    setWidthMm('');
    setHeightMm('');
    setLineLengthMm('');
  };

  const updateSelectedSizeMm = (next: { wMm?: number; hMm?: number }) => {
    if (!selected || !selectedBounds) return;
    if (selected.type === 'line' || selected.type === 'arrow') return;

    const wMm =
      next.wMm ??
      ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.w : widthMm || 0.1);
    const hMm =
      next.hMm ??
      ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.h : heightMm || 0.1);
    if (typeof wMm !== 'number' || typeof hMm !== 'number') return;

    const { w: nw, h: nh } = sizeMmToPxCalibrated(wMm, hMm, layers);
    const sizeMm = { w: wMm, h: hMm };
    const cx = selectedBounds.x + selectedBounds.w / 2;
    const cy = selectedBounds.y + selectedBounds.h / 2;

    let updated: CanvasObject = selected;

    if (selected.type === 'rect' || selected.type === 'ellipse') {
      updated = {
        ...selected,
        x: cx - nw / 2,
        y: cy - nh / 2,
        w: nw,
        h: nh,
        sizeMm,
      };
    } else if (selected.type === 'polygon') {
      const points =
        selected.points.length === 3
          ? trianglePoints(cx - nw / 2, cy - nh / 2, nw, nh)
          : regularPolygon(cx, cy, nw, nh, Math.max(3, selected.points.length));
      updated = { ...selected, points, sizeMm };
    }

    dispatch({ type: 'UPDATE_OBJECT_AND_FIT', id: selected.id, object: updated });
  };

  const updateLineLength = (lengthMm: number) => {
    if (!selected || (selected.type !== 'line' && selected.type !== 'arrow')) return;
    if (selected.calibrate) return;

    const len = Math.max(0.1, lengthMm);
    setLineLengthMm(roundMm(len));

    // Keep geometry; this line becomes the scale reference for later mm-per-px.
    dispatch({
      type: 'CALIBRATE_DRAWING_BY_LINE',
      lineId: selected.id,
      lengthMm: len,
    });
  };

  const createShapeFromSize = (wMm: number, hMm: number) => {
    if (activeLayer.locked) {
      alert('Активный слой заблокирован');
      return;
    }
    if (!isShapeKind(kind)) return;
    if (wMm <= 0 || hMm <= 0) return;

    const { w, h } = sizeMmToPxCalibrated(wMm, hMm, layers);
    const object = buildShapeFromBounds(
      kind,
      { x: 0, y: 0, w, h },
      { w: wMm, h: hMm },
      { sides: polygonSides },
    );
    dispatch({ type: 'ADD_OBJECT_AND_FIT', object });
    dispatch({ type: 'SET_SELECTED', ids: [object.id] });
  };

  const applyShapeSizeField = (next: {
    wMm?: number | '';
    hMm?: number | '';
  }) => {
    const w = next.wMm !== undefined ? next.wMm : widthMm;
    const h = next.hMm !== undefined ? next.hMm : heightMm;

    if (selectedIsEditableShape && !selectedIsLine) {
      if (typeof next.wMm === 'number') updateSelectedSizeMm({ wMm: next.wMm });
      else if (typeof next.hMm === 'number') updateSelectedSizeMm({ hMm: next.hMm });
      return;
    }

    // Only create when nothing is selected — otherwise size fields are informational.
    if (selected) return;

    if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
      createShapeFromSize(w, h);
    }
  };

  const sectionTarget = useMemo((): SectionTarget | null => {
    if (canFillWithSections(selected) && selected) {
      return { kind: 'shape', id: selected.id };
    }
    if (
      (selected?.type === 'rect' || selected?.type === 'ellipse') &&
      selected.section &&
      selected.parentId
    ) {
      const parent = activeLayer.objects.find((o) => o.id === selected.parentId);
      if (canFillWithSections(parent ?? null) && parent) {
        return { kind: 'shape', id: parent.id };
      }
    }
    // One line of a closed snapped figure → fillable contour.
    if (
      selected &&
      (selected.type === 'line' || selected.type === 'arrow') &&
      !selected.calibrate &&
      hasClosedLineFigure(activeLayer.objects, selected.id)
    ) {
      return { kind: 'line-loop', seedId: selected.id };
    }
    // After clicking the canvas the selection may clear — keep the last filled figure
    // so the sections block stays usable until the figure is selected again.
    if (!selected) {
      const filled = [...activeLayer.objects]
        .reverse()
        .find(
          (o) =>
            canFillWithSections(o) &&
            !!findActiveSectionPreset(activeLayer.objects, o.id),
        );
      if (filled) return { kind: 'shape', id: filled.id };
    }
    return null;
  }, [selected, activeLayer.objects]);

  const sectionParentIdForActive =
    sectionTarget?.kind === 'shape' ? sectionTarget.id : null;

  const selectFigureFromSectionsTitle = () => {
    const selectFigure = (id: string) => {
      const obj = activeLayer.objects.find((o) => o.id === id);
      if (!obj || !canFillWithSections(obj)) return;
      dispatch({ type: 'SET_SELECTED', ids: [id] });
      dispatch({ type: 'SET_TOOL', tool: 'select' });
    };

    // Selected section → always promote to its parent figure.
    if (
      selected &&
      (selected.type === 'rect' || selected.type === 'ellipse') &&
      selected.section &&
      selected.parentId
    ) {
      selectFigure(selected.parentId);
      return;
    }

    if (sectionParentIdForActive) {
      selectFigure(sectionParentIdForActive);
      return;
    }

    const withSections = [...activeLayer.objects]
      .reverse()
      .find(
        (o) =>
          canFillWithSections(o) &&
          !!findActiveSectionPreset(activeLayer.objects, o.id),
      );
    if (withSections) selectFigure(withSections.id);
  };

  const toggleSections = (preset: SectionPresetDef) => {
    if (activeLayer.locked) {
      alert('Активный слой заблокирован');
      return;
    }
    if (!sectionTarget) {
      alert(
        'Выделите фигуру или замкнутый контур из линий (стыкуйте концы линий)',
      );
      return;
    }
    if (sectionTarget.kind === 'line-loop') {
      dispatch({
        type: 'TOGGLE_SHAPE_SECTIONS',
        seedLineId: sectionTarget.seedId,
        sectionMm: { w: preset.w, h: preset.h },
        sectionShape: preset.shape,
      });
      return;
    }
    dispatch({
      type: 'TOGGLE_SHAPE_SECTIONS',
      parentId: sectionTarget.id,
      sectionMm: { w: preset.w, h: preset.h },
      sectionShape: preset.shape,
    });
  };

  const updateSectionLayout = (patch: {
    insetXMm?: number;
    insetYMm?: number;
    gapXMm?: number;
    gapYMm?: number;
    centerInset?: boolean;
    centerSize?: boolean;
    circlePrefer?: CircleLayoutPrefer;
  }) => {
    const hasActiveSections =
      !!sectionParentIdForActive &&
      !!findActiveSectionPreset(activeLayer.objects, sectionParentIdForActive);
    dispatch({
      type: 'SET_SECTION_LAYOUT',
      insetXMm: patch.insetXMm,
      insetYMm: patch.insetYMm,
      gapXMm: patch.gapXMm,
      gapYMm: patch.gapYMm,
      centerInset: patch.centerInset,
      centerSize: patch.centerSize,
      circlePrefer: patch.circlePrefer,
      rebuildParentId:
        hasActiveSections && sectionParentIdForActive
          ? sectionParentIdForActive
          : undefined,
    });
  };

  const centerSectionInset = () => {
    if (!sectionTarget) return;
    updateSectionLayout({
      centerInset: true,
      circlePrefer: 'gap',
    });
  };

  const toggleSectionSizeCenter = () => {
    if (!rectSectionsActive) return;
    if (sectionCenterSize) {
      updateSectionLayout({
        insetXMm: sectionSizeFloorXMm,
        insetYMm: sectionSizeFloorYMm,
        centerSize: false,
      });
      return;
    }
    updateSectionLayout({
      centerSize: true,
    });
  };

  const rectPresets = SECTION_PRESETS.filter((p) => p.shape === 'rect');
  const circlePresets = SECTION_PRESETS.filter((p) => p.shape === 'circle');

  const activeSectionPreset = sectionParentIdForActive
    ? findActiveSectionPreset(activeLayer.objects, sectionParentIdForActive)
    : null;
  const activeSectionParsed = activeSectionPreset
    ? parseSectionPreset(activeSectionPreset)
    : null;
  const typicalSectionActive =
    !!activeSectionPreset && TYPICAL_SECTION_KEYS.has(activeSectionPreset);
  const rectSectionsActive = activeSectionParsed?.shape === 'rect';
  const customSectionsOn = !!activeSectionParsed && !typicalSectionActive;
  const selectedCustomKind =
    customSectionKind ??
    (customSectionsOn ? activeSectionParsed?.shape ?? null : null);
  const circleSizeFields = selectedCustomKind === 'circle';
  const customButtonsLocked = !sectionTarget || typicalSectionActive;

  useEffect(() => {
    if (typicalSectionActive) {
      setCustomSectionKind(null);
      return;
    }
    if (!activeSectionPreset) return;
    const parsed = parseSectionPreset(activeSectionPreset);
    if (!parsed) return;
    setCustomSectionKind(parsed.shape);
    setSectionWMm(roundMm(parsed.w));
    setSectionHMm(roundMm(parsed.h));
  }, [activeSectionPreset, typicalSectionActive]);

  const fillCustomSections = (
    shape: 'rect' | 'circle',
    wMm: number | '',
    hMm: number | '',
  ) => {
    if (!sectionTarget || typicalSectionActive) return;
    if (wMm === '' || wMm <= 0) return;
    const w = roundMm(wMm);
    const h = shape === 'circle' ? w : hMm === '' || hMm <= 0 ? 0 : roundMm(hMm);
    if (shape === 'rect' && h <= 0) return;

    const presetKey = sectionPresetKey(w, h, shape);
    if (
      sectionParentIdForActive &&
      shapeHasSectionPreset(
        activeLayer.objects,
        sectionParentIdForActive,
        presetKey,
      )
    ) {
      return;
    }

    setSectionWMm(w);
    setSectionHMm(h);
    toggleSections({
      w,
      h,
      label: shape === 'circle' ? `Ø${w}` : `${w}×${h}`,
      shape,
    });
  };

  const selectCustomSectionKind = (shape: 'rect' | 'circle') => {
    if (customButtonsLocked) return;
    if (selectedCustomKind === shape) {
      if (customSectionsOn && activeSectionParsed) {
        toggleSections({
          w: activeSectionParsed.w,
          h: activeSectionParsed.h,
          label:
            shape === 'circle'
              ? `Ø${activeSectionParsed.w}`
              : `${activeSectionParsed.w}×${activeSectionParsed.h}`,
          shape,
        });
      }
      setCustomSectionKind(null);
      return;
    }
    setCustomSectionKind(shape);
  };

  const drawingActive =
    tool === kind &&
    (tool === 'line' ||
      tool === 'arrow' ||
      tool === 'rect' ||
      tool === 'ellipse' ||
      tool === 'triangle' ||
      tool === 'polygon');

  return (
    <section className="panel add-shape-panel">
      <div className="add-shape-tools">
        <h2 className="panel-title">Добавить фигуру</h2>

        <div className="shape-kind-grid">
          {SHAPES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`shape-kind-btn ${tool === s.id ? 'active' : ''}`}
              onClick={() => selectKind(s.id)}
              title={s.label}
              aria-label={s.label}
            >
              {s.icon}
            </button>
          ))}
        </div>

        {drawingActive &&
          (isLineTool
            ? lineLengthMm === ''
            : widthMm === '' && heightMm === '') && (
          <p className="panel-hint">
            {isLineTool
              ? 'Проведите линию, задайте размер в мм — линия остаётся на месте, масштаб чертежа фиксируется; стыкуйте концы для контура'
              : 'Нарисуйте на холсте или введите ширину и высоту — фигура появится сразу'}
          </p>
        )}

        {kind === 'polygon' && (
          <div className="field">
            <label>Число сторон: {polygonSides}</label>
            <input
              type="range"
              min={3}
              max={12}
              value={polygonSides}
              onChange={(e) =>
                dispatch({ type: 'SET_POLYGON_SIDES', sides: Number(e.target.value) })
              }
            />
          </div>
        )}

        {isLineTool ? (
          <div className="field">
            <label>Размер линии, мм</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={lineLengthMm}
              placeholder="нарисуйте на холсте"
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setLineLengthMm('');
                  return;
                }
                const n = Math.max(0.1, Number(v) || 0.1);
                if (selectedIsLine && !selectedIsCalibrate) updateLineLength(n);
                else setLineLengthMm(n);
              }}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label>Ширина, мм</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={widthMm}
                placeholder="введите или нарисуйте"
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '') {
                    setWidthMm('');
                    return;
                  }
                  const n = Math.max(0.1, Number(v) || 0.1);
                  setWidthMm(n);
                  applyShapeSizeField({ wMm: n });
                }}
              />
            </div>
            <div className="field">
              <label>Высота, мм</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={heightMm}
                placeholder="введите или нарисуйте"
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '') {
                    setHeightMm('');
                    return;
                  }
                  const n = Math.max(0.1, Number(v) || 0.1);
                  setHeightMm(n);
                  applyShapeSizeField({ hMm: n });
                }}
              />
            </div>
          </>
        )}
      </div>

      <div
        className="section-fill-block"
        onClick={selectFigureFromSectionsTitle}
      >
        <h2 className="panel-title section-fill-title" title="Выделить фигуру на холсте">
          Секции внутри фигуры
        </h2>
        {sectionTarget?.kind === 'line-loop' && (
          <p className="panel-hint">Замкнутый контур из линий — можно заполнить</p>
        )}
        <div className="section-fill-row">
          {rectPresets.map((preset) => {
            const presetKey = sectionPresetKey(preset.w, preset.h, preset.shape);
            const active =
              !!sectionParentIdForActive &&
              shapeHasSectionPreset(
                activeLayer.objects,
                sectionParentIdForActive,
                presetKey,
              );
            return (
              <button
                key={preset.label}
                type="button"
                className={`secondary-btn section-fill-btn ${active ? 'active' : ''}`}
                disabled={!sectionTarget}
                onClick={() => {
                  setCustomSectionKind(null);
                  toggleSections(preset);
                }}
                title={
                  active
                    ? `Выключить секции ${preset.label}`
                    : `Включить секции ${preset.label}`
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="section-fill-row" style={{ marginTop: 10 }}>
          {circlePresets.map((preset) => {
            const presetKey = sectionPresetKey(preset.w, preset.h, preset.shape);
            const active =
              !!sectionParentIdForActive &&
              shapeHasSectionPreset(
                activeLayer.objects,
                sectionParentIdForActive,
                presetKey,
              );
            return (
              <button
                key={preset.label}
                type="button"
                className={`secondary-btn section-fill-btn ${active ? 'active' : ''}`}
                disabled={!sectionTarget}
                onClick={() => {
                  setCustomSectionKind(null);
                  toggleSections(preset);
                }}
                title={
                  active
                    ? `Выключить круги ${preset.label}`
                    : `Включить круги ${preset.label}`
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div
          className="section-fill-row section-fill-row-center"
          style={{ marginTop: 10 }}
        >
          <button
            type="button"
            className={`secondary-btn section-fill-btn ${selectedCustomKind === 'rect' ? 'active' : ''}`}
            disabled={customButtonsLocked}
            onClick={() => selectCustomSectionKind('rect')}
            title={
              selectedCustomKind === 'rect'
                ? 'Выключить прямоугольные секции'
                : 'Выбрать прямоугольные секции'
            }
          >
            Прямоугольники
          </button>
          <button
            type="button"
            className={`secondary-btn section-center-btn ${sectionCenterSize ? 'active' : ''}`}
            disabled={!rectSectionsActive}
            onClick={toggleSectionSizeCenter}
            title={
              sectionCenterSize
                ? 'Выключить центровку размеров секций'
                : 'Центровать размеры секций'
            }
            aria-label={
              sectionCenterSize
                ? 'Выключить центровку размеров секций'
                : 'Центровать размеры секций'
            }
            aria-pressed={sectionCenterSize}
          >
            <AlignHorizontalSpaceAround size={16} />
          </button>
          <button
            type="button"
            className={`secondary-btn section-fill-btn ${selectedCustomKind === 'circle' ? 'active' : ''}`}
            disabled={customButtonsLocked}
            onClick={() => selectCustomSectionKind('circle')}
            title={
              selectedCustomKind === 'circle'
                ? 'Выключить круглые секции'
                : 'Выбрать круглые секции'
            }
          >
            Круги Ø
          </button>
        </div>
        <div className="field-row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>{circleSizeFields ? 'Диаметр' : 'Ширина'}</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={sectionWMm}
              placeholder="мм"
              disabled={!sectionTarget || !selectedCustomKind || typicalSectionActive}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setSectionWMm('');
                  return;
                }
                const n = Math.max(0.1, Number(v) || 0.1);
                setSectionWMm(n);
                if (selectedCustomKind === 'circle') {
                  setSectionHMm(n);
                  fillCustomSections('circle', n, n);
                  return;
                }
                if (selectedCustomKind === 'rect') {
                  fillCustomSections('rect', n, sectionHMm);
                }
              }}
            />
          </div>
          <div className="field">
            <label>Высота</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={sectionHMm}
              placeholder="мм"
              disabled={
                !sectionTarget ||
                selectedCustomKind !== 'rect' ||
                typicalSectionActive
              }
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setSectionHMm('');
                  return;
                }
                const n = Math.max(0.1, Number(v) || 0.1);
                setSectionHMm(n);
                if (selectedCustomKind === 'rect') {
                  fillCustomSections('rect', sectionWMm, n);
                }
              }}
            />
          </div>
        </div>

        <div className="section-inset-fields">
          <div className="field">
            <label>Отступ право/лево, мм</label>
            <input
              type="number"
              min={0}
              step={0.1}
              value={sectionInsetXMm}
              disabled={!sectionTarget}
              onChange={(e) => {
                const n = Math.max(0, Number(e.target.value) || 0);
                updateSectionLayout({
                  insetXMm: n,
                  insetYMm: sectionInsetYMm,
                  gapXMm: sectionGapXMm,
                  gapYMm: sectionGapYMm,
                  centerInset: false,
                  centerSize: false,
                  circlePrefer: 'inset',
                });
              }}
            />
          </div>
          <div className="field">
            <label>Отступ верх/низ, мм</label>
            <input
              type="number"
              min={0}
              step={0.1}
              value={sectionInsetYMm}
              disabled={!sectionTarget}
              onChange={(e) => {
                const n = Math.max(0, Number(e.target.value) || 0);
                updateSectionLayout({
                  insetXMm: sectionInsetXMm,
                  insetYMm: n,
                  gapXMm: sectionGapXMm,
                  gapYMm: sectionGapYMm,
                  centerInset: false,
                  centerSize: false,
                  circlePrefer: 'inset',
                });
              }}
            />
          </div>
          <button
            type="button"
            className={`secondary-btn section-center-btn ${sectionCenterInset ? 'active' : ''}`}
            disabled={
              !sectionTarget ||
              !sectionParentIdForActive ||
              !findActiveSectionPreset(
                activeLayer.objects,
                sectionParentIdForActive,
              )
            }
            onClick={centerSectionInset}
            title="Центровать отступ"
            aria-label="Центровать отступ"
          >
            <AlignHorizontalSpaceAround size={16} />
          </button>
        </div>
        <div className="field-row">
          <div className="field">
            <label>Зазор по горизонтали, мм</label>
            <input
              type="number"
              min={0}
              step={0.1}
              value={sectionGapXMm}
              disabled={!sectionTarget}
              onChange={(e) => {
                const n = Math.max(0, Number(e.target.value) || 0);
                updateSectionLayout({
                  gapXMm: n,
                  gapYMm: sectionGapYMm,
                  circlePrefer: 'gap',
                });
              }}
            />
          </div>
          <div className="field">
            <label>Зазор по вертикали, мм</label>
            <input
              type="number"
              min={0}
              step={0.1}
              value={sectionGapYMm}
              disabled={!sectionTarget}
              onChange={(e) => {
                const n = Math.max(0, Number(e.target.value) || 0);
                updateSectionLayout({
                  gapXMm: sectionGapXMm,
                  gapYMm: n,
                  circlePrefer: 'gap',
                });
              }}
            />
          </div>
        </div>
      </div>

      <p className="panel-lead" style={{ marginTop: 12, marginBottom: 0 }}>
        Область холста: {settings.width}×{settings.height} px
      </p>
    </section>
  );
}
