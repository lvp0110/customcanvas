import { useMemo } from 'react';
import { useCanvas } from '../store/CanvasContext';
import { calcSuspensionSystem } from '../utils/suspension';
import { formatAreaM2 } from '../utils/units';

function formatMeters(meters: number): string {
  return `${formatAreaM2(meters)} м`;
}

function formatLinearM(meters: number): string {
  return `${formatAreaM2(meters)} пог. м`;
}

export function SuspensionCalcPanel() {
  const { state } = useCanvas();
  const calc = useMemo(
    () =>
      calcSuspensionSystem(state.layers, {
        sectionGapXMm: state.sectionGapXMm,
        sectionGapYMm: state.sectionGapYMm,
        sectionInsetXMm: state.sectionInsetXMm,
        sectionInsetYMm: state.sectionInsetYMm,
      }),
    [
      state.layers,
      state.sectionGapXMm,
      state.sectionGapYMm,
      state.sectionInsetXMm,
      state.sectionInsetYMm,
    ],
  );
  const hasFigures = calc.figureCount > 0;
  const reset = hasFigures && !calc.t24;
  const figureAreaM2 = reset ? 0 : calc.figureAreaM2;
  const perimeterM = reset ? 0 : calc.perimeterM;
  const sectionCount = reset ? 0 : calc.sectionCount;
  const sectionAreaM2 = reset ? 0 : calc.sectionAreaM2;
  const sections = reset ? [] : calc.sections;
  const grid = reset
    ? { mainRunnerM: 0, crossRunnerM: 0, wallAngleM: 0, hangers: 0 }
    : calc.grid;

  return (
    <section className="panel suspension-calc-panel">
      <h2 className="panel-title">Расчет подвесной системы</h2>

      {!hasFigures ? (
        <p className="panel-hint">
          Нарисуйте фигуру — расчёт подвесной системы появится по её площади и
          периметру
        </p>
      ) : (
        <>
          <div className="calc-list">
            <div className="calc-row">
              <span>Площадь фигур</span>
              <strong>{formatAreaM2(figureAreaM2)} м²</strong>
            </div>
            <div className="calc-row">
              <span>Периметр</span>
              <strong>{formatMeters(perimeterM)}</strong>
            </div>
            <div className="calc-row">
              <span>Секции</span>
              <strong>{sectionCount} шт</strong>
            </div>
            {sectionCount > 0 && (
              <div className="calc-row">
                <span>Площадь секций</span>
                <strong>{formatAreaM2(sectionAreaM2)} м²</strong>
              </div>
            )}
          </div>

          {sections.length > 0 && (
            <ul className="calc-section-list">
              {sections.map((s) => (
                <li key={s.label}>
                  {s.circle ? s.label : s.label.replace('×', ' × ')} — {s.count} шт
                </li>
              ))}
            </ul>
          )}

          {grid && (sectionCount > 0 || reset) && (
            <div className="calc-list calc-list-result">
              <h3 className="calc-subtitle">Подсистема Т-24</h3>
              <div className="calc-row">
                <span>Главная направляющая</span>
                <strong>{formatLinearM(grid.mainRunnerM)}</strong>
              </div>
              <div className="calc-row">
                <span>Поперечная направляющая</span>
                <strong>{formatLinearM(grid.crossRunnerM)}</strong>
              </div>
              <div className="calc-row">
                <span>Пристенный уголок</span>
                <strong>{formatLinearM(grid.wallAngleM)}</strong>
              </div>
              <div className="calc-row">
                <span>Регулируемый подвес</span>
                <strong>{grid.hangers} шт</strong>
              </div>
            </div>
          )}

          {calc.sectionCount === 0 && calc.t24 && (
            <p className="calc-note">
              Заполните фигуру секциями — количество панелей попадёт в расчёт
            </p>
          )}

          {reset && (
            <p className="calc-note">
              Подсистема Т-24 считается для материала без зазоров и отступов. Для
              материала с зазором расчёт будет добавлен позже.
            </p>
          )}
        </>
      )}
    </section>
  );
}
