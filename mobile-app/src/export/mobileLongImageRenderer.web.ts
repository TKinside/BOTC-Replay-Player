import type { Match } from '../core/sharedEngine';
import {
  buildMobileLongImagePlan,
  type LongImageDrawCommand,
  type MobileLongImageOptions,
  type MobileLongImagePlan,
} from './mobileLongImageLayout';
import type {
  RenderedLongImage,
  SaveLongImageResult,
  ShareLongImageResult,
} from './mobileLongImageRenderer';

const IMAGE_LOAD_TIMEOUT_MS = 2500;

const ROLE_DISC_BG_ASSET: unknown = require('../../assets/role-disc-bg.webp');
const ROLE_DISC_MARBLE_ASSET: unknown = require('../../assets/role-disc-marble.webp');

interface RoleDiscCanvasAssets {
  vellum: HTMLImageElement | null;
  marble: HTMLImageElement | null;
}

function resolveBundledAssetUri(asset: unknown): string | null {
  if (typeof asset === 'string' && asset.trim().length > 0) {
    return asset.trim();
  }
  if (asset && typeof asset === 'object') {
    const record = asset as { uri?: unknown; default?: unknown };
    if (typeof record.uri === 'string' && record.uri.trim().length > 0) {
      return record.uri.trim();
    }
    if (record.default !== undefined) {
      return resolveBundledAssetUri(record.default);
    }
  }
  return null;
}

const FONT_STACKS: Record<'serif' | 'sans' | 'mono', string> = {
  serif: 'Georgia, "Noto Serif SC", "Songti SC", "STSong", serif',
  sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

function buildCanvasFont(
  fontSize: number,
  fontWeight?: 'normal' | 'semibold' | 'bold',
  fontFamily?: 'serif' | 'sans' | 'mono',
): string {
  const weight =
    fontWeight === 'bold' ? '700' : fontWeight === 'semibold' ? '600' : '400';
  const family = FONT_STACKS[fontFamily ?? 'sans'];
  return `${weight} ${fontSize}px ${family}`;
}

function drawRoundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function isCanvasSafeImageUri(uri: string): boolean {
  const trimmed = uri.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return true;
  }
  if (typeof window === 'undefined' || !window.location?.href) {
    return false;
  }
  try {
    const resolved = new URL(trimmed, window.location.href);
    return resolved.origin === window.location.origin;
  } catch {
    return false;
  }
}

function loadImageWithTimeout(uri: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || !isCanvasSafeImageUri(uri)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (img: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(img);
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      finish(null);
    }, IMAGE_LOAD_TIMEOUT_MS);

    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = uri;
  });
}

async function preloadPlanImages(
  commands: readonly LongImageDrawCommand[],
): Promise<Map<string, HTMLImageElement>> {
  const uniqueUris = new Set<string>();
  for (const cmd of commands) {
    if (cmd.kind === 'image' && cmd.uri) {
      uniqueUris.add(cmd.uri);
    }
  }
  const map = new Map<string, HTMLImageElement>();
  if (uniqueUris.size === 0) return map;

  const entries = await Promise.all(
    Array.from(uniqueUris).map(async (uri) => {
      const loaded = await loadImageWithTimeout(uri);
      return [uri, loaded] as const;
    }),
  );
  for (const [uri, img] of entries) {
    if (img) map.set(uri, img);
  }
  return map;
}

