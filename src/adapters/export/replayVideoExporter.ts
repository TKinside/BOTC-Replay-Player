import type { Match, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  buildReplayTimeline,
  buildReplayVideoSchedule,
  type ReplayTimeline,
  type ReplayVideoExportConfig,
  type ReplayVideoFormat,
  type ReplayVideoSchedule,
} from '@/lib/replayPlayback'
import { localizeScriptLogoUrl } from '@/lib/roleLocalization'
import {
  collectRoleImageCandidates,
  fetchCanvasSafeLogoBlob,
  fetchCanvasSafeRoleIconBlob,
  isSameOriginOrData,
  normalizeExportImageUrl,
} from './longImageExporter'
import {
  buildReplayVideoFilename,
  getReplayVideoMetrics,
  renderReplayVideoFrame,
  type ReplayVideoAssets,
  type ReplayVideoMetrics,
} from './replayVideoCanvas'
import { ensureSignatureFontsLoaded } from './signatureFont'

export interface ReplayVideoExportProgress {
  phase: 'loading-assets' | 'encoding' | 'finalizing'
  currentFrame: number
  totalFrames: number
  ratio: number
  label: string
}

export interface ReplayVideoExportResult {
  blob: Blob
  format: ReplayVideoFormat
  mimeType: string
  filename: string
  width: number
  height: number
  durationMs: number
  totalFrames: number
  encoder: 'webcodecs-mp4' | 'mediarecorder-webm'
}

export interface ReplayVideoExportOptions {
  signal?: AbortSignal
  onProgress?: (progress: ReplayVideoExportProgress) => void
  encoderAdapter?: ReplayVideoEncoderAdapter
}

export interface ReplayVideoEncoderContext {
  match: Match
  timeline: ReplayTimeline
  schedule: ReplayVideoSchedule
  metrics: ReplayVideoMetrics
  config: ReplayVideoExportConfig
  assets: ReplayVideoAssets
  locale: AppLocale
  signal?: AbortSignal
  onProgress?: (progress: ReplayVideoExportProgress) => void
}

/**
 * Extension seam allowing future encoders (e.g. GIF or hardware WASM codecs)
 * to plug into `exportReplayVideo` without changing UI or timeline derivation.
 */
export interface ReplayVideoEncoderAdapter {
  id: string
  isSupported(metrics: ReplayVideoMetrics, fps: number): Promise<boolean>
  encodeFrames(ctx: ReplayVideoEncoderContext): Promise<ReplayVideoExportResult>
}

interface LoadedVideoAssetBundle {
  assets: ReplayVideoAssets
  objectUrls: string[]
}

const H264_CODEC_CANDIDATES = [
  'avc1.64002a',
  'avc1.640028',
  'avc1.4d0028',
  'avc1.42001f',
] as const

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
}

async function decodeImageFromUrl(
  url: string,
  signal?: AbortSignal,
): Promise<HTMLImageElement | null> {
  if (!url || signal?.aborted || typeof Image === 'undefined') return null
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image()
    let settled = false
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    const onAbort = () => finish(null)
    signal?.addEventListener('abort', onAbort, { once: true })
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = url
  })
}

async function loadImageViaSafeCandidates(
  candidates: readonly string[],
  fetchBlob: (url: string, signal?: AbortSignal) => Promise<Blob | null>,
  objectUrls: string[],
  signal?: AbortSignal,
): Promise<HTMLImageElement | null> {
  for (const raw of candidates) {
    if (signal?.aborted) return null
    const url = normalizeExportImageUrl(raw)
    if (!url) continue
    if (isSameOriginOrData(url)) {
      const localImg = await decodeImageFromUrl(url, signal)
      if (localImg) return localImg
      continue
    }
    const blob = await fetchBlob(url, signal)
    if (blob && blob.size > 0) {
      const objUrl = URL.createObjectURL(blob)
      objectUrls.push(objUrl)
      const img = await decodeImageFromUrl(objUrl, signal)
      if (img) return img
    }
  }
  return null
}

