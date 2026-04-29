import { useEffect, useState } from 'react';

/**
 * Reads a CSS custom property value from the document root.
 * Falls back to the provided default when the variable is not set.
 */
export function getCssVariable(name: string, fallback: string) {
  if (typeof window === 'undefined') {
    return fallback;
  }

  const value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

const ACCENT_VAR = '--accent';
const SUCCESS_VAR = '--success';
const CHART_GRID_VAR = '--chart-grid';
const CHART_POINT_BG_VAR = '--chart-point-bg';
const CHART_TARGET_LINE_VAR = '--chart-target-line';
const CHART_TOOLTIP_BG_VAR = '--chart-tooltip-bg';
const CHART_TOOLTIP_BORDER_VAR = '--chart-tooltip-border';
const TEXT_PRIMARY_VAR = '--text-primary';
const TEXT_SECONDARY_VAR = '--text-secondary';

export function getThemeAccentColor() {
  if (typeof document === 'undefined') {
    return '#c2a3a3';
  }
  return getComputedStyle(document.documentElement).getPropertyValue(ACCENT_VAR).trim() || '#c2a3a3';
}

export function getThemeSuccessColor() {
  if (typeof document === 'undefined') {
    return '#8b9e7d';
  }
  return getComputedStyle(document.documentElement).getPropertyValue(SUCCESS_VAR).trim() || '#8b9e7d';
}

export function withAlpha(color: string, alpha: number) {
  if (color.startsWith('#')) {
    const hex = color.replace('#', '');
    const r = Number.parseInt(hex.length === 3 ? hex[0] + hex[0] : hex.substring(0, 2), 16);
    const g = Number.parseInt(hex.length === 3 ? hex[1] + hex[1] : hex.substring(2, 4), 16);
    const b = Number.parseInt(hex.length === 3 ? hex[2] + hex[2] : hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

export function useThemeColors() {
  const [colors, setColors] = useState({
    accent: getThemeAccentColor(),
    chartGrid: getCssVariable(CHART_GRID_VAR, 'rgba(0, 0, 0, 0.04)'),
    chartPointBg: getCssVariable(CHART_POINT_BG_VAR, '#ffffff'),
    chartTargetLine: getCssVariable(CHART_TARGET_LINE_VAR, 'rgba(122, 110, 110, 0.3)'),
    chartTooltipBg: getCssVariable(CHART_TOOLTIP_BG_VAR, 'rgba(255,255,255,0.96)'),
    chartTooltipBorder: getCssVariable(CHART_TOOLTIP_BORDER_VAR, 'rgba(255,255,255,0.8)'),
    success: getThemeSuccessColor(),
    textPrimary: getCssVariable(TEXT_PRIMARY_VAR, '#4a4242'),
    textSecondary: getCssVariable(TEXT_SECONDARY_VAR, '#7a6e6e'),
  });

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setColors({
        accent: getThemeAccentColor(),
        chartGrid: getCssVariable(CHART_GRID_VAR, 'rgba(0, 0, 0, 0.04)'),
        chartPointBg: getCssVariable(CHART_POINT_BG_VAR, '#ffffff'),
        chartTargetLine: getCssVariable(CHART_TARGET_LINE_VAR, 'rgba(122, 110, 110, 0.3)'),
        chartTooltipBg: getCssVariable(CHART_TOOLTIP_BG_VAR, 'rgba(255,255,255,0.96)'),
        chartTooltipBorder: getCssVariable(CHART_TOOLTIP_BORDER_VAR, 'rgba(255,255,255,0.8)'),
        success: getThemeSuccessColor(),
        textPrimary: getCssVariable(TEXT_PRIMARY_VAR, '#4a4242'),
        textSecondary: getCssVariable(TEXT_SECONDARY_VAR, '#7a6e6e'),
      });
    });

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-appearance'] });
    return () => observer.disconnect();
  }, []);

  return colors;
}
