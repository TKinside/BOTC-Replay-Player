/**
 * Pure vertical seam-finding slicer for ultra-tall Blood on the Clocktower
 * replay long images (e.g. 1:8 – 1:15 screenshots from mini-programs).
 *
 * The boundary solver (`computeVerticalSliceBounds` / `computeRowEnergies`)
 * has zero DOM dependency so it can be unit-tested in Node; browser Canvas 2D
 * encoding lives in `sliceLongImageFile`.
 */

export interface SliceBound {
  index: number
  startY: number
  endY: number
  height: number
}

export interface SliceBoundsOptions {
  /** Per-row visual energy array of length `totalHeight` (lower = blanker row). */
  rowEnergy: ArrayLike<number>
  totalHeight: number
  targetSliceHeight: number
  searchWindowPx?: number
  overlapPx?: number
  minSliceHeight?: number
}

export interface ImageSlice {
  index: number
  total: number
  width: number
  height: number
  startY: number
  endY: number
  dataUrl: string
  blob: Blob
  filename: string
  sizeBytes: number
}

export interface SliceImageOptions {
  /** Slice whenever height/width exceeds this ratio and height exceeds `minSliceTriggerHeight`. */
  aspectRatioThreshold?: number
  minSliceTriggerHeight?: number
  /** Target rendered slice height relative to target width (default 2.0 => ~1280x2560). */
  targetHeightRatio?: number
  /** Maximum output slice width in CSS/image pixels before encoding. */
  maxWidthPx?: number
  /** Safe overlap between consecutive slices so boundary lines are never dropped. */
  overlapPx?: number
  /** JPEG output quality (0..1). */
  jpegQuality?: number
}

const DEFAULT_ASPECT_THRESHOLD = 2.2
const DEFAULT_MIN_TRIGGER_HEIGHT = 1800
const DEFAULT_TARGET_HEIGHT_RATIO = 2.0
const DEFAULT_MAX_WIDTH_PX = 1280
const DEFAULT_OVERLAP_PX = 60
const DEFAULT_JPEG_QUALITY = 0.88

/** Compute per-row energy combining horizontal variance and vertical row diff. */
export function computeRowEnergies(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const energies = new Float32Array(height)
  if (width <= 0 || height <= 0) return energies

  const stride = width * 4
  const sampleStep = Math.max(1, Math.floor(width / 160))
  const lumaAt = (rowOffset: number, x: number): number => {
    const i = rowOffset + x * 4
    return (
      0.299 * (rgba[i] ?? 0) +
      0.587 * (rgba[i + 1] ?? 0) +
      0.114 * (rgba[i + 2] ?? 0)
    )
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * stride
    const prevOff = y > 0 ? (y - 1) * stride : rowOff
    let sum = 0
    let sumSq = 0
    let diffSum = 0
    let count = 0
    for (let x = 0; x < width; x += sampleStep) {
      const l = lumaAt(rowOff, x)
      const p = lumaAt(prevOff, x)
      sum += l
      sumSq += l * l
      diffSum += Math.abs(l - p)
      count += 1
    }
    if (count === 0) continue
    const mean = sum / count
    const variance = Math.max(0, sumSq / count - mean * mean)
    const meanDiff = diffSum / count
    // Emphasize high-contrast ink variance and edge transitions; blank bands stay ~0.
    energies[y] = Math.sqrt(variance) + meanDiff * 1.15
  }

  return energies
}

/**
 * Find low-energy blank seam bounds so long-image slices avoid cutting through text lines.
 * Returns at least 1 bound covering `[0, totalHeight]`.
 */