function collectUsedRoleIdsForVideo(match: Match, timeline: ReplayTimeline): Set<string> {
  const ids = new Set<string>()
  for (const rid of timeline.demonBluffRoleIds) {
    if (rid) ids.add(rid)
  }
  for (const frame of timeline.frames) {
    for (const p of frame.playersAfter) {
      if (p.roleId) ids.add(p.roleId)
      if (p.cognitiveOverrideRoleId) ids.add(p.cognitiveOverrideRoleId)
    }
  }
  if (ids.size === 0) {
    for (const p of match.players) {
      if (p.roleId) ids.add(p.roleId)
      if (p.cognitiveOverrideRoleId) ids.add(p.cognitiveOverrideRoleId)
    }
  }
  return ids
}

async function loadReplayVideoAssets(
  match: Match,
  timeline: ReplayTimeline,
  config: ReplayVideoExportConfig,
  locale: AppLocale,
  signal?: AbortSignal,
): Promise<LoadedVideoAssetBundle> {
  const objectUrls: string[] = []
  const base = import.meta.env.BASE_URL || '/'

  const [roleDiscBg, overrideDiscBg] = await Promise.all([
    decodeImageFromUrl(`${base}icons/role-disc-bg.webp?v=edged`, signal),
    decodeImageFromUrl(`${base}icons/override-disc-bg.webp?v=v1`, signal),
  ])

  const logoUrl = localizeScriptLogoUrl(match.script, locale)
  const logoImg = logoUrl
    ? await loadImageViaSafeCandidates(
        [logoUrl],
        fetchCanvasSafeLogoBlob,
        objectUrls,
        signal,
      )
    : null

  const signature = (config.storytellerSignature ?? '').trim()
  if (signature) {
    await ensureSignatureFontsLoaded(signature, 2500)
  }

  const roleIcons = new Map<string, CanvasImageSource>()
  if (config.perspective === 'omniscient') {
    const usedIds = collectUsedRoleIdsForVideo(match, timeline)
    const rolesToFetch: RoleDef[] = match.script.roles.filter((r) =>
      usedIds.has(r.id),
    )

    const concurrency = 6
    let cursor = 0
    const worker = async () => {
      while (cursor < rolesToFetch.length && !signal?.aborted) {
        const role = rolesToFetch[cursor]!
        cursor += 1
        const candidates = collectRoleImageCandidates(role)
        const img = await loadImageViaSafeCandidates(
          candidates,
          (url, sig) => fetchCanvasSafeRoleIconBlob(url, { signal: sig }),
          objectUrls,
          signal,
        )
        if (img) {
          roleIcons.set(role.id, img)
        }
      }
    }
    await Promise.all(
      Array.from(
        { length: Math.min(concurrency, Math.max(1, rolesToFetch.length)) },
        () => worker(),
      ),
    )
  }

  return {
    assets: {
      roleDiscBg,
      overrideDiscBg,
      logoImg,
      roleIcons,
    },
    objectUrls,
  }
}

async function resolveSupportedH264Config(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof VideoEncoder.isConfigSupported !== 'function'
  ) {
    return null
  }
  const bitrate =
    fps >= 50
      ? 4_200_000
      : width * height >= 900_000
        ? 3_200_000
        : 2_600_000
  for (const codec of H264_CODEC_CANDIDATES) {
    try {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      }
      const support = await VideoEncoder.isConfigSupported(candidate)
      if (support.supported) {
        return support.config ?? candidate
      }
    } catch {
      // probe next profile
    }
  }
  return null
}

function waitNextTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function createEncodingCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Failed to acquire Canvas 2D context for video export')
  }
  return { canvas, ctx }
}

function formatProgressLabel(
  phase: ReplayVideoExportProgress['phase'],
  currentFrame: number,
  totalFrames: number,
  locale: AppLocale,
): string {
  if (phase === 'loading-assets') {
    return locale === 'en' ? 'Preparing assets…' : '正在加载资源…'
  }
  if (phase === 'finalizing') {
    return locale === 'en' ? 'Muxing MP4…' : '正在封装视频…'
  }
  const pct =
    totalFrames > 0 ? Math.min(100, Math.round((currentFrame / totalFrames) * 100)) : 0
  return locale === 'en'
    ? `Encoding ${pct}% (${currentFrame}/${totalFrames})`
    : `编码中 ${pct}% (${currentFrame}/${totalFrames})`
}

