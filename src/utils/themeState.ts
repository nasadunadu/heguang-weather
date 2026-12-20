import type { DataTheme, ResolvedTheme, ThemeMode, UserSettings } from '../types/weather';

export type { DataTheme, ResolvedTheme, ThemeMode };

export const THEME_CANVAS_LIGHT = '#F5F2EB';
export const THEME_CANVAS_DARK = '#0E1419';

export function normalizeThemeMode(raw: unknown): ThemeMode {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function migrateSettingsThemeMode(
  raw: Partial<UserSettings> | null | undefined
): { theme: 'xuanzhi'; themeMode: ThemeMode } {
  return {
    theme: 'xuanzhi',
    themeMode: normalizeThemeMode(raw?.themeMode),
  };
}

export function resolveEffectiveTheme(
  mode: ThemeMode,
  systemScheme: ResolvedTheme
): ResolvedTheme {
  return mode === 'system' ? systemScheme : mode;
}

export function resolveDataTheme(resolvedTheme: ResolvedTheme): DataTheme {
  return resolvedTheme === 'dark' ? 'xuanmi' : 'xuanzhi';
}

function linearizeChannel(channel8: number): number {
  const s = Math.max(0, Math.min(255, channel8)) / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG 2.x 相对亮度 [0, 1] */
export function relativeLuminance(hex: string): number {
  const clean = hex.trim().replace(/^#/, '');
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length === 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  } else {
    return 0;
  }
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

export interface TopBarContractInput {
  tab: 'home' | 'day15' | 'day40' | 'calendar';
  scrolled: boolean;
  atm: { solidBackdrop: string };
  surface: { darkTopColor: string };
  resolvedTheme: ResolvedTheme;
}

export function resolveTopColor({
  tab,
  scrolled,
  atm,
  surface,
  resolvedTheme,
}: TopBarContractInput): string {
  const dark = resolvedTheme === 'dark';
  if (tab === 'home' && !scrolled) {
    return dark ? surface.darkTopColor : atm.solidBackdrop;
  }
  return dark ? THEME_CANVAS_DARK : THEME_CANVAS_LIGHT;
}

export function resolveTopBarContract(input: TopBarContractInput): {
  topColor: string;
  statusBarLightContent: boolean;
  lightStatusBar: boolean;
  lightNavigationBar: boolean;
} {
  const topColor = resolveTopColor(input);
  const statusBarLightContent = relativeLuminance(topColor) < 0.32;
  return {
    topColor,
    statusBarLightContent,
    lightStatusBar: !statusBarLightContent,
    lightNavigationBar: input.resolvedTheme === 'light',
  };
}
