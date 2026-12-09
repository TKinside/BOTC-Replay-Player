export const SIGNATURE_LATIN_FAMILY = 'BOTC Signature Latin'
export const SIGNATURE_CJK_FAMILY = 'BOTC Signature CJK'

export const SIGNATURE_FONT_STACK =
  '"BOTC Signature Latin", "BOTC Signature CJK", "Xingkai SC", "STXingkai", "Kaiti SC", "STKaiti", "KaiTi", "Segoe Script", "Brush Script MT", cursive'

let latinLoadPromise: Promise<boolean> | null = null
let cjkLoadPromise: Promise<boolean> | null = null

export function containsNonLatinChars(text: string): boolean {
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) > 0xff) return true
  }
  return false
}

function loadFontOnce(
  family: string,
  relativePath: string,
  descriptors: FontFaceDescriptors,
  getCached: () => Promise<boolean> | null,
  setCached: (p: Promise<boolean> | null) => void,
): Promise<boolean> {
  const existing = getCached()
  if (existing) return existing

  const base = import.meta.env.BASE_URL || '/'
  const url = `${base}${relativePath.replace(/^\/+/, '')}`

  const promise = (async () => {
    try {
      const face = new FontFace(family, `url(${url}) format('woff2')`, descriptors)
      const loaded = await face.load()
      document.fonts.add(loaded)
      return true
    } catch {
      setCached(null)
      return false
    }
  })()

  setCached(promise)
  return promise
}

/**
 * Lazy-load bundled open-source Latin & CJK calligraphic signature fonts on demand.
 * Returns `true` when required fonts are ready for Canvas/DOM rendering, or `false`
 * on non-browser runtimes / empty text / load failure (safely falling back to system cursive).
 */
export async function ensureSignatureFontsLoaded(
  text: string,
  timeoutMs = 4000,
): Promise<boolean> {
  const clean = text.trim()
  if (
    !clean ||
    typeof document === 'undefined' ||
    typeof FontFace === 'undefined' ||
    !document.fonts
  ) {
    return false
  }

  const tasks: Array<Promise<boolean>> = [
    loadFontOnce(
      SIGNATURE_LATIN_FAMILY,
      'fonts/great-vibes-latin-400.woff2',
      {
        weight: '400',
        style: 'normal',
        unicodeRange: 'U+0020-007E, U+00A0-00FF',
      },
      () => latinLoadPromise,
      (p) => {
        latinLoadPromise = p
      },
    ),
  ]

  if (containsNonLatinChars(clean)) {
    tasks.push(
      loadFontOnce(
        SIGNATURE_CJK_FAMILY,
        'fonts/zhi-mang-xing-zh-400.woff2',
        { weight: '400', style: 'normal' },
        () => cjkLoadPromise,
        (p) => {
          cjkLoadPromise = p
        },
      ),
    )
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const results = await Promise.race([
      Promise.all(tasks),
      new Promise<boolean[]>((resolve) => {
        timer = setTimeout(() => resolve([]), timeoutMs)
      }),
    ])
    return results.length === tasks.length && results.every(Boolean)
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}