function drawPlanToCanvas(
  ctx: CanvasRenderingContext2D,
  plan: MobileLongImagePlan,
  images: ReadonlyMap<string, HTMLImageElement>,
  roleDiscAssets: RoleDiscCanvasAssets,
): void {
  ctx.textBaseline = 'top';

  for (const cmd of plan.commands) {
    switch (cmd.kind) {
      case 'rect': {
        if (cmd.fill) {
          ctx.fillStyle = cmd.fill;
          ctx.fillRect(cmd.x, cmd.y, cmd.width, cmd.height);
        }
        if (cmd.stroke) {
          ctx.strokeStyle = cmd.stroke;
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          ctx.strokeRect(cmd.x, cmd.y, cmd.width, cmd.height);
        }
        break;
      }
      case 'roundRect': {
        drawRoundRectPath(ctx, cmd.x, cmd.y, cmd.width, cmd.height, cmd.radius);
        if (cmd.fill) {
          ctx.fillStyle = cmd.fill;
          ctx.fill();
        }
        if (cmd.stroke) {
          ctx.strokeStyle = cmd.stroke;
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          ctx.stroke();
        }
        break;
      }
      case 'line': {
        ctx.save();
        ctx.beginPath();
        if (cmd.dash && cmd.dash.length > 0) {
          ctx.setLineDash([...cmd.dash]);
        }
        ctx.strokeStyle = cmd.stroke;
        ctx.lineWidth = cmd.strokeWidth;
        ctx.lineCap = 'round';
        ctx.moveTo(cmd.x1, cmd.y1);
        ctx.lineTo(cmd.x2, cmd.y2);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'circle': {
        ctx.beginPath();
        ctx.arc(cmd.cx, cmd.cy, cmd.r, 0, Math.PI * 2);
        ctx.closePath();
        if (cmd.fill) {
          ctx.fillStyle = cmd.fill;
          ctx.fill();
        }
        const discImg =
          cmd.roleDisc === 'marble'
            ? roleDiscAssets.marble
            : cmd.roleDisc === 'vellum' || cmd.roleDisc === true
              ? roleDiscAssets.vellum
              : null;
        if (
          discImg &&
          discImg.naturalWidth > 0 &&
          discImg.naturalHeight > 0
        ) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cmd.cx, cmd.cy, cmd.r, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(
            discImg,
            cmd.cx - cmd.r,
            cmd.cy - cmd.r,
            cmd.r * 2,
            cmd.r * 2,
          );
          ctx.restore();
        }
        if (cmd.stroke) {
          ctx.beginPath();
          ctx.arc(cmd.cx, cmd.cy, cmd.r, 0, Math.PI * 2);
          ctx.closePath();
          ctx.strokeStyle = cmd.stroke;
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          ctx.stroke();
        }
        break;
      }
      case 'diamond': {
        ctx.beginPath();
        ctx.moveTo(cmd.cx, cmd.cy - cmd.r);
        ctx.lineTo(cmd.cx + cmd.r, cmd.cy);
        ctx.lineTo(cmd.cx, cmd.cy + cmd.r);
        ctx.lineTo(cmd.cx - cmd.r, cmd.cy);
        ctx.closePath();
        if (cmd.fill) {
          ctx.fillStyle = cmd.fill;
          ctx.fill();
        }
        if (cmd.stroke) {
          ctx.strokeStyle = cmd.stroke;
          ctx.lineWidth = cmd.strokeWidth ?? 1;
          ctx.stroke();
        }
        break;
      }
      case 'svgPath': {
        const vb = cmd.viewBoxSize ?? 16;
        const scale = cmd.size / vb;
        ctx.save();
        ctx.translate(cmd.x, cmd.y);
        ctx.scale(scale, scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = cmd.strokeWidth ?? 1.4;
        for (const d of cmd.paths) {
          if (typeof Path2D !== 'undefined') {
            const p = new Path2D(d);
            if (cmd.fill) {
              ctx.fillStyle = cmd.fill;
              ctx.fill(p);
            }
            if (cmd.stroke) {
              ctx.strokeStyle = cmd.stroke;
              ctx.stroke(p);
            }
          }
        }
        ctx.restore();
        break;
      }
      case 'image': {
        const loaded = images.get(cmd.uri);
        if (loaded && loaded.naturalWidth > 0 && loaded.naturalHeight > 0) {
          ctx.save();
          if (typeof cmd.opacity === 'number') {
            ctx.globalAlpha = cmd.opacity;
          }
          if (cmd.circular) {
            ctx.beginPath();
            ctx.arc(
              cmd.x + cmd.width / 2,
              cmd.y + cmd.height / 2,
              Math.min(cmd.width, cmd.height) / 2,
              0,
              Math.PI * 2,
            );
            ctx.clip();
          }
          // Aspect-fit contain inside destination box
          const imgRatio = loaded.naturalWidth / loaded.naturalHeight;
          const boxRatio = cmd.width / cmd.height;
          let drawW = cmd.width;
          let drawH = cmd.height;
          let drawX = cmd.x;
          let drawY = cmd.y;
          if (imgRatio > boxRatio) {
            drawH = cmd.width / imgRatio;
            drawY = cmd.y + (cmd.height - drawH) / 2;
          } else {
            drawW = cmd.height * imgRatio;
            drawX = cmd.x + (cmd.width - drawW) / 2;
          }
          ctx.drawImage(loaded, drawX, drawY, drawW, drawH);
          ctx.restore();
        } else {
          // Graceful fallback: centered faction-colored monogram on ornate disc
          ctx.save();
          if (typeof cmd.opacity === 'number') {
            ctx.globalAlpha = cmd.opacity;
          }
          const fontSize = Math.max(14, Math.round(cmd.height * 0.48));
          const centerX = cmd.x + cmd.width / 2;
          const centerY = cmd.y + cmd.height / 2 + 1;
          ctx.font = buildCanvasFont(fontSize, 'bold', 'serif');
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const isMarbleTheme = plan.theme === 'gothic-tarot';
          const activeDiscImg = isMarbleTheme
            ? roleDiscAssets.marble
            : roleDiscAssets.vellum;
          if (activeDiscImg) {
            ctx.lineJoin = 'round';
            ctx.lineWidth = 4;
            ctx.strokeStyle = isMarbleTheme
              ? 'rgba(255, 255, 255, 0.94)'
              : 'rgba(244, 234, 213, 0.94)';
            ctx.strokeText(cmd.fallbackText, centerX, centerY);
          }
          ctx.fillStyle = cmd.fallbackColor;
          ctx.fillText(cmd.fallbackText, centerX, centerY);
          ctx.restore();
        }
        break;
      }
      case 'text': {
        ctx.save();
        ctx.font = buildCanvasFont(cmd.fontSize, cmd.fontWeight, cmd.fontFamily);
        ctx.fillStyle = cmd.color;
        ctx.textAlign = cmd.align ?? 'left';
        ctx.textBaseline = 'top';
        if (typeof cmd.maxWidth === 'number') {
          ctx.fillText(cmd.text, cmd.x, cmd.y, cmd.maxWidth);
        } else {
          ctx.fillText(cmd.text, cmd.x, cmd.y);
        }
        ctx.restore();
        break;
      }
      case 'richTextLine': {
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        let cursorX = cmd.x;
        for (const run of cmd.runs) {
          if (!run.text) continue;
          ctx.font = buildCanvasFont(cmd.fontSize, run.fontWeight, cmd.fontFamily);
          ctx.fillStyle = run.color;
          ctx.fillText(run.text, cursorX, cmd.y);
          cursorX += ctx.measureText(run.text).width;
        }
        ctx.restore();
        break;
      }
    }
  }
}

function estimateBase64ByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function sanitizeFilename(raw?: string): string {
  const base = (raw ?? '说书人手札-复盘长图')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\.png$/i, '');
  return `${base || '说书人手札-复盘长图'}.png`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, payload] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] ?? 'image/png';
  const binary = atob(payload ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Web renderer: draws declarative vector commands onto an offscreen HTMLCanvasElement
 * and returns a PNG dataUrl. Zero Skia WASM imports.
 */
export async function renderMobileLongImage(
  match: Match,
  options: MobileLongImageOptions,
): Promise<RenderedLongImage> {
  const plan = buildMobileLongImagePlan(match, options);
  if (typeof document === 'undefined') {
    throw new Error('当前环境缺少 Canvas 渲染上下文，无法生成长图。');
  }

  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法获取 Canvas 2D 绘图上下文。');
  }

  const roleDiscVellumUri = resolveBundledAssetUri(ROLE_DISC_BG_ASSET);
  const roleDiscMarbleUri = resolveBundledAssetUri(ROLE_DISC_MARBLE_ASSET);
  const [loadedImages, roleDiscVellumImg, roleDiscMarbleImg] = await Promise.all([
    preloadPlanImages(plan.commands),
    roleDiscVellumUri
      ? loadImageWithTimeout(roleDiscVellumUri)
      : Promise.resolve(null),
    roleDiscMarbleUri
      ? loadImageWithTimeout(roleDiscMarbleUri)
      : Promise.resolve(null),
  ]);
  drawPlanToCanvas(ctx, plan, loadedImages, {
    vellum: roleDiscVellumImg,
    marble: roleDiscMarbleImg,
  });

  // Yield a frame before synchronous PNG encoding so loading UI paints smoothly.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

  let dataUrl: string;
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch {
    // If an external image tainted the canvas despite crossOrigin='anonymous',
    // re-render cleanly with monogram fallbacks so export never fails.
    ctx.clearRect(0, 0, plan.width, plan.height);
    drawPlanToCanvas(ctx, plan, new Map(), { vellum: null, marble: null });
    dataUrl = canvas.toDataURL('image/png');
  }

  return {
    uri: dataUrl,
    dataUrl,
    width: plan.width,
    height: plan.height,
    byteSize: estimateBase64ByteSize(dataUrl),
  };
}

