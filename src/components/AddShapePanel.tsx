import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Circle, Hexagon, Minus, Square, Triangle, ArrowUpRight } from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject, Tool } from '../types';
import { getObjectBounds } from '../utils/draw';
import {
  lengthMmToPxScaled,
  lengthPxToMmScaled,
  pxSizeToMmCalibrated,
  sizeMmToPxCalibrated,
} from '../utils/layout';
import {
  buildShapeFromBounds,
  regularPolygon,
  trianglePoints,
  type DrawShapeKind,
} from '../utils/shapes';
import { roundMm } from '../utils/units';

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
  const { settings, selectedIds, tool, polygonSides, layers } = state;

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
  const selectedIsEditableShape =
    !!selected &&
    !!selectedBounds &&
    selected.type !== 'image' &&
    selected.type !== 'path' &&
    selected.type !== 'text' &&
    !selectedIsCalibrate;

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

    if (isLineTool) {
      setWidthMm('');
      setHeightMm('');
    } else {
      setLineLengthMm('');
    }
  }, [selected, selectedIsLine, selectedBounds, isLineTool, selectedIds, layers]);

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

    const targetPx = lengthMmToPxScaled(len, layers, selected);
    const dx = selected.x2 - selected.x1;
    const dy = selected.y2 - selected.y1;
    const current = Math.hypot(dx, dy) || 1;
    const scale = targetPx / current;
    dispatch({
      type: 'UPDATE_OBJECT',
      id: selected.id,
      object: {
        ...selected,
        x2: selected.x1 + dx * scale,
        y2: selected.y1 + dy * scale,
        sizeMm: { w: len, h: 0 },
      },
      pushHistory: true,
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
            ? 'Проведите линию на холсте'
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

      <p className="panel-lead" style={{ marginTop: 12, marginBottom: 0 }}>
        Область холста: {settings.width}×{settings.height} px
      </p>
    </section>
  );
}
