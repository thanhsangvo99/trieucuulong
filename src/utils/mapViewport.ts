export interface MapTransform {
  scale: number;
  tx: number;
  ty: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export const MAP_MIN_SCALE = 1;
export const MAP_MAX_SCALE = 4.5;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Clamp scale and translation (tx, ty in container CSS pixels) so the map
 * always covers the viewport cleanly without drifting off-screen.
 * Transform applied to the map content: translate(tx, ty) scale(scale) with transform-origin 0 0.
 */
export function clampMapTransform(
  transform: MapTransform,
  viewportWidth: number,
  viewportHeight: number,
  minScale: number = MAP_MIN_SCALE,
  maxScale: number = MAP_MAX_SCALE
): MapTransform {
  const scale = clampNumber(transform.scale, minScale, maxScale);
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);

  const minTx = w - w * scale;
  const minTy = h - h * scale;

  const tx = clampNumber(transform.tx, minTx, 0);
  const ty = clampNumber(transform.ty, minTy, 0);

  return {
    scale: Math.round(scale * 1000) / 1000,
    tx: Math.round(tx * 100) / 100,
    ty: Math.round(ty * 100) / 100,
  };
}

/**
 * Zoom to targetScale while keeping the content point under (anchorX, anchorY) stationary.
 */
export function zoomMapAtPoint(
  current: MapTransform,
  targetScale: number,
  anchorX: number,
  anchorY: number,
  viewportWidth: number,
  viewportHeight: number,
  minScale: number = MAP_MIN_SCALE,
  maxScale: number = MAP_MAX_SCALE
): MapTransform {
  const nextScale = clampNumber(targetScale, minScale, maxScale);
  const ratio = nextScale / Math.max(0.0001, current.scale);
  const nextTx = anchorX - (anchorX - current.tx) * ratio;
  const nextTy = anchorY - (anchorY - current.ty) * ratio;

  return clampMapTransform(
    { scale: nextScale, tx: nextTx, ty: nextTy },
    viewportWidth,
    viewportHeight,
    minScale,
    maxScale
  );
}

/**
 * Pan map by (dx, dy) in viewport pixels, clamped to map boundaries.
 */
export function panMapBy(
  current: MapTransform,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number
): MapTransform {
  return clampMapTransform(
    {
      scale: current.scale,
      tx: current.tx + dx,
      ty: current.ty + dy,
    },
    viewportWidth,
    viewportHeight
  );
}

/**
 * Compute new map transform from a two-finger pinch + drag gesture.
 */
export function applyPinchGesture(
  startTransform: MapTransform,
  p1Start: Point2D,
  p2Start: Point2D,
  p1Now: Point2D,
  p2Now: Point2D,
  viewportWidth: number,
  viewportHeight: number
): MapTransform {
  const startDist = Math.hypot(p2Start.x - p1Start.x, p2Start.y - p1Start.y);
  const nowDist = Math.hypot(p2Now.x - p1Now.x, p2Now.y - p1Now.y);
  if (startDist < 4) return startTransform;

  const startMidX = (p1Start.x + p2Start.x) / 2;
  const startMidY = (p1Start.y + p2Start.y) / 2;
  const nowMidX = (p1Now.x + p2Now.x) / 2;
  const nowMidY = (p1Now.y + p2Now.y) / 2;

  const scaleFactor = nowDist / startDist;
  const nextScale = clampNumber(startTransform.scale * scaleFactor, MAP_MIN_SCALE, MAP_MAX_SCALE);
  const effectiveRatio = nextScale / Math.max(0.0001, startTransform.scale);

  // Content point that started under startMid should now be under nowMid
  const nextTx = nowMidX - (startMidX - startTransform.tx) * effectiveRatio;
  const nextTy = nowMidY - (startMidY - startTransform.ty) * effectiveRatio;

  return clampMapTransform(
    { scale: nextScale, tx: nextTx, ty: nextTy },
    viewportWidth,
    viewportHeight
  );
}

/**
 * Convert viewport-pixel MapTransform into native SVG viewBox coordinates
 * so zooming stays 100% vector-sharp at any magnification on Retina mobile displays.
 */
export function computeMapViewBox(
  transform: MapTransform,
  viewportWidth: number,
  viewportHeight: number,
  baseWidth: number = 720,
  baseHeight: number = 550
): { x: number; y: number; width: number; height: number } {
  const scale = clampNumber(transform.scale, MAP_MIN_SCALE, MAP_MAX_SCALE);
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);

  const width = baseWidth / scale;
  const height = baseHeight / scale;
  const x = clampNumber((-transform.tx / vw) * width, 0, Math.max(0, baseWidth - width));
  const y = clampNumber((-transform.ty / vh) * height, 0, Math.max(0, baseHeight - height));

  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    width: Math.round(width * 100) / 100,
    height: Math.round(height * 100) / 100,
  };
}

