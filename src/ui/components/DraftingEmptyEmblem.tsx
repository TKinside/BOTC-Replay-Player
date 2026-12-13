export type DraftingEmptyVariant = 'folio' | 'lens' | 'scroll' | 'bell'

function FolioEmblemPaths() {
  return (
    <>
      <circle cx="24" cy="24" r="18" stroke="currentColor" strokeWidth="1.15" strokeDasharray="3 3" />
      <rect x="13" y="10" width="22" height="28" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M18 17h12M18 22h12M18 27h8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <path d="M24 3v4M24 41v4M3 24h4M41 24h4" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <polygon points="24,31.2 26.2,33.4 24,35.6 21.8,33.4" fill="currentColor" />
    </>
  )
}

function LensEmblemPaths() {
  return (
    <>
      <circle cx="21" cy="21" r="12" stroke="currentColor" strokeWidth="1.25" />
      <circle cx="21" cy="21" r="8.5" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2.5" />
      <path d="M21 15v12M15 21h12" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M30 30l10 10" stroke="currentColor" strokeWidth="1.45" strokeLinecap="square" />
      <polygon points="21,19 23,21 21,23 19,21" fill="currentColor" />
    </>
  )
}

function ScrollEmblemPaths() {
  return (
    <>
      <path
        d="M12 10h21a4 4 0 0 1 4 4v21a3 3 0 0 1-3 3H15a4 4 0 0 1-4-4V13a3 3 0 0 1 3-3Z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path d="M11 33.5c0-2 1.8-3.5 4-3.5h22" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <path d="M16 17h15M16 22.5h12" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <polygon points="33.5,12.2 35.3,14 33.5,15.8 31.7,14" fill="currentColor" />
    </>
  )
}

function BellEmblemPaths() {
  return (
    <>
      <path
        d="M24 9a8.5 8.5 0 0 0-8.5 8.5v7.5L12 31h24l-3.5-6v-7.5A8.5 8.5 0 0 0 24 9Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M24 5.5V9M19.5 34.5a4.5 4.5 0 0 0 9 0" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
      <path
        d="M9.5 19a15.5 15.5 0 0 1 3.2-9.2M38.5 19a15.5 15.5 0 0 0-3.2-9.2"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeDasharray="2 3"
      />
      <polygon points="24,18.2 26,20.2 24,22.2 22,20.2" fill="currentColor" />
    </>
  )
}

/**
 * 1px copperplate line-art empty-state emblems aligned with the vellum grimoire palette.
 */
export function DraftingEmptyEmblem({
  variant,
  className = 'size-10',
  testId,
}: {
  variant: DraftingEmptyVariant
  className?: string
  testId?: string
}) {
  return (
    <svg
      aria-hidden="true"
      data-testid={testId ?? `drafting-empty-${variant}`}
      viewBox="0 0 48 48"
      fill="none"
      className={`pointer-events-none shrink-0 text-[var(--brass)] ${className}`}
    >
      {variant === 'folio' ? <FolioEmblemPaths /> : null}
      {variant === 'lens' ? <LensEmblemPaths /> : null}
      {variant === 'scroll' ? <ScrollEmblemPaths /> : null}
      {variant === 'bell' ? <BellEmblemPaths /> : null}
    </svg>
  )
}