export const webCodecsMp4Adapter: ReplayVideoEncoderAdapter = {
  id: 'webcodecs-mp4',
  async isSupported(metrics, fps) {
    const cfg = await resolveSupportedH264Config(metrics.width, metrics.height, fps)
    return cfg !== null
  },
  async encodeFrames({
    match,
    timeline,
    schedule,
    metrics,
    config,
    assets,
    locale,
    signal,
    onProgress,
  }) {
    const fps = schedule.fps
    const encoderConfig = await resolveSupportedH264Config(
      metrics.width,
      metrics.height,
      fps,
    )
    if (!encoderConfig) {
      throw new Error('WebCodecs H.264 VideoEncoder is not supported')
    }

    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer')
    const target = new ArrayBufferTarget()
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: metrics.width,
        height: metrics.height,
        frameRate: fps,
      },
      fastStart: 'in-memory',
    })

    let encodeError: unknown = null
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        muxer.addVideoChunk(chunk, meta)
      },
      error(err) {
        encodeError = err
      },
    })
    encoder.configure(encoderConfig)

    const { canvas, ctx } = createEncodingCanvas(metrics.width, metrics.height)
    const frameDurationUs = Math.round(1_000_000 / fps)

    try {
      for (let i = 0; i < schedule.totalFrames; i += 1) {
        throwIfAborted(signal)
        if (encodeError) throw encodeError

        const timeMs = (i / fps) * 1000
        renderReplayVideoFrame(ctx, {
          match,
          timeline,
          schedule,
          timeMs,
          config,
          assets,
          metrics,
        })

        const timestampUs = i * frameDurationUs
        const videoFrame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        })
        try {
          encoder.encode(videoFrame, {
            keyFrame: i % (fps * 2) === 0,
          })
        } finally {
          videoFrame.close()
        }

        if (i % 4 === 0 || i === schedule.totalFrames - 1) {
          onProgress?.({
            phase: 'encoding',
            currentFrame: i + 1,
            totalFrames: schedule.totalFrames,
            ratio: (i + 1) / schedule.totalFrames,
            label: formatProgressLabel(
              'encoding',
              i + 1,
              schedule.totalFrames,
              locale,
            ),
          })
        }

        // Backpressure control & cooperative UI thread yield
        while (encoder.encodeQueueSize > 8) {
          throwIfAborted(signal)
          if (encodeError) throw encodeError
          await waitNextTick()
        }
        if (i % 8 === 7) {
          await waitNextTick()
        }
      }

      throwIfAborted(signal)
      onProgress?.({
        phase: 'finalizing',
        currentFrame: schedule.totalFrames,
        totalFrames: schedule.totalFrames,
        ratio: 1,
        label: formatProgressLabel(
          'finalizing',
          schedule.totalFrames,
          schedule.totalFrames,
          locale,
        ),
      })

      await encoder.flush()
      if (encodeError) throw encodeError
      muxer.finalize()

      const blob = new Blob([target.buffer], { type: 'video/mp4' })
      return {
        blob,
        format: 'mp4',
        mimeType: 'video/mp4',
        filename: buildReplayVideoFilename(match, config, 'mp4', locale),
        width: metrics.width,
        height: metrics.height,
        durationMs: schedule.totalDurationMs,
        totalFrames: schedule.totalFrames,
        encoder: 'webcodecs-mp4',
      }
    } finally {
      try {
        if (encoder.state !== 'closed') {
          encoder.close()
        }
      } catch {
        // ignore close error on teardown
      }
    }
  },
}

function pickSupportedWebmMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  if (typeof MediaRecorder.isTypeSupported !== 'function') return 'video/webm'
  for (const mime of WEBM_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime
  }
  return null
}

