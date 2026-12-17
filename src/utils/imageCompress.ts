import { translate } from '../i18n';

export interface CompressedIconResult {
    dataUrl: string;
    originalBytes: number;
    outputBytes: number;
    width: number;
    height: number;
    compressed: boolean;
}

export interface CompressIconOptions {
    maxDimension?: number;
    maxRawBytes?: number;
    maxOutputChars?: number;
}

const DEFAULT_MAX_DIMENSION = 128;
const DEFAULT_MAX_RAW_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_OUTPUT_CHARS = 128 * 1024;
const SVG_KEEP_RAW_CHARS = 64 * 1024;
const ICO_KEEP_RAW_CHARS = 32 * 1024;
const RASTER_WEBP_SECOND_PASS_CHARS = 48 * 1024;

const ALLOWED_MIME_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/svg+xml',
    'image/x-icon',
    'image/vnd.microsoft.icon',
    'image/gif'
]);

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp|svg|ico|gif)$/i;

export function formatByteSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const estimateDataUrlBytes = (dataUrl: string): number => {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return dataUrl.length;
    const header = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    if (header.includes(';base64')) {
        const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
        return Math.max(0, Math.round(payload.length * 0.75) - padding);
    }
    return payload.length;
};

const readFileAsDataUrl = (file: File): Promise<string> => (
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
            } else {
                reject(new Error(translate('imageCompress.readFailed')));
            }
        };
        reader.onerror = () => reject(new Error(translate('imageCompress.readFailed')));
        reader.readAsDataURL(file);
    })
);

const loadImageFromFile = (file: File): Promise<{ img: HTMLImageElement; cleanup: () => void }> => (
    new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        const cleanup = () => URL.revokeObjectURL(objectUrl);

        img.onload = () => resolve({ img, cleanup });
        img.onerror = () => {
            cleanup();
            reject(new Error(translate('imageCompress.parseFailed')));
        };
        img.src = objectUrl;
    })
);

const renderScaledCanvasDataUrl = (
    img: HTMLImageElement,
    maxDimension: number
): { dataUrl: string; width: number; height: number; scaled: boolean } => {
    const naturalWidth = img.naturalWidth || img.width || maxDimension;
    const naturalHeight = img.naturalHeight || img.height || maxDimension;
    const maxSide = Math.max(naturalWidth, naturalHeight, 1);
    const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;

    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error(translate('imageCompress.canvasUnsupported'));
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const pngDataUrl = canvas.toDataURL('image/png');
    const webpHigh = canvas.toDataURL('image/webp', 0.85);
    const supportsWebp = webpHigh.startsWith('data:image/webp');

    let best = supportsWebp && webpHigh.length < pngDataUrl.length ? webpHigh : pngDataUrl;

    if (supportsWebp && best.length > RASTER_WEBP_SECOND_PASS_CHARS) {
        const webpMedium = canvas.toDataURL('image/webp', 0.72);
        if (webpMedium.startsWith('data:image/webp') && webpMedium.length < best.length) {
            best = webpMedium;
        }
    }

    return {
        dataUrl: best,
        width: targetWidth,
        height: targetHeight,
        scaled: scale < 1
    };
};

const isSvgFile = (file: File): boolean => (
    file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
);

const isIcoFile = (file: File): boolean => (
    file.type === 'image/x-icon'
    || file.type === 'image/vnd.microsoft.icon'
    || /\.ico$/i.test(file.name)
);

export async function compressIconFile(
    file: File,
    options: CompressIconOptions = {}
): Promise<CompressedIconResult> {
    const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
    const maxRawBytes = options.maxRawBytes ?? DEFAULT_MAX_RAW_BYTES;
    const maxOutputChars = options.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;

    const mimeAllowed = file.type ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase()) : false;
    const extAllowed = ALLOWED_EXTENSIONS.test(file.name || '');
    if (!mimeAllowed && !extAllowed) {
        throw new Error(translate('imageCompress.unsupportedFormat'));
    }

    if (file.size > maxRawBytes) {
        throw new Error(translate('imageCompress.tooLargeRaw', undefined, { size: formatByteSize(maxRawBytes) }));
    }

    if (isSvgFile(file)) {
        const rawDataUrl = await readFileAsDataUrl(file);
        if (rawDataUrl.length <= SVG_KEEP_RAW_CHARS) {
            return {
                dataUrl: rawDataUrl,
                originalBytes: file.size,
                outputBytes: estimateDataUrlBytes(rawDataUrl),
                width: maxDimension,
                height: maxDimension,
                compressed: false
            };
        }

        const { img, cleanup } = await loadImageFromFile(file);
        try {
            const rendered = renderScaledCanvasDataUrl(img, maxDimension);
            if (rendered.dataUrl.length > maxOutputChars) {
                throw new Error(translate('imageCompress.tooLargeAfter'));
            }
            return {
                dataUrl: rendered.dataUrl,
                originalBytes: file.size,
                outputBytes: estimateDataUrlBytes(rendered.dataUrl),
                width: rendered.width,
                height: rendered.height,
                compressed: true
            };
        } finally {
            cleanup();
        }
    }

    if (isIcoFile(file)) {
        const rawDataUrl = await readFileAsDataUrl(file);
        if (rawDataUrl.length <= ICO_KEEP_RAW_CHARS) {
            return {
                dataUrl: rawDataUrl,
                originalBytes: file.size,
                outputBytes: estimateDataUrlBytes(rawDataUrl),
                width: maxDimension,
                height: maxDimension,
                compressed: false
            };
        }

        try {
            const { img, cleanup } = await loadImageFromFile(file);
            try {
                const rendered = renderScaledCanvasDataUrl(img, maxDimension);
                const chosen = rendered.dataUrl.length < rawDataUrl.length ? rendered.dataUrl : rawDataUrl;
                if (chosen.length > maxOutputChars) {
                    throw new Error(translate('imageCompress.tooLargeAfter'));
                }
                return {
                    dataUrl: chosen,
                    originalBytes: file.size,
                    outputBytes: estimateDataUrlBytes(chosen),
                    width: rendered.width,
                    height: rendered.height,
                    compressed: chosen !== rawDataUrl
                };
            } finally {
                cleanup();
            }
        } catch (err) {
            if (rawDataUrl.length <= maxOutputChars) {
                return {
                    dataUrl: rawDataUrl,
                    originalBytes: file.size,
                    outputBytes: estimateDataUrlBytes(rawDataUrl),
                    width: maxDimension,
                    height: maxDimension,
                    compressed: false
                };
            }
            throw err instanceof Error ? err : new Error(translate('imageCompress.tooLargeAfter'));
        }
    }

    const { img, cleanup } = await loadImageFromFile(file);
    try {
        const rendered = renderScaledCanvasDataUrl(img, maxDimension);
        let finalDataUrl = rendered.dataUrl;
        let compressed = rendered.scaled;

        if (!rendered.scaled) {
            const rawDataUrl = await readFileAsDataUrl(file);
            if (rawDataUrl.length <= finalDataUrl.length) {
                finalDataUrl = rawDataUrl;
                compressed = false;
            } else {
                compressed = true;
            }
        }

        if (finalDataUrl.length > maxOutputChars) {
            throw new Error(translate('imageCompress.tooLargeAfter'));
        }

        return {
            dataUrl: finalDataUrl,
            originalBytes: file.size,
            outputBytes: estimateDataUrlBytes(finalDataUrl),
            width: rendered.width,
            height: rendered.height,
            compressed
        };
    } finally {
        cleanup();
    }
}
