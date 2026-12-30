import { Image as RNImage } from 'react-native';
import type { SkCanvas, SkImage } from '@shopify/react-native-skia';
import type { Match } from '../core/sharedEngine';

type SkiaModule = typeof import('@shopify/react-native-skia');
type ExpoFileSystemModule = typeof import('expo-file-system');
type MediaLibraryModule = typeof import('expo-media-library');
type SharingModule = typeof import('expo-sharing');

function getSkiaModule(): SkiaModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@shopify/react-native-skia') as SkiaModule;
}

function getFileSystemModule(): ExpoFileSystemModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-file-system') as ExpoFileSystemModule;
}

function getMediaLibraryModule(): MediaLibraryModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-media-library') as MediaLibraryModule;
}

function getSharingModule(): SharingModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-sharing') as SharingModule;
}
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
const PRELOAD_IMAGE_CONCURRENCY = 4;
const ROLE_DISC_BG_ASSET = require('../../assets/role-disc-bg.webp');
const ROLE_DISC_MARBLE_ASSET = require('../../assets/role-disc-marble.webp');

interface RoleDiscSkiaAssets {
  vellum: SkImage | null;
  marble: SkImage | null;
}

type DisposableSkiaObject = { dispose?: () => void };

function safeDispose(obj: DisposableSkiaObject | null | undefined): void {
  try {
    obj?.dispose?.();
  } catch {
    // Ignore secondary disposal errors during cleanup
  }
}

function toSkiaFontWeight(
  skia: SkiaModule,
  weight?: 'normal' | 'semibold' | 'bold',
) {
  if (weight === 'bold') return skia.FontWeight.Bold;
  if (weight === 'semibold') return skia.FontWeight.SemiBold;
  return skia.FontWeight.Normal;
}

function toSkiaFontFamilies(
  family?: 'serif' | 'sans' | 'mono',
): string[] {
  if (family === 'serif') {
    return ['Noto Serif CJK SC', 'Songti SC', 'Georgia', 'serif'];
  }
  if (family === 'mono') {
    return ['Menlo', 'monospace'];
  }
  return ['PingFang SC', 'Noto Sans CJK SC', 'Roboto', 'sans-serif'];
}

function toSkiaTextAlign(
  skia: SkiaModule,
  align?: 'left' | 'center' | 'right',
) {
  if (align === 'center') return skia.TextAlign.Center;
  if (align === 'right') return skia.TextAlign.Right;
  return skia.TextAlign.Left;
}

const DATA_URI_BASE64_RE = /^data:[^;,]+(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/i;

function decodeDataUriToSkiaImage(
  skia: SkiaModule,
  uri: string,
): SkImage | null {
  const match = DATA_URI_BASE64_RE.exec(uri.trim());
  const base64Payload = match?.[1]?.replace(/\s+/g, '');
  if (!base64Payload) return null;
  let data: DisposableSkiaObject | null = null;
  try {
    const decoded = skia.Skia.Data.fromBase64(base64Payload);
    if (!decoded) return null;
    data = decoded as unknown as DisposableSkiaObject;
    return skia.Skia.Image.MakeImageFromEncoded(decoded);
  } catch {
    return null;
  } finally {
    safeDispose(data);
  }
}

async function loadSkiaImageWithTimeout(
  skia: SkiaModule,
  uri: string,
): Promise<SkImage | null> {
  const trimmed = uri.trim();
  if (!trimmed) return null;
  if (/^data:/i.test(trimmed)) {
    return decodeDataUriToSkiaImage(skia, trimmed);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let data: DisposableSkiaObject | null = null;
  try {
    const dataPromise = skia.Skia.Data.fromURI(trimmed).then(
      (resolved) => {
        if (timedOut) {
          safeDispose(resolved as unknown as DisposableSkiaObject | null);
          return null;
        }
        return resolved;
      },
      () => null,
    );
    const fetched = await Promise.race([
      dataPromise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, IMAGE_LOAD_TIMEOUT_MS);
      }),
    ]);
    if (!fetched) return null;
    data = fetched as unknown as DisposableSkiaObject;
    return skia.Skia.Image.MakeImageFromEncoded(fetched);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    safeDispose(data);
  }
}

