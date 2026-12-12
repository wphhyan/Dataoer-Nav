export type DarkIconTreatment = 'normal' | 'invert' | 'light-plate';

const ICON_SAMPLE_SIZE = 24;
const MAX_DETECTION_CACHE_SIZE = 500;
const detectionCache = new Map<string, DarkIconTreatment>();

let sharedCanvas: HTMLCanvasElement | null = null;
let sharedCtx: CanvasRenderingContext2D | null = null;

/**
 * 分析 RGBA 像素数据，识别纯黑单色透明图或极深透明图在暗色模式下的适配方式。
 */
export function analyzeIconPixels(rgba: Uint8ClampedArray): DarkIconTreatment {
  const totalPixels = Math.floor(rgba.length / 4);
  if (totalPixels === 0) return 'normal';

  let visibleCount = 0;
  let darkCount = 0;
  let lowChromaCount = 0;
  let sumLuminance = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const offset = i * 4;
    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    const a = rgba[offset + 3];

    if (a < 48) continue;

    visibleCount += 1;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumLuminance += luminance;
    if (luminance < 72) {
      darkCount += 1;
    }

    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < 45) {
      lowChromaCount += 1;
    }
  }

  const visibleRatio = visibleCount / totalPixels;
  if (visibleCount === 0 || visibleRatio < 0.05) {
    return 'normal';
  }

  const transparentRatio = (totalPixels - visibleCount) / totalPixels;
  const darkRatio = darkCount / visibleCount;
  const lowChromaRatio = lowChromaCount / visibleCount;
  const avgLuminance = sumLuminance / visibleCount;

  if (darkRatio >= 0.85 && avgLuminance < 68 && lowChromaRatio >= 0.9) {
    return 'invert';
  }

  if (darkRatio >= 0.85 && avgLuminance < 58 && transparentRatio >= 0.12) {
    return 'light-plate';
  }

  return 'normal';
}

function getSamplingContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = ICON_SAMPLE_SIZE;
    sharedCanvas.height = ICON_SAMPLE_SIZE;
    sharedCtx = sharedCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedCtx;
}

/**
 * 基于 Canvas 轻采样检测已加载图标的暗色适配策略（跨域 tainted 图片静默降级为 normal）。
 */
export function detectImageDarkTreatment(img: HTMLImageElement, cacheKey: string): DarkIconTreatment {
  if (!cacheKey) return 'normal';
  const cached = detectionCache.get(cacheKey);
  if (cached) return cached;

  let result: DarkIconTreatment = 'normal';
  try {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const ctx = getSamplingContext();
      if (ctx) {
        ctx.clearRect(0, 0, ICON_SAMPLE_SIZE, ICON_SAMPLE_SIZE);
        ctx.drawImage(img, 0, 0, ICON_SAMPLE_SIZE, ICON_SAMPLE_SIZE);
        const imageData = ctx.getImageData(0, 0, ICON_SAMPLE_SIZE, ICON_SAMPLE_SIZE);
        result = analyzeIconPixels(imageData.data);
      }
    }
  } catch {
    result = 'normal';
  }

  if (detectionCache.size >= MAX_DETECTION_CACHE_SIZE) {
    const oldestKey = detectionCache.keys().next().value;
    if (oldestKey !== undefined) {
      detectionCache.delete(oldestKey);
    }
  }
  detectionCache.set(cacheKey, result);
  return result;
}

export function getCachedDarkTreatment(cacheKey: string): DarkIconTreatment | undefined {
  if (!cacheKey) return undefined;
  return detectionCache.get(cacheKey);
}

interface IdleDeadlineLike {
  timeRemaining: () => number;
}

interface QueuedDetection {
  img: HTMLImageElement;
  cacheKey: string;
  onResult: (treatment: DarkIconTreatment) => void;
  cancelled: boolean;
}

const MAX_IDLE_BATCH = 4;
const NOOP = () => {};
const detectionQueue: QueuedDetection[] = [];
let flushScheduled = false;

function scheduleFlush(): void {
  if (flushScheduled || detectionQueue.length === 0) return;
  flushScheduled = true;

  const winRic = typeof window !== 'undefined'
    ? (window as Window & { requestIdleCallback?: (cb: (deadline: IdleDeadlineLike) => void, opts?: { timeout: number }) => number }).requestIdleCallback
    : undefined;
  const globalRic = (globalThis as { requestIdleCallback?: (cb: (deadline: IdleDeadlineLike) => void, opts?: { timeout: number }) => number }).requestIdleCallback;

  if (typeof winRic === 'function') {
    winRic.call(window, flushDetectionQueue, { timeout: 1500 });
  } else if (typeof globalRic === 'function') {
    globalRic.call(globalThis, flushDetectionQueue, { timeout: 1500 });
  } else {
    setTimeout(() => flushDetectionQueue(), 80);
  }
}

function flushDetectionQueue(deadline?: IdleDeadlineLike): void {
  flushScheduled = false;
  let processed = 0;

  while (detectionQueue.length > 0 && processed < MAX_IDLE_BATCH) {
    if (deadline && processed > 0 && deadline.timeRemaining() < 4) {
      break;
    }
    const item = detectionQueue.shift();
    if (!item || item.cancelled) continue;
    processed += 1;
    const result = detectImageDarkTreatment(item.img, item.cacheKey);
    if (!item.cancelled) {
      item.onResult(result);
    }
  }

  if (detectionQueue.length > 0) {
    scheduleFlush();
  }
}

/**
 * 将暗色像素采样检测推迟到浏览器空闲时段分批执行，避免阻塞滚动帧。
 */
export function scheduleDarkIconDetection(
  img: HTMLImageElement,
  cacheKey: string,
  onResult: (treatment: DarkIconTreatment) => void
): () => void {
  if (!cacheKey) return NOOP;
  const cached = detectionCache.get(cacheKey);
  if (cached !== undefined) {
    onResult(cached);
    return NOOP;
  }

  const entry: QueuedDetection = {
    img,
    cacheKey,
    onResult,
    cancelled: false,
  };
  detectionQueue.push(entry);
  scheduleFlush();

  return () => {
    entry.cancelled = true;
  };
}
