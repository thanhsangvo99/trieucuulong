import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_PX_PER_HOUR,
  clampZoomScale,
  computeScrollLeftAfterZoom,
  computeScrollLeftForMinutes,
  getHourlyLabelStepMinutes,
  getPixelsPerHour,
  getScrollableChartWidth,
} from './chartZoom.ts';

describe('chartZoom scrollable horizontal chart math', () => {
  it('scales pixels-per-hour and clamps zoom scale safely', () => {
    assert.equal(getPixelsPerHour(1), BASE_PX_PER_HOUR);
    assert.equal(clampZoomScale(10), 2.0);
    assert.equal(clampZoomScale(0.1), 0.55);
    assert.equal(clampZoomScale(Number.NaN), 1);

    const w24 = getScrollableChartWidth(1, 1, 32, 32, 360);
    assert.equal(w24, 32 + 24 * BASE_PX_PER_HOUR + 32);

    const w72 = getScrollableChartWidth(3, 1, 32, 32, 360);
    assert.equal(w72, 32 + 72 * BASE_PX_PER_HOUR + 32);
  });

  it('centers initial scrollLeft around current hour without exceeding scroll bounds', () => {
    const padLeft = 32;
    const plotW = 24 * 68;
    const totalW = plotW + 64;
    const viewportW = 360;

    // At 00:00 -> scrollLeft clamped to 0
    assert.equal(
      computeScrollLeftForMinutes(0, 1440, plotW, padLeft, viewportW, totalW, 0.35),
      0
    );

    // At 12:00 (720m) -> places 12:00 at ~35% of viewport
    const midScroll = computeScrollLeftForMinutes(720, 1440, plotW, padLeft, viewportW, totalW, 0.35);
    const noonX = padLeft + plotW / 2;
    assert.equal(midScroll, Math.round(noonX - viewportW * 0.35));

    // At 24:00 -> clamped to maxScroll
    const endScroll = computeScrollLeftForMinutes(1440, 1440, plotW, padLeft, viewportW, totalW, 0.35);
    assert.equal(endScroll, totalW - viewportW);
  });

  it('preserves visual anchor time position when zooming in or out', () => {
    const padLeft = 32;
    const oldPlotW = 24 * 68;
    const newPlotW = 24 * 102; // 1.5x zoom
    const viewportW = 360;
    const oldScrollLeft = 500;
    const anchorX = 180; // center of viewport

    const oldRatio = (oldScrollLeft + anchorX - padLeft) / oldPlotW;
    const nextScroll = computeScrollLeftAfterZoom(
      oldScrollLeft,
      anchorX,
      oldPlotW,
      newPlotW,
      padLeft,
      viewportW,
      newPlotW + 64
    );
    const newRatio = (nextScroll + anchorX - padLeft) / newPlotW;
    assert.ok(Math.abs(oldRatio - newRatio) < 0.002);
  });

  it('chooses readable hourly tick steps across zoom levels', () => {
    assert.equal(getHourlyLabelStepMinutes(40), 120);
    assert.equal(getHourlyLabelStepMinutes(68), 60);
    assert.equal(getHourlyLabelStepMinutes(120), 30);
  });
});