async function preloadSkiaImages(
  skia: SkiaModule,
  commands: readonly LongImageDrawCommand[],
): Promise<Map<string, SkImage>> {
  const uniqueUris = new Set<string>();
  for (const cmd of commands) {
    if (cmd.kind === 'image' && cmd.uri) {
      uniqueUris.add(cmd.uri);
    }
  }
  const map = new Map<string, SkImage>();
  if (uniqueUris.size === 0) return map;

  const queue = Array.from(uniqueUris);
  let cursor = 0;
  const workerCount = Math.min(PRELOAD_IMAGE_CONCURRENCY, queue.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < queue.length) {
      const idx = cursor;
      cursor += 1;
      const uri = queue[idx];
      if (!uri) continue;
      const img = await loadSkiaImageWithTimeout(skia, uri);
      if (img) map.set(uri, img);
    }
  });
  await Promise.all(workers);
  return map;
}

function paintParagraphText(
  skia: SkiaModule,
  canvas: SkCanvas,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  color: string,
  options: {
    fontWeight?: 'normal' | 'semibold' | 'bold';
    fontFamily?: 'serif' | 'sans' | 'mono';
    tabularNums?: boolean;
    align?: 'left' | 'center' | 'right';
    layoutWidth: number;
    haloColor?: string;
  },
): void {
  const align = options.align ?? 'left';
  const builder = skia.Skia.ParagraphBuilder.Make({
    textAlign: toSkiaTextAlign(skia, align),
  });
  builder.pushStyle({
    color: skia.Skia.Color(color),
    fontSize,
    fontStyle: { weight: toSkiaFontWeight(skia, options.fontWeight) },
    fontFamilies: toSkiaFontFamilies(options.fontFamily),
    ...(options.tabularNums
      ? { fontFeatures: [{ name: 'tnum', value: 1 }] }
      : {}),
    ...(options.haloColor
      ? {
          shadows: [
            {
              color: skia.Skia.Color(options.haloColor),
              offset: { x: 0, y: 0 },
              blurRadius: 4,
            },
            {
              color: skia.Skia.Color(options.haloColor),
              offset: { x: 0, y: 0 },
              blurRadius: 2,
            },
          ],
        }
      : {}),
  });
  builder.addText(text);
  builder.pop();
  const paragraph = builder.build();
  paragraph.layout(Math.max(16, options.layoutWidth));

  const drawX =
    align === 'center'
      ? x - options.layoutWidth / 2
      : align === 'right'
        ? x - options.layoutWidth
        : x;
  paragraph.paint(canvas, drawX, y);
}

