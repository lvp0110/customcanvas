import type { CanvasObject, Layer } from '../types';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'canvas-lab-theme';

export const THEME_CANVAS = {
  light: { background: '#ffffff', ink: '#000000' },
  dark: { background: '#1a1f1c', ink: '#e8eee9' },
} as const;

function normHex(color: string): string {
  return color.trim().toLowerCase();
}

export function getStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* ignore */
  }
  return 'light';
}

export function applyTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const { background } = THEME_CANVAS[theme];
  document.documentElement.style.setProperty('--canvas-paper', background);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* ignore */
  }
}

/** Swap theme default ink on strokes/fills so shapes stay readable. */
export function remapThemeInkOnLayers(
  layers: Layer[],
  fromInk: string,
  toInk: string,
): Layer[] {
  const from = normHex(fromInk);
  const to = toInk;
  if (from === normHex(to)) return layers;

  const remapObject = (obj: CanvasObject): CanvasObject => {
    let next = obj;
    if ('style' in next && normHex(next.style.color) === from) {
      next = { ...next, style: { ...next.style, color: to } };
    }
    if ('fill' in next && next.fill && normHex(next.fill.color) === from) {
      next = { ...next, fill: { ...next.fill, color: to } };
    }
    return next;
  };

  return layers.map((layer) => ({
    ...layer,
    objects: layer.objects.map(remapObject),
  }));
}
