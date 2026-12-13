import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Circle, Hexagon, Minus, Square, Triangle, ArrowUpRight } from 'lucide-react';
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
    sectionInsetMm,
    sectionGapMm,
  } = state;

  const [widthMm, setWidthMm] = useState<number | ''>('');
  const [heightMm, setHeightMm] = useState<number | ''>('');
  const [lineLengthMm, setLineLengthMm] = useState<number | ''>('');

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

    if (isLineTool) {
      setWidthMm('');
      setHeightMm('');
    } else {
      setLineLengthMm('');
    }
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

    // Scale whole drawing + fit canvas; this line becomes the scale reference
    // so later lines use the same mm-per-px.
    dispatch({
      type: 'CALIBRATE_DRAWING_BY_LINE',
      lineId: selected.id,
      lengthMm: len,
    });
  };

  const addByExactSize = () => {
    if (activeLayer.locked) {
      alert('Активный слой заблокирован');
      return;
    }
    if (widthMm === '' || heightMm === '' || widthMm <= 0 || heightMm <= 0) {
      alert('Укажите ширину и высоту');
      return;
    }
    if (!isShapeKind(kind)) return;

    const { w, h } = sizeMmToPxCalibrated(widthMm, heightMm, layers);
    const object = buildShapeFromBounds(
      kind,
      { x: 0, y: 0, w, h },
      { w: widthMm, h: heightMm },
      { sides: polygonSides },
    );
    dispatch({ type: 'ADD_OBJECT_AND_FIT', object });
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
    return null;
  }, [selected, activeLayer.objects]);

  const sectionParentIdForActive =
    sectionTarget?.kind === 'shape' ? sectionTarget.id : null;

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
    insetMm?: number;
    gapMm?: number;
    circlePrefer?: CircleLayoutPrefer;
  }) => {
    const hasActive =
      !!sectionParentIdForActive &&
      SECTION_PRESETS.some((p) =>
        shapeHasSectionPreset(
          activeLayer.objects,
          sectionParentIdForActive,
          sectionPresetKey(p.w, p.h, p.shape),
        ),
      );
    dispatch({
      type: 'SET_SECTION_LAYOUT',
      insetMm: patch.insetMm,
      gapMm: patch.gapMm,
      circlePrefer: patch.circlePrefer,
      rebuildParentId:
        hasActive && sectionParentIdForActive
          ? sectionParentIdForActive
          : undefined,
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
  const circleSectionsActive = activeSectionParsed?.shape === 'circle';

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
      <h2 className="panel-title">Добавить фигуру</h2>
      <p className="panel-lead">
        Выберите фигуру и нарисуйте её на холсте. Размер появится в полях — его можно изменить.
      </p>

      <div className="shape-kind-grid">
        {SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`shape-kind-btn ${tool === s.id ? 'active' : ''}`}
            onClick={() => selectKind(s.id)}
            title={s.label}
          >
            {s.icon}
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      {drawingActive && (
        <p className="panel-hint">
          {isLineTool
            ? 'Проведите линию, задайте размер в мм — масштаб чертежа зафиксируется; стыкуйте концы для контура'
            : 'Тяните мышью рамку на холсте'}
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
              placeholder="нарисуйте на холсте"
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setWidthMm('');
                  return;
                }
                const n = Math.max(0.1, Number(v) || 0.1);
                setWidthMm(n);
                if (selectedIsEditableShape && !selectedIsLine) {
                  updateSelectedSizeMm({ wMm: n });
                }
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
              placeholder="нарисуйте на холсте"
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setHeightMm('');
                  return;
                }
                const n = Math.max(0.1, Number(v) || 0.1);
                setHeightMm(n);
                if (selectedIsEditableShape && !selectedIsLine) {
                  updateSelectedSizeMm({ hMm: n });
                }
              }}
            />
          </div>

          <button
            type="button"
            className="secondary-btn"
            onClick={addByExactSize}
            disabled={widthMm === '' || heightMm === ''}
          >
            Добавить по размеру
          </button>
        </>
      )}

      <div className="section-fill-block">
        <p className="section-fill-label">Секции внутри фигуры, мм</p>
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
                onClick={() => toggleSections(preset)}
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
        <p className="section-fill-label" style={{ marginTop: 10 }}>
          Круги, мм
        </p>
        <div className="section-fill-row">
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
                onClick={() => toggleSections(preset)}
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

        <div className="field" style={{ marginTop: 10 }}>
          <label>Отступ от края, мм</label>
          <input
            type="number"
            min={0}
            step={0.1}
            value={sectionInsetMm}
            disabled={!sectionTarget || sectionTarget.kind === 'line-loop'}
            onChange={(e) => {
              const n = Math.max(0, Number(e.target.value) || 0);
              updateSectionLayout({
                insetMm: n,
                gapMm: sectionGapMm,
                circlePrefer: 'inset',
              });
            }}
          />
        </div>
        <div className="field">
          <label>Зазор между секциями, мм</label>
          <input
            type="number"
            min={0}
            step={0.1}
            value={sectionGapMm}
            disabled={!sectionTarget || sectionTarget.kind === 'line-loop'}
            onChange={(e) => {
              const n = Math.max(0, Number(e.target.value) || 0);
              updateSectionLayout({
                insetMm: sectionInsetMm,
                gapMm: n,
                circlePrefer: 'gap',
              });
            }}
          />
        </div>
        {circleSectionsActive && (
          <p className="section-fill-label" style={{ marginTop: 4 }}>
            Отступ задаёт внутренний контур; зазоры пересчитываются и круги
            равномерно заполняют его
          </p>
        )}
      </div>

      <p className="panel-lead" style={{ marginTop: 12, marginBottom: 0 }}>
        Область холста: {settings.width}×{settings.height} px
      </p>
    </section>
  );
}