function drawPlanToSkiaCanvas(
  skia: SkiaModule,
  canvas: SkCanvas,
  plan: MobileLongImagePlan,
  images: ReadonlyMap<string, SkImage>,
  roleDiscAssets: RoleDiscSkiaAssets,
): void {
  const { ClipOp, FilterMode, MipmapMode, PaintStyle, Skia, StrokeCap, StrokeJoin, TextAlign } =
    skia;
  for (const cmd of plan.commands) {
    switch (cmd.kind) {
      case 'rect': {
        const rect = Skia.XYWHRect(cmd.x, cmd.y, cmd.width, cmd.height);
        if (cmd.fill) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Fill);
          paint.setColor(Skia.Color(cmd.fill));
          canvas.drawRect(rect, paint);
        }
        if (cmd.stroke) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Stroke);
          paint.setStrokeWidth(cmd.strokeWidth ?? 1);
          paint.setColor(Skia.Color(cmd.stroke));
          canvas.drawRect(rect, paint);
        }
        break;
      }
      case 'roundRect': {
        const rrect = Skia.RRectXY(
          Skia.XYWHRect(cmd.x, cmd.y, cmd.width, cmd.height),
          cmd.radius,
          cmd.radius,
        );
        if (cmd.fill) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Fill);
          paint.setColor(Skia.Color(cmd.fill));
          canvas.drawRRect(rrect, paint);
        }
        if (cmd.stroke) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Stroke);
          paint.setStrokeWidth(cmd.strokeWidth ?? 1);
          paint.setColor(Skia.Color(cmd.stroke));
          canvas.drawRRect(rrect, paint);
        }
        break;
      }
      case 'line': {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeWidth(cmd.strokeWidth);
        paint.setStrokeCap(StrokeCap.Round);
        paint.setColor(Skia.Color(cmd.stroke));
        if (cmd.dash && cmd.dash.length >= 2) {
          paint.setPathEffect(Skia.PathEffect.MakeDash([...cmd.dash], 0));
        }
        canvas.drawLine(cmd.x1, cmd.y1, cmd.x2, cmd.y2, paint);
        break;
      }
      case 'circle': {
        if (cmd.fill) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Fill);
          paint.setColor(Skia.Color(cmd.fill));
          canvas.drawCircle(cmd.cx, cmd.cy, cmd.r, paint);
        }
        const discSkImg =
          cmd.roleDisc === 'marble'
            ? roleDiscAssets.marble
            : cmd.roleDisc === 'vellum' || cmd.roleDisc === true
              ? roleDiscAssets.vellum
              : null;
        if (
          discSkImg &&
          discSkImg.width() > 0 &&
          discSkImg.height() > 0
        ) {
          canvas.save();
          const clipPath = Skia.Path.Make();
          clipPath.addCircle(cmd.cx, cmd.cy, cmd.r);
          canvas.clipPath(clipPath, ClipOp.Intersect, true);
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          canvas.drawImageRectOptions(
            discSkImg,
            Skia.XYWHRect(0, 0, discSkImg.width(), discSkImg.height()),
            Skia.XYWHRect(cmd.cx - cmd.r, cmd.cy - cmd.r, cmd.r * 2, cmd.r * 2),
            FilterMode.Linear,
            MipmapMode.None,
            paint,
          );
          canvas.restore();
        }
        if (cmd.stroke) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Stroke);
          paint.setStrokeWidth(cmd.strokeWidth ?? 1);
          paint.setColor(Skia.Color(cmd.stroke));
          canvas.drawCircle(cmd.cx, cmd.cy, cmd.r, paint);
        }
        break;
      }
      case 'diamond': {
        const path = Skia.Path.Make();
        path.moveTo(cmd.cx, cmd.cy - cmd.r);
        path.lineTo(cmd.cx + cmd.r, cmd.cy);
        path.lineTo(cmd.cx, cmd.cy + cmd.r);
        path.lineTo(cmd.cx - cmd.r, cmd.cy);
        path.close();

        if (cmd.fill) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Fill);
          paint.setColor(Skia.Color(cmd.fill));
          canvas.drawPath(path, paint);
        }
        if (cmd.stroke) {
          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          paint.setStyle(PaintStyle.Stroke);
          paint.setStrokeWidth(cmd.strokeWidth ?? 1);
          paint.setColor(Skia.Color(cmd.stroke));
          canvas.drawPath(path, paint);
        }
        break;
      }
      case 'svgPath': {
        const vb = cmd.viewBoxSize ?? 16;
        const scale = cmd.size / vb;
        canvas.save();
        canvas.translate(cmd.x, cmd.y);
        canvas.scale(scale, scale);

        for (const d of cmd.paths) {
          const path = Skia.Path.MakeFromSVGString(d);
          if (!path) continue;
          if (cmd.fill) {
            const fillPaint = Skia.Paint();
            fillPaint.setAntiAlias(true);
            fillPaint.setStyle(PaintStyle.Fill);
            fillPaint.setColor(Skia.Color(cmd.fill));
            canvas.drawPath(path, fillPaint);
          }
          if (cmd.stroke) {
            const strokePaint = Skia.Paint();
            strokePaint.setAntiAlias(true);
            strokePaint.setStyle(PaintStyle.Stroke);
            strokePaint.setStrokeWidth(cmd.strokeWidth ?? 1.4);
            strokePaint.setStrokeCap(StrokeCap.Round);
            strokePaint.setStrokeJoin(StrokeJoin.Round);
            strokePaint.setColor(Skia.Color(cmd.stroke));
            canvas.drawPath(path, strokePaint);
          }
        }
        canvas.restore();
        break;
      }
      case 'image': {
        const skImg = images.get(cmd.uri);
        if (skImg && skImg.width() > 0 && skImg.height() > 0) {
          canvas.save();
          if (cmd.circular) {
            const clipPath = Skia.Path.Make();
            clipPath.addCircle(
              cmd.x + cmd.width / 2,
              cmd.y + cmd.height / 2,
              Math.min(cmd.width, cmd.height) / 2,
            );
            canvas.clipPath(clipPath, ClipOp.Intersect, true);
          }

          const imgW = skImg.width();
          const imgH = skImg.height();
          const imgRatio = imgW / imgH;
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

          const paint = Skia.Paint();
          paint.setAntiAlias(true);
          if (typeof cmd.opacity === 'number') {
            paint.setAlphaf(cmd.opacity);
          }
          canvas.drawImageRectOptions(
            skImg,
            Skia.XYWHRect(0, 0, imgW, imgH),
            Skia.XYWHRect(drawX, drawY, drawW, drawH),
            FilterMode.Linear,
            MipmapMode.None,
            paint,
          );
          canvas.restore();
        } else {
          // Graceful monogram fallback inside the untinted carved disc
          const fontSize = Math.max(14, Math.round(cmd.height * 0.48));
          const isMarbleTheme = plan.theme === 'gothic-tarot';
          const activeDiscSkImg = isMarbleTheme
            ? roleDiscAssets.marble
            : roleDiscAssets.vellum;
          paintParagraphText(
            skia,
            canvas,
            cmd.fallbackText,
            cmd.x + cmd.width / 2,
            cmd.y + Math.max(0, (cmd.height - fontSize * 1.15) / 2),
            fontSize,
            cmd.fallbackColor,
            {
              fontWeight: 'bold',
              fontFamily: 'serif',
              align: 'center',
              layoutWidth: cmd.width,
              haloColor: activeDiscSkImg
                ? isMarbleTheme
                  ? 'rgba(255, 255, 255, 0.94)'
                  : 'rgba(244, 234, 213, 0.94)'
                : undefined,
            },
          );
        }
        break;
      }
      case 'text': {
        const layoutWidth = cmd.maxWidth ?? plan.width - 80;
        paintParagraphText(
          skia,
          canvas,
          cmd.text,
          cmd.x,
          cmd.y,
          cmd.fontSize,
          cmd.color,
          {
            fontWeight: cmd.fontWeight,
            fontFamily: cmd.fontFamily,
            tabularNums: cmd.tabularNums,
            align: cmd.align,
            layoutWidth,
          },
        );
        break;
      }
      case 'richTextLine': {
        const builder = Skia.ParagraphBuilder.Make({
          textAlign: TextAlign.Left,
        });
        for (const run of cmd.runs) {
          if (!run.text) continue;
          builder.pushStyle({
            color: Skia.Color(run.color),
            fontSize: cmd.fontSize,
            fontStyle: { weight: toSkiaFontWeight(skia, run.fontWeight) },
            fontFamilies: toSkiaFontFamilies(cmd.fontFamily),
          });
          builder.addText(run.text);
          builder.pop();
        }
        const paragraph = builder.build();
        paragraph.layout(Math.max(40, plan.width - cmd.x - 40));
        paragraph.paint(canvas, cmd.x, cmd.y);
        break;
      }
    }
  }
}