export function computeVerticalSliceBounds(
  options: SliceBoundsOptions,
): SliceBound[] {
  const totalHeight = Math.max(0, Math.round(options.totalHeight))
  if (totalHeight === 0) return []

  const targetSliceHeight = Math.max(120, Math.round(options.targetSliceHeight))
  if (totalHeight <= targetSliceHeight * 1.15) {
    return [{ index: 0, startY: 0, endY: totalHeight, height: totalHeight }]
  }

  const searchWindow = Math.max(
    16,
    Math.round(options.searchWindowPx ?? Math.min(220, targetSliceHeight * 0.18)),
  )
  const overlap = Math.max(0, Math.round(options.overlapPx ?? DEFAULT_OVERLAP_PX))
  const minSliceHeight = Math.max(
    64,
    Math.round(options.minSliceHeight ?? targetSliceHeight * 0.45),
  )
  const rowEnergy = options.rowEnergy

  const smoothed = (centerY: number): number => {
    let total = 0
    let count = 0
    for (let dy = -3; dy <= 3; dy++) {
      const yy = centerY + dy
      if (yy >= 0 && yy < totalHeight && yy < rowEnergy.length) {
        total += rowEnergy[yy] ?? 0
        count += 1
      }
    }
    return count > 0 ? total / count : 0
  }

  const bounds: SliceBound[] = []
  let startY = 0
  let safety = 0

  while (startY < totalHeight && safety < 120) {
    safety += 1
    const remaining = totalHeight - startY
    if (remaining <= targetSliceHeight * 1.18) {
      bounds.push({
        index: bounds.length,
        startY,
        endY: totalHeight,
        height: totalHeight - startY,
      })
      break
    }

    const idealCut = startY + targetSliceHeight
    const minCut = Math.max(startY + minSliceHeight, idealCut - searchWindow)
    const maxCut = Math.min(
      totalHeight - Math.max(64, Math.floor(minSliceHeight * 0.5)),
      idealCut + searchWindow,
    )

    let bestCut = Math.min(idealCut, totalHeight)
    let bestScore = Number.POSITIVE_INFINITY

    if (maxCut > minCut) {
      for (let y = minCut; y <= maxCut; y++) {
        const energy = smoothed(y)
        // Small bias toward idealCut when multiple blank bands share identical zero energy.
        const distPenalty = Math.abs(y - idealCut) * 0.004
        const score = energy + distPenalty
        if (score < bestScore) {
          bestScore = score
          bestCut = y
        }
      }
    }

    bounds.push({
      index: bounds.length,
      startY,
      endY: bestCut,
      height: bestCut - startY,
    })

    const nextStart = Math.max(startY + minSliceHeight, bestCut - overlap)
    if (nextStart >= totalHeight || nextStart <= startY) break
    startY = nextStart
  }

  return bounds
}

/** Build deterministic downloadable filenames for slice outputs. */
export function formatSliceFilename(
  baseName: string,
  index: number,
  total: number,
): string {
  const stem = baseName
    .replace(/\.[^.]+$/, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'replay'
  const pad = String(total).length >= 2 ? 2 : 1
  const part = String(index + 1).padStart(pad, '0')
  const sum = String(total).padStart(pad, '0')
  return total <= 1 ? `${stem}.jpg` : `${stem}-part-${part}-of-${sum}.jpg`
}

function loadHtmlImageFromFile(file: File): Promise<{
  image: HTMLImageElement
  revoke: () => void
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve({ image: img, revoke: () => URL.revokeObjectURL(objectUrl) })
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error(`Failed to decode image: ${file.name}`))
    }
    img.src = objectUrl
  })
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Canvas encoding returned empty blob'))
        else resolve(blob)
      },
      'image/jpeg',
      quality,
    )
  })
}

/**
 * Slice an uploaded image locally in Canvas 2D so tall replay screenshots remain
 * legible when sent to Vision LLMs (both external web AI and BYOK APIs).
 */