/** Trigger browser PNG download on Web. */
export async function saveLongImageToLibrary(
  img: RenderedLongImage,
  filename?: string,
): Promise<SaveLongImageResult> {
  if (typeof document === 'undefined') {
    return {
      saved: false,
      method: 'unsupported',
      message: '当前环境不支持浏览器下载。',
    };
  }

  const safeName = sanitizeFilename(filename);
  const href = img.dataUrl ?? img.uri;
  const link = document.createElement('a');
  link.href = href;
  link.download = safeName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return {
    saved: true,
    method: 'download',
    message: `已开始下载「${safeName}」。`,
  };
}

/** Share via Web Share API when supported, gracefully falling back to PNG download. */
export async function shareLongImage(
  img: RenderedLongImage,
  title?: string,
): Promise<ShareLongImageResult> {
  const shareTitle = title?.trim() || '说书人手札 · 复盘长图';
  const safeName = sanitizeFilename(shareTitle);

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined' &&
    (img.dataUrl ?? img.uri).startsWith('data:')
  ) {
    try {
      const blob = dataUrlToBlob(img.dataUrl ?? img.uri);
      const file = new File([blob], safeName, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function'
          ? navigator.canShare({ files: [file] })
          : false;

      if (canShareFiles) {
        await navigator.share({
          title: shareTitle,
          files: [file],
        });
        return {
          shared: true,
          method: 'web-share',
          message: '已调起系统分享面板。',
        };
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return {
          shared: false,
          method: 'cancelled',
          message: '已取消分享。',
        };
      }
      // Fall through to browser download on share failure.
    }
  }

  const saved = await saveLongImageToLibrary(img, safeName);
  return {
    shared: saved.saved,
    method: 'download-fallback',
    message: saved.saved
      ? '当前浏览器不支持直接转发图片，已改为下载 PNG。'
      : saved.message,
  };
}