export const mediaRecorderWebmAdapter: ReplayVideoEncoderAdapter = {
  id: 'mediarecorder-webm',
  async isSupported() {
    if (typeof HTMLCanvasElement === 'undefined') return false
    const hasCapture =
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    return hasCapture && pickSupportedWebmMime() !== null
  },
  async encodeFrames({
    match,
    timeline,
    schedule,
    metrics,
    config,
    assets,
    locale,
    signal,
    onProgress,
  }) {
    const mimeType = pickSupportedWebmMime()
    if (!mimeType) {
      throw new Error('MediaRecorder WebM fallback is not supported in this browser')
    }

    const { canvas, ctx } = createEncodingCanvas(metrics.width, metrics.height)
    const fps = Math.min(schedule.fps, 30)
    const effectiveTotalFrames = Math.max(
      1,
      Math.ceil((schedule.totalDurationMs / 1000) * fps),
    )
    const stream = canvas.captureStream(fps)
    const chunks: BlobPart[] = []
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_000_000,
    })

    const stoppedPromise = new Promise<void>((resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data)
      }
      recorder.onstop = () => resolve()
      recorder.onerror = () =>
        reject(new Error('MediaRecorder encountered an error'))
    })

    recorder.start(250)
    const frameIntervalMs = 1000 / fps

    try {
      for (let i = 0; i < effectiveTotalFrames; i += 1) {
        throwIfAborted(signal)
        const timeMs = i * frameIntervalMs
        renderReplayVideoFrame(ctx, {
          match,
          timeline,
          schedule,
          timeMs,
          config,
          assets,
          metrics,
        })
        if (i % 4 === 0 || i === effectiveTotalFrames - 1) {
          onProgress?.({
            phase: 'encoding',
            currentFrame: i + 1,
            totalFrames: effectiveTotalFrames,
            ratio: (i + 1) / effectiveTotalFrames,
            label: formatProgressLabel(
              'encoding',
              i + 1,
              effectiveTotalFrames,
              locale,
            ),
          })
        }
        await new Promise((r) => setTimeout(r, frameIntervalMs))
      }
    } finally {
      if (recorder.state !== 'inactive') {
        recorder.stop()
      }
      stream.getTracks().forEach((t) => t.stop())
    }

    await stoppedPromise
    const blob = new Blob(chunks, { type: mimeType })
    return {
      blob,
      format: 'webm',
      mimeType,
      filename: buildReplayVideoFilename(match, config, 'webm', locale),
      width: metrics.width,
      height: metrics.height,
      durationMs: schedule.totalDurationMs,
      totalFrames: effectiveTotalFrames,
      encoder: 'mediarecorder-webm',
    }
  },
}

/**
 * Offline render and export a BOTC match replay as a 60fps/30fps MP4 video (WebCodecs H.264 + mp4-muxer),
 * gracefully falling back to Canvas MediaRecorder WebM if WebCodecs H.264 is unavailable.
 */
export async function exportReplayVideo(
  match: Match,
  config: ReplayVideoExportConfig,
  options: ReplayVideoExportOptions = {},
): Promise<ReplayVideoExportResult> {
  const locale = config.locale ?? getCurrentLocale()
  const timeline = buildReplayTimeline(match, {
    locale,
    showPhaseWeb: config.showPhaseWeb,
  })
  const schedule = buildReplayVideoSchedule(timeline, config)
  const metrics = getReplayVideoMetrics(config.aspectRatio)

  options.onProgress?.({
    phase: 'loading-assets',
    currentFrame: 0,
    totalFrames: schedule.totalFrames,
    ratio: 0,
    label: formatProgressLabel('loading-assets', 0, schedule.totalFrames, locale),
  })

  const bundle = await loadReplayVideoAssets(
    match,
    timeline,
    config,
    locale,
    options.signal,
  )

  try {
    throwIfAborted(options.signal)

    const ctx: ReplayVideoEncoderContext = {
      match,
      timeline,
      schedule,
      metrics,
      config: { ...config, locale },
      assets: bundle.assets,
      locale,
      signal: options.signal,
      onProgress: options.onProgress,
    }

    if (options.encoderAdapter) {
      return await options.encoderAdapter.encodeFrames(ctx)
    }

    if (await webCodecsMp4Adapter.isSupported(metrics, schedule.fps)) {
      return await webCodecsMp4Adapter.encodeFrames(ctx)
    }
    if (await mediaRecorderWebmAdapter.isSupported(metrics, schedule.fps)) {
      return await mediaRecorderWebmAdapter.encodeFrames(ctx)
    }

    throw new Error(
      locale === 'en'
        ? 'This browser supports neither WebCodecs MP4 nor MediaRecorder WebM video export.'
        : '当前浏览器不支持 WebCodecs MP4 与 MediaRecorder WebM 视频导出。',
    )
  } finally {
    for (const url of bundle.objectUrls) {
      URL.revokeObjectURL(url)
    }
  }
}