export async function sliceLongImageFile(
  file: File,
  options?: SliceImageOptions,
): Promise<ImageSlice[]> {
  const aspectThreshold = options?.aspectRatioThreshold ?? DEFAULT_ASPECT_THRESHOLD
  const minTriggerHeight = options?.minSliceTriggerHeight ?? DEFAULT_MIN_TRIGGER_HEIGHT
  const targetHeightRatio = options?.targetHeightRatio ?? DEFAULT_TARGET_HEIGHT_RATIO
  const maxWidthPx = options?.maxWidthPx ?? DEFAULT_MAX_WIDTH_PX
  const overlapPx = options?.overlapPx ?? DEFAULT_OVERLAP_PX
  const jpegQuality = options?.jpegQuality ?? DEFAULT_JPEG_QUALITY

  const { image, revoke } = await loadHtmlImageFromFile(file)
  try {
    const natW = Math.max(1, image.naturalWidth)
    const natH = Math.max(1, image.naturalHeight)
    const ratio = natH / natW

    // Upscale tiny screenshots modestly? Never exceed 1.5x to avoid blowing up memory.
    const outW = natW > maxWidthPx ? maxWidthPx : natW
    const scale = outW / natW
    const shouldSlice = ratio > aspectThreshold && natH > minTriggerHeight

    let bounds: SliceBound[]
    if (!shouldSlice) {
      bounds = [{ index: 0, startY: 0, endY: natH, height: natH }]
    } else {
      // Sample row energies on a compact downscaled strip (max 240px wide, max 4096px tall)
      // to stay fast and memory-safe even on 12,000px screenshots.
      const sampleW = Math.min(240, natW)
      const sampleScaleY = Math.min(1, 4096 / natH)
      const sampleH = Math.max(1, Math.round(natH * sampleScaleY))

      const sampleCanvas = document.createElement('canvas')
      sampleCanvas.width = sampleW
      sampleCanvas.height = sampleH
      const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true })
      if (!sCtx) {
        throw new Error('Unable to acquire 2D canvas context for slicing')
      }
      sCtx.fillStyle = '#FFFFFF'
      sCtx.fillRect(0, 0, sampleW, sampleH)
      sCtx.drawImage(image, 0, 0, sampleW, sampleH)
      const rgba = sCtx.getImageData(0, 0, sampleW, sampleH).data
      const rowEnergy = computeRowEnergies(rgba, sampleW, sampleH)

      const targetSliceSampleH = Math.max(
        180,
        Math.round(natW * targetHeightRatio * sampleScaleY),
      )
      const sampleBounds = computeVerticalSliceBounds({
        rowEnergy,
        totalHeight: sampleH,
        targetSliceHeight: targetSliceSampleH,
        searchWindowPx: Math.round(220 * sampleScaleY),
        overlapPx: Math.round(overlapPx * sampleScaleY),
        minSliceHeight: Math.round(targetSliceSampleH * 0.45),
      })

      bounds = sampleBounds.map((b, idx) => {
        const startY = idx === 0 ? 0 : Math.floor(b.startY / sampleScaleY)
        const endY =
          idx === sampleBounds.length - 1
            ? natH
            : Math.min(natH, Math.ceil(b.endY / sampleScaleY))
        return {
          index: idx,
          startY,
          endY,
          height: Math.max(1, endY - startY),
        }
      })
    }

    const total = bounds.length
    const slices: ImageSlice[] = []
    for (const bound of bounds) {
      const sliceCanvas = document.createElement('canvas')
      const outH = Math.max(1, Math.round(bound.height * scale))
      sliceCanvas.width = outW
      sliceCanvas.height = outH
      const ctx = sliceCanvas.getContext('2d')
      if (!ctx) {
        throw new Error('Unable to acquire 2D canvas context for slice export')
      }
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, outW, outH)
      ctx.drawImage(
        image,
        0,
        bound.startY,
        natW,
        bound.height,
        0,
        0,
        outW,
        outH,
      )

      const dataUrl = sliceCanvas.toDataURL('image/jpeg', jpegQuality)
      const blob = await canvasToJpegBlob(sliceCanvas, jpegQuality)
      slices.push({
        index: bound.index,
        total,
        width: outW,
        height: outH,
        startY: bound.startY,
        endY: bound.endY,
        dataUrl,
        blob,
        filename: formatSliceFilename(file.name, bound.index, total),
        sizeBytes: blob.size,
      })
    }

    return slices
  } finally {
    revoke()
  }
}

/** Sequentially trigger browser downloads for generated image slices. */
export async function downloadSliceImages(
  slices: readonly ImageSlice[],
): Promise<void> {
  for (const slice of slices) {
    const url = URL.createObjectURL(slice.blob)
    const link = document.createElement('a')
    link.href = url
    link.download = slice.filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    if (slices.length > 1) {
      await new Promise((r) => setTimeout(r, 180))
    }
  }
}