/**
 * Native (Android / iOS) offscreen Skia renderer writing PNG to `expo-file-system` cache.
 */
export async function renderMobileLongImage(
  match: Match,
  options: MobileLongImageOptions,
): Promise<RenderedLongImage> {
  const skia = getSkiaModule();
  const { File, Paths } = getFileSystemModule();
  const plan = buildMobileLongImagePlan(match, options);
  const surface =
    skia.Skia.Surface.MakeOffscreen(plan.width, plan.height) ??
    skia.Skia.Surface.Make(plan.width, plan.height);
  if (!surface) {
    throw new Error('无法创建 Skia 离屏画布，请稍后重试。');
  }

  let images: Map<string, SkImage> | null = null;
  let roleDiscVellumSkImg: SkImage | null = null;
  let roleDiscMarbleSkImg: SkImage | null = null;
  let snapshot: SkImage | null = null;
  let pngBytes: Uint8Array | null = null;

  try {
    const canvas = surface.getCanvas();
    const vellumDiscUri =
      RNImage.resolveAssetSource(ROLE_DISC_BG_ASSET)?.uri ?? '';
    const marbleDiscUri =
      RNImage.resolveAssetSource(ROLE_DISC_MARBLE_ASSET)?.uri ?? '';
    const [preloadedImages, vellumImg, marbleImg] = await Promise.all([
      preloadSkiaImages(skia, plan.commands),
      vellumDiscUri
        ? loadSkiaImageWithTimeout(skia, vellumDiscUri)
        : Promise.resolve(null),
      marbleDiscUri
        ? loadSkiaImageWithTimeout(skia, marbleDiscUri)
        : Promise.resolve(null),
    ]);
    images = preloadedImages;
    roleDiscVellumSkImg = vellumImg;
    roleDiscMarbleSkImg = marbleImg;
    drawPlanToSkiaCanvas(skia, canvas, plan, preloadedImages, {
      vellum: vellumImg,
      marble: marbleImg,
    });

    surface.flush();
    snapshot = surface.makeImageSnapshot();
    pngBytes = snapshot.encodeToBytes(skia.ImageFormat.PNG, 100);
    safeDispose(snapshot as unknown as DisposableSkiaObject | null);
    snapshot = null;
  } finally {
    safeDispose(snapshot as unknown as DisposableSkiaObject | null);
    safeDispose(roleDiscVellumSkImg as unknown as DisposableSkiaObject | null);
    safeDispose(roleDiscMarbleSkImg as unknown as DisposableSkiaObject | null);
    if (images) {
      for (const img of images.values()) {
        safeDispose(img as unknown as DisposableSkiaObject);
      }
      images.clear();
    }
    safeDispose(surface as unknown as DisposableSkiaObject);
  }

  if (!pngBytes || pngBytes.byteLength === 0) {
    throw new Error('长图 PNG 编码失败。');
  }

  const safeId =
    match.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'match';
  const fileName = `botc-folio-${safeId}-${options.theme}-${Date.now()}.png`;
  const targetFile = new File(Paths.cache, fileName);
  targetFile.create({ overwrite: true, intermediates: true });
  targetFile.write(pngBytes);

  return {
    uri: targetFile.uri,
    width: plan.width,
    height: plan.height,
    byteSize: pngBytes.byteLength,
  };
}

