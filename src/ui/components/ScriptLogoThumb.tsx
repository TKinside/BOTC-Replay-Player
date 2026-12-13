import { useState } from 'react'
import { useLocale } from '../hooks/useLocale'

/**
 * Compact copperplate square thumbnail for official and custom script logos
 * with an automatic character monogram fallback if remote loading fails.
 */
export function ScriptLogoThumb({
  logoUrl,
  name,
  sizeClass = 'size-11',
}: {
  logoUrl?: string
  name: string
  sizeClass?: string
}) {
  const { locale } = useLocale()
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const cleanUrl = logoUrl?.trim()
  const showImage = Boolean(cleanUrl && failedUrl !== cleanUrl)
  const glyph = name.trim().slice(0, 1) || (locale === 'en' ? 'S' : '剧')

  return (
    <div
      className={`${sizeClass} relative shrink-0 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] flex items-center justify-center`}
    >
      {showImage ? (
        <img
          src={cleanUrl}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(cleanUrl ?? null)}
          className="size-full object-contain p-0.5"
        />
      ) : (
        <span className="font-manuscript text-sm font-semibold text-[var(--brass)] select-none">
          {glyph}
        </span>
      )}
    </div>
  )
}
