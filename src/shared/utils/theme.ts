import type { ThemeMode } from '../types/settings';

export function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyTheme(mode: ThemeMode): void {
  const effective = resolveEffectiveTheme(mode);
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
}

export function watchSystemTheme(getMode: () => ThemeMode): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (getMode() === 'system') {
      applyTheme('system');
    }
  };
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
