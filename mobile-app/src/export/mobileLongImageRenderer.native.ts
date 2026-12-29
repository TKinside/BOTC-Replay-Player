import { Image as RNImage } from 'react-native';
import {
  ClipOp,
  FilterMode,
  FontWeight,
  ImageFormat,
  MipmapMode,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  TextAlign,
  type SkCanvas,
  type SkImage,
} from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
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
const ROLE_DISC_BG_ASSET = require('../../assets/role-disc-bg.webp');
const ROLE_DISC_MARBLE_ASSET = require('../../assets/role-disc-marble.webp');

interface RoleDiscSkiaAssets {
  vellum: SkImage | null;
  marble: SkImage | null;
}

function toSkiaFontWeight(
  weight?: 'normal' | 'semibold' | 'bold',
): FontWeight {
  if (weight === 'bold') return FontWeight.Bold;
  if (weight === 'semibold') return FontWeight.SemiBold;
  return FontWeight.Normal;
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

function toSkiaTextAlign(align?: 'left' | 'center' | 'right'): TextAlign {
  if (align === 'center') return TextAlign.Center;
  if (align === 'right') return TextAlign.Right;
  return TextAlign.Left;
}

async function loadSkiaImageWithTimeout(uri: string): Promise<SkImage | null> {
  if (!uri) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([
      Skia.Data.fromURI(uri),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), IMAGE_LOAD_TIMEOUT_MS);
      }),
    ]);
    if (!data) return null;
    return Skia.Image.MakeImageFromEncoded(data);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function preloadSkiaImages(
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

  const entries = await Promise.all(
    Array.from(uniqueUris).map(async (uri) => {
      const img = await loadSkiaImageWithTimeout(uri);
      return [uri, img] as const;
    }),
  );
  for (const [uri, img] of entries) {
    if (img) map.set(uri, img);
  }
  return map;
}

function paintParagraphText(
  canvas: SkCanvas,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  color: string,
  options: {
    fontWeight?: 'normal' | 'semibold' | 'bold';
    fontFamily?: 'serif' | 'sans' | 'mono';
    align?: 'left' | 'center' | 'right';
    layoutWidth: number;
    haloColor?: string;
  },
): void {
  const align = options.align ?? 'left';
  const builder = Skia.ParagraphBuilder.Make({
    textAlign: toSkiaTextAlign(align),
  });
  builder.pushStyle({
    color: Skia.Color(color),
    fontSize,
    fontStyle: { weight: toSkiaFontWeight(options.fontWeight) },
    fontFamilies: toSkiaFontFamilies(options.fontFamily),
    ...(options.haloColor
      ? {
          shadows: [
            {
              color: Skia.Color(options.haloColor),
              offset: { x: 0, y: 0 },
              blurRadius: 4,
            },
            {
              color: Skia.Color(options.haloColor),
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
  canvas: SkCanvas,
  plan: MobileLongImagePlan,
  images: ReadonlyMap<string, SkImage>,
  roleDiscAssets: RoleDiscSkiaAssets,
): void {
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
          canvas,
          cmd.text,
          cmd.x,
          cmd.y,
          cmd.fontSize,
          cmd.color,
          {
            fontWeight: cmd.fontWeight,
            fontFamily: cmd.fontFamily,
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
            fontStyle: { weight: toSkiaFontWeight(run.fontWeight) },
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
  const plan = buildMobileLongImagePlan(match, options);
  const surface =
    Skia.Surface.MakeOffscreen(plan.width, plan.height) ??
    Skia.Surface.Make(plan.width, plan.height);
  if (!surface) {
    throw new Error('无法创建 Skia 离屏画布，请稍后重试。');
  }

  const canvas = surface.getCanvas();
  const vellumDiscUri = RNImage.resolveAssetSource(ROLE_DISC_BG_ASSET)?.uri ?? '';
  const marbleDiscUri =
    RNImage.resolveAssetSource(ROLE_DISC_MARBLE_ASSET)?.uri ?? '';
  const [images, roleDiscVellumSkImg, roleDiscMarbleSkImg] = await Promise.all([
    preloadSkiaImages(plan.commands),
    vellumDiscUri
      ? loadSkiaImageWithTimeout(vellumDiscUri)
      : Promise.resolve(null),
    marbleDiscUri
      ? loadSkiaImageWithTimeout(marbleDiscUri)
      : Promise.resolve(null),
  ]);
  drawPlanToSkiaCanvas(canvas, plan, images, {
    vellum: roleDiscVellumSkImg,
    marble: roleDiscMarbleSkImg,
  });

  surface.flush();
  const snapshot = surface.makeImageSnapshot();
  const pngBytes = snapshot.encodeToBytes(ImageFormat.PNG, 100);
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
  const permission = await MediaLibrary.requestPermissionsAsync(true);
  if (!permission.granted) {
    return {
      saved: false,
      method: 'permission-denied',
      message: '未获得系统相册写入权限，请在系统设置中授权后重试。',
    };
  }
  await MediaLibrary.saveToLibraryAsync(img.uri);
  return {
    saved: true,
    method: 'media-library',
    message: '已保存至系统相册。',
  };
}

/** Open the native system share sheet for the rendered PNG file. */
export async function shareLongImage(
  img: RenderedLongImage,
  title?: string,
): Promise<ShareLongImageResult> {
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
}