/** Save the rendered PNG file directly into the device photo gallery. */
export async function saveLongImageToLibrary(
  img: RenderedLongImage,
  _filename?: string,
): Promise<SaveLongImageResult> {
  try {
    const MediaLibrary = getMediaLibraryModule();
    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted) {
      const guidance =
        permission.canAskAgain === false
          ? '相册写入权限已被永久拒绝，请前往「系统设置 → 应用权限」手动开启后重试。'
          : '未获得系统相册写入权限，请在系统设置中授权后重试。';
      return {
        saved: false,
        method: 'permission-denied',
        message: guidance,
      };
    }
    await MediaLibrary.saveToLibraryAsync(img.uri);
    return {
      saved: true,
      method: 'media-library',
      message: '已保存至系统相册。',
    };
  } catch (err: unknown) {
    const detail = err instanceof Error && err.message ? err.message : '';
    return {
      saved: false,
      method: 'unsupported',
      message: detail
        ? `保存至系统相册失败：${detail}`
        : '保存至系统相册失败，请检查存储空间或系统权限后重试。',
    };
  }
}

/** Open the native system share sheet for the rendered PNG file. */
export async function shareLongImage(
  img: RenderedLongImage,
  title?: string,
): Promise<ShareLongImageResult> {
  try {
    const Sharing = getSharingModule();
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      return {
        shared: false,
        method: 'unavailable',
        message: '当前设备暂不支持系统分享面板。',
      };
    }

    await Sharing.shareAsync(img.uri, {
      mimeType: 'image/png',
      UTI: 'public.png',
      dialogTitle: title?.trim() || '转发复盘长图',
    });
    return {
      shared: true,
      method: 'native-share',
      message: '已调起系统分享。',
    };
  } catch (err: unknown) {
    const detail = err instanceof Error && err.message ? err.message : '';
    return {
      shared: false,
      method: 'unavailable',
      message: detail
        ? `调起系统分享失败：${detail}`
        : '调起系统分享失败，请稍后重试。',
    };
  }
}
