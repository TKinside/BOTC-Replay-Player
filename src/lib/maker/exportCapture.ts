import { toBlob, toPng } from 'html-to-image'
import { PDFDocument } from 'pdf-lib'
import { buildEmbeddedFontFaceCss } from './fontRegistry'
import { resolveCanvasDimensions, type MakerCustomFontAsset, type MakerDraft } from './types'

const proxyDataUrlCache = new Map<string, string>()

async function fetchUrlAsDataUrl(url: string): Promise<string | null> {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url
  if (proxyDataUrlCache.has(url)) return proxyDataUrlCache.get(url)!
  const isSameOrigin = (() => {
    try {
      const parsed = new URL(url, window.location.origin)
      return parsed.origin === window.location.origin
    } catch {
      return true
    }
  })()

  const fetchTarget = isSameOrigin
    ? url
    : `/api/image-proxy?url=${encodeURIComponent(url)}`

  try {
    const res = await fetch(fetchTarget)
    if (!res.ok) return null
    const blob = await res.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    if (proxyDataUrlCache.size > 160) {
      const firstKey = proxyDataUrlCache.keys().next().value
      if (firstKey) proxyDataUrlCache.delete(firstKey)
    }
    proxyDataUrlCache.set(url, dataUrl)
    return dataUrl
  } catch {
    return null
  }
}

/**
 * Temporarily inline remote `<img>` sources inside `node` as data URLs so
 * `html-to-image` renders crisp icons and custom images with zero CORS taint.
 */
async function inlineImagesForCapture(node: HTMLElement): Promise<() => void> {
  const imgs = Array.from(node.querySelectorAll('img'))
  const restores: Array<() => void> = []

  await Promise.all(
    imgs.map(async (img) => {
      const origSrc = img.getAttribute('src')
      if (!origSrc || origSrc.startsWith('data:') || origSrc.startsWith('blob:')) return
      const dataUrl = await fetchUrlAsDataUrl(origSrc)
      if (!dataUrl) {
        // Hide broken cross-origin images so html-to-image never aborts the entire sheet
        const prevVis = img.style.visibility
        img.style.visibility = 'hidden'
        restores.push(() => {
          img.style.visibility = prevVis
        })
        return
      }
      const prevCrossOrigin = img.getAttribute('crossorigin')
      img.setAttribute('src', dataUrl)
      img.removeAttribute('crossorigin')
      restores.push(() => {
        img.setAttribute('src', origSrc)
        if (prevCrossOrigin !== null) {
          img.setAttribute('crossorigin', prevCrossOrigin)
        }
      })
    }),
  )

  return () => {
    for (const restore of restores) restore()
  }
}

function shouldIncludeNode(node: HTMLElement | Node): boolean {
  if (!(node instanceof HTMLElement)) return true
  if (node.dataset.makerExportIgnore === 'true') return false
  return true
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function sanitizeMakerFilename(name: string): string {
  return (name || 'script')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .slice(0, 60) || 'script'
}

export async function captureSheetNodeToPngBlob(
  node: HTMLElement,
  options: {
    pixelRatio?: number
    fontId?: string
    customFonts?: readonly MakerCustomFontAsset[]
    backgroundColor?: string
  } = {},
): Promise<Blob> {
  const dims = {
    width: Math.max(1, Math.round(node.offsetWidth || node.scrollWidth)),
    height: Math.max(1, Math.round(node.offsetHeight || node.scrollHeight)),
  }
  const requestedRatio = Math.max(1, Math.min(4, options.pixelRatio ?? 2))
  // Cap total pixel area to avoid browser canvas OOM on large custom formats
  const maxArea = 22_000_000
  const maxRatioForArea = Math.sqrt(maxArea / (dims.width * dims.height))
  const pixelRatio = Math.max(1, Math.min(requestedRatio, maxRatioForArea))

  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready
  }

  const fontEmbedCSS = options.fontId
    ? await buildEmbeddedFontFaceCss(options.fontId, options.customFonts)
    : ''

  const restoreImages = await inlineImagesForCapture(node)
  try {
    const blob = await toBlob(node, {
      cacheBust: false,
      pixelRatio,
      backgroundColor: options.backgroundColor,
      filter: shouldIncludeNode,
      fontEmbedCSS: fontEmbedCSS || undefined,
      skipAutoScale: true,
    })
    if (blob) return blob
    const dataUrl = await toPng(node, {
      cacheBust: false,
      pixelRatio,
      backgroundColor: options.backgroundColor,
      filter: shouldIncludeNode,
      fontEmbedCSS: fontEmbedCSS || undefined,
      skipAutoScale: true,
    })
    const res = await fetch(dataUrl)
    return res.blob()
  } finally {
    restoreImages()
  }
}

/** Capture a compact WebP thumbnail (<= 300KB) for community script cards. */
export async function captureCoverThumbnailWebp(
  node: HTMLElement,
  fontId?: string,
  customFonts?: readonly MakerCustomFontAsset[],
): Promise<Blob | null> {
  try {
    const pngBlob = await captureSheetNodeToPngBlob(node, {
      pixelRatio: 0.75,
      fontId,
      customFonts,
    })
    const bmp = await createImageBitmap(pngBlob)
    const maxW = 540
    const scale = bmp.width > maxW ? maxW / bmp.width : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * scale))
    canvas.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return pngBlob
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const webp = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.82),
    )
    return webp ?? pngBlob
  } catch {
    return null
  }
}

/** Export one or more rendered sheet DOM nodes as a single multi-page PDF with exact print dimensions. */
export async function exportSheetsToPdf(
  nodes: HTMLElement[],
  draft: MakerDraft,
  customFonts?: readonly MakerCustomFontAsset[],
  pixelRatio = 2.5,
): Promise<Blob> {
  const dims = resolveCanvasDimensions(draft.design.layout)
  const pdfDoc = await PDFDocument.create()
  pdfDoc.setTitle(draft.title || 'Blood on the Clocktower Script')
  if (draft.author) pdfDoc.setAuthor(draft.author)

  for (const node of nodes) {
    const pngBlob = await captureSheetNodeToPngBlob(node, {
      pixelRatio,
      fontId: draft.design.titleArt.fontId,
      customFonts,
      backgroundColor: draft.design.paperBgColor,
    })
    const bytes = new Uint8Array(await pngBlob.arrayBuffer())
    const img = await pdfDoc.embedPng(bytes)
    const page = pdfDoc.addPage([dims.pdfWidthPt, dims.pdfHeightPt])
    page.drawImage(img, {
      x: 0,
      y: 0,
      width: dims.pdfWidthPt,
      height: dims.pdfHeightPt,
    })
  }

  const pdfBytes = await pdfDoc.save()
  return new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' })
}
