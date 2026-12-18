/**
 * Pure layout & zoom math for the horizontally-scrollable TideChart.
 * Computes pixels-per-hour scaling, total SVG width, initial scroll offset,
 * and collision-free hourly/extrema marker placement.
 */

export const BASE_PX_PER_HOUR = 68; // ~5.3 hours visible on a 390px phone screen
export const MIN_ZOOM_SCALE = 0.55;
export const MAX_ZOOM_SCALE = 2.0;

export function clampZoomScale(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.max(MIN_ZOOM_SCALE, Math.min(MAX_ZOOM_SCALE, Math.round(scale * 100) / 100));
}

export function getPixelsPerHour(zoomScale: number): number {
  return Math.round(BASE_PX_PER_HOUR * clampZoomScale(zoomScale));
}

export function getScrollableChartWidth(
  days: 1 | 3,
  zoomScale: number,
  padLeft: number,
  padRight: number,
  minContainerWidth = 340
): number {
  const totalHours = days * 24;
  const contentWidth = totalHours * getPixelsPerHour(zoomScale);
  return Math.max(minContainerWidth, Math.round(padLeft + contentWidth + padRight));
}

/**
 * Computes the ideal scrollLeft so `focusMinutes` sits comfortably at `anchorFraction`
 * (default 0.35, showing context before + upcoming 3-4 hours ahead).
 */
export function computeScrollLeftForMinutes(
  focusMinutes: number,
  totalMinutes: number,
  plotWidth: number,
  padLeft: number,
  viewportWidth: number,
  totalSvgWidth: number,
  anchorFraction = 0.35
): number {
  if (totalSvgWidth <= viewportWidth) return 0;
  const clampedMin = Math.max(0, Math.min(totalMinutes, focusMinutes));
  const xPos = padLeft + (clampedMin / Math.max(1, totalMinutes)) * plotWidth;
  const desired = xPos - viewportWidth * anchorFraction;
  const maxScroll = Math.max(0, totalSvgWidth - viewportWidth);
  return Math.max(0, Math.min(maxScroll, Math.round(desired)));
}

/**
 * Computes the scrollLeft adjustment needed when zooming so the time point
 * at `anchorViewportX` stays anchored under the user's fingers/cursor.
 */
export function computeScrollLeftAfterZoom(
  currentScrollLeft: number,
  anchorViewportX: number,
  oldPlotWidth: number,
  newPlotWidth: number,
  padLeft: number,
  viewportWidth: number,
  newTotalSvgWidth: number
): number {
  if (newTotalSvgWidth <= viewportWidth) return 0;
  const contentX = currentScrollLeft + anchorViewportX;
  const ratio = Math.max(0, Math.min(1, (contentX - padLeft) / Math.max(1, oldPlotWidth)));
  const newContentX = padLeft + ratio * newPlotWidth;
  const maxScroll = Math.max(0, newTotalSvgWidth - viewportWidth);
  return Math.max(0, Math.min(maxScroll, Math.round(newContentX - anchorViewportX)));
}

/**
 * Decides hourly tick step in minutes based on pixels-per-hour so labels never crowd.
 */
export function getHourlyLabelStepMinutes(pxPerHour: number): number {
  if (pxPerHour >= 115) return 30; // 0h, 0:30, 1h...
  if (pxPerHour >= 46) return 60;  // every hour: 0h, 1h, 2h...
  return 120;                      // compact overview: 0h, 2h, 4h...
}
