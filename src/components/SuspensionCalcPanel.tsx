import { useMemo } from 'react';
import { useCanvas } from '../store/CanvasContext';
import { calcSuspensionSystem, isT24MaterialLayout } from '../utils/suspension';
import { formatAreaM2 } from '../utils/units';

function formatLinearM(meters: number): string {
  return `${formatAreaM2(meters)} пог. м`;
}

export function SuspensionCalcPanel() {
  const { state, dispatch } = useCanvas();
  const layoutReady = isT24MaterialLayout({
    sectionGapXMm: state.sectionGapXMm,
    sectionGapYMm: state.sectionGapYMm,
    sectionInsetXMm: state.sectionInsetXMm,
    sectionInsetYMm: state.sectionInsetYMm,
  });
  const open = state.suspensionCalcActive && layoutReady;
  const calc = useMemo(() => {
    if (!open) return null;
    return calcSuspensionSystem(state.layers, {
      sectionGapXMm: state.sectionGapXMm,
      sectionGapYMm: state.sectionGapYMm,
      sectionInsetXMm: state.sectionInsetXMm,
      sectionInsetYMm: state.sectionInsetYMm,
    });
  }, [
    open,
    state.layers,
    state.sectionGapXMm,
    state.sectionGapYMm,
    state.sectionInsetXMm,
    state.sectionInsetYMm,
  ]);
  const hasFigures = (calc?.figureCount ?? 0) > 0;
  const sectionCount = calc?.sectionCount ?? 0;
  const sectionAreaM2 = calc?.sectionAreaM2 ?? 0;
  const panelCount = calc?.panelCount ?? 0;
  const sections = calc?.sections ?? [];
  const grid = calc?.grid ?? null;

  return (
    <section className="panel suspension-calc-panel">
      <h2 className="panel-title">Расчет подвесной системы</h2>

      <button
        type="button"
        className="calc-subtitle"
        aria-expanded={open}
        disabled={!layoutReady}
        onClick={() => dispatch({ type: 'TOGGLE_SUSPENSION_CALC' })}
      >
        <span>Подсистема Т-24 SOUNDBOARD</span>
        <span className="calc-subtitle-chevron" aria-hidden="true" />
      </button>

      {open &&
        calc &&
        (!hasFigures ? (
          <p className="panel-hint">
            Нарисуйте фигуру и заполните её секциями — расчёт подвесной системы
            появится здесь
          </p>
        ) : (
          <>
            {sectionCount > 0 && (
              <div className="calc-list">
                <div className="calc-row">
                  <span>Площадь секций</span>
                  <strong>{formatAreaM2(sectionAreaM2)} м²</strong>
                </div>
              </div>
            )}

            {sections.length > 0 && (
              <ul className="calc-section-list">
                {sections.map((s) => (
                  <li key={s.label}>
                    {s.circle ? s.label : s.label.replace('×', ' × ')} — {s.count} шт
                  </li>
                ))}
              </ul>
            )}

            {grid && sectionCount > 0 && (
              <div className="calc-list calc-list-result">
                <div className="calc-row">
                  <span>Панели</span>
                  <strong>{panelCount} шт</strong>
                </div>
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

            {calc.sectionCount === 0 && (
              <p className="calc-note">
                Заполните фигуру секциями — количество панелей попадёт в расчёт
              </p>
            )}
          </>
        ))}
    </section>
  );
}
