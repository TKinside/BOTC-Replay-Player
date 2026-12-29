import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function BaseIcon({ size = 16, className = 'shrink-0', children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  )
}

export function IconRoles(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="8" cy="5.2" r="2.6" />
      <path d="M2.8 13.4c.5-2.6 2.6-4.2 5.2-4.2s4.7 1.6 5.2 4.2" />
    </BaseIcon>
  )
}

export function IconOutline(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M5.5 4h8M5.5 8h8M5.5 12h8" />
      <circle cx="2.75" cy="4" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="2.75" cy="8" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="2.75" cy="12" r="0.75" fill="currentColor" stroke="none" />
    </BaseIcon>
  )
}

export function IconBlocks(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2" y="2" width="5" height="5" rx="1" />
      <rect x="9" y="2" width="5" height="3.5" rx="1" />
      <rect x="9" y="7.5" width="5" height="6.5" rx="1" />
      <rect x="2" y="9" width="5" height="5" rx="1" />
    </BaseIcon>
  )
}

export function IconCode(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5M9.2 3.2 6.8 12.8" />
    </BaseIcon>
  )
}

export function IconSidebarLeft(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M6 2.5v11" />
    </BaseIcon>
  )
}

export function IconSidebarRight(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M10 2.5v11" />
    </BaseIcon>
  )
}

export function IconExpand(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9.2 6.8M2.5 13.5l4.3-4.3" />
    </BaseIcon>
  )
}

export function IconCompress(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5l4-4M6.5 9.5l-4 4" />
    </BaseIcon>
  )
}

export function IconUndo(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M5.5 4.5 2.5 7.5l3 3" />
      <path d="M2.5 7.5h7a4 4 0 0 1 0 8H8" />
    </BaseIcon>
  )
}

export function IconRedo(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M10.5 4.5 13.5 7.5l-3 3" />
      <path d="M13.5 7.5h-7a4 4 0 0 0 0 8H8" />
    </BaseIcon>
  )
}

export function IconImport(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 2.5v7.5M5 7l3 3 3-3" />
      <path d="M2.5 11.5v1a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-1" />
    </BaseIcon>
  )
}

export function IconExport(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 10V2.5M5 5.5 8 2.5l3 3" />
      <path d="M2.5 11.5v1a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-1" />
    </BaseIcon>
  )
}

export function IconUpload(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 11.5V3.5M5 6.5l3-3 3 3" />
      <path d="M3 13h10" />
    </BaseIcon>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </BaseIcon>
  )
}

export function IconMinus(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3.5 8h9" />
    </BaseIcon>
  )
}

export function IconCopy(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
      <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </BaseIcon>
  )
}

export function IconTrash(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M2.8 4.2h10.4M6 4.2V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.2" />
      <path d="M4.2 4.2l.7 8.5a1.2 1.2 0 0 0 1.2 1.1h3.8a1.2 1.2 0 0 0 1.2-1.1l.7-8.5" />
    </BaseIcon>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3.2 8.2 6.4 11.4l6.4-6.8" />
    </BaseIcon>
  )
}

export function IconChevronDown(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4 6l4 4 4-4" />
    </BaseIcon>
  )
}

export function IconChevronRight(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M6 4l4 4-4 4" />
    </BaseIcon>
  )
}

export function IconGrip(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="5.5" cy="4" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="4" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </BaseIcon>
  )
}

export function IconArrowUp(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 12.8V3.2M4.2 7 8 3.2 11.8 7" />
    </BaseIcon>
  )
}

export function IconArrowDown(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M8 3.2v9.6M4.2 9 8 12.8 11.8 9" />
    </BaseIcon>
  )
}

export function IconClose(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </BaseIcon>
  )
}

export function IconSparkSort(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M2.5 4h7M2.5 8h5M2.5 12h3.5M12 4v8.5M9.5 10l2.5 2.5 2.5-2.5" />
    </BaseIcon>
  )
}

export function IconLinkJinx(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M6.8 9.2l2.4-2.4" />
      <path d="M5.2 10.8 4 12a2.2 2.2 0 1 1-3.1-3.1l1.2-1.2" transform="translate(1.5 -0.8) scale(0.9)" />
      <path d="M9.5 4.2l1.2-1.2a2.2 2.2 0 0 1 3.1 3.1l-1.2 1.2" transform="translate(-0.5 0.5) scale(0.9)" />
    </BaseIcon>
  )
}

export function IconPinTop(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3.5 3h9M8 13V6M5 9l3-3 3 3" />
    </BaseIcon>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="7.2" cy="7.2" r="4.2" />
      <path d="M10.4 10.4 13.5 13.5" />
    </BaseIcon>
  )
}

export function IconPrint(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4.5 5.5V2.5h7v3M4.5 11.5H3A1.2 1.2 0 0 1 1.8 10.3V7A1.5 1.5 0 0 1 3.3 5.5h9.4A1.5 1.5 0 0 1 14.2 7v3.3a1.2 1.2 0 0 1-1.2 1.2h-1.5" />
      <rect x="4.5" y="9.5" width="7" height="4" rx="0.6" />
    </BaseIcon>
  )
}

export function IconFileJson(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M5.5 3.5c-1.2 0-1.5.7-1.5 1.8v1.2c0 .8-.5 1.5-1.2 1.5.7 0 1.2.7 1.2 1.5v1.2c0 1.1.3 1.8 1.5 1.8" />
      <path d="M10.5 3.5c1.2 0 1.5.7 1.5 1.8v1.2c0 .8.5 1.5 1.2 1.5-.7 0-1.2.7-1.2 1.5v1.2c0 1.1-.3 1.8-1.5 1.8" />
    </BaseIcon>
  )
}

export function IconFilePdf(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4 2h5.2L13 5.8V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" />
      <path d="M9 2v4h4M5.5 10.5h5M5.5 8.2h2.5" />
    </BaseIcon>
  )
}

export function IconImage(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <circle cx="5.6" cy="6" r="1.2" />
      <path d="M2.5 11.5 6 8l2.5 2.5L11 8l2.5 2.8" />
    </BaseIcon>
  )
}

export function IconHeart({ filled, ...props }: IconProps & { filled?: boolean }) {
  return (
    <BaseIcon {...props}>
      <path
        d="M8 13.4S2.5 9.8 2.5 5.9A3 3 0 0 1 8 4.2a3 3 0 0 1 5.5 1.7c0 3.9-5.5 7.5-5.5 7.5Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </BaseIcon>
  )
}

export function IconBookmark({ filled, ...props }: IconProps & { filled?: boolean }) {
  return (
    <BaseIcon {...props}>
      <path
        d="M4 2.5h8a.8.8 0 0 1 .8.8v10.2L8 10.6l-4.8 2.9V3.3a.8.8 0 0 1 .8-.8Z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </BaseIcon>
  )
}

export function IconExternal(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5" />
      <path d="M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7" />
    </BaseIcon>
  )
}

export function IconFolder(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M2 4.2a1.2 1.2 0 0 1 1.2-1.2h3.1l1.4 1.6h5.1A1.2 1.2 0 0 1 14 5.8v6.5a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 12.3Z" />
    </BaseIcon>
  )
}

export function IconPalette(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <circle cx="6.2" cy="6.2" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="9.8" cy="6" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="6" cy="9.6" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="10.2" cy="9.6" r="1.2" />
    </BaseIcon>
  )
}

export function IconType(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3.2 4.2V3h9.6v1.2M8 3v10M6 13h4" />
    </BaseIcon>
  )
}

export function IconSliders(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
      <circle cx="5.5" cy="4.5" r="1.3" fill="currentColor" />
      <circle cx="10.5" cy="8" r="1.3" fill="currentColor" />
      <circle cx="6.5" cy="11.5" r="1.3" fill="currentColor" />
    </BaseIcon>
  )
}

// --- Editorial Sheet Night-Order & Crest Marks ---

export function IconMoonDusk({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.35} aria-hidden="true">
      <path d="M11.6 10.6A4.9 4.9 0 0 1 5.4 4.4a4.9 4.9 0 1 0 6.2 6.2Z" strokeLinejoin="round" />
    </svg>
  )
}

export function IconSunDawn({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.35} aria-hidden="true">
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 2.2v1.6M8 12.2v1.6M2.2 8h1.6M12.2 8h1.6M3.9 3.9l1.1 1.1M11 11l1.1 1.1M12.1 3.9 11 5M5 11l-1.1 1.1" strokeLinecap="round" />
    </svg>
  )
}

export function IconMinionSeal({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.3} aria-hidden="true">
      <path d="M8 2.2 12.8 8 8 13.8 3.2 8Z" />
      <circle cx="8" cy="8" r="1.5" fill={color} stroke="none" />
    </svg>
  )
}

export function IconDemonSeal({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth={1.3} aria-hidden="true">
      <path d="M3.2 4.5 6 7l2-4.2L10 7l2.8-2.5L11.5 11.5a3.8 3.8 0 0 1-7 0Z" strokeLinejoin="round" />
    </svg>
  )
}

/** Refined astronomical clocktower crest used on back covers when no custom script logo is set. */
export function IconClocktowerEmblem({ size = 96, color = '#8E3B36' }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      stroke={color}
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <circle cx="48" cy="48" r="42" strokeWidth="1.2" strokeOpacity="0.55" />
      <circle cx="48" cy="48" r="36" strokeWidth="0.7" strokeOpacity="0.4" strokeDasharray="2 3" />
      <circle cx="48" cy="48" r="24" strokeWidth="1" strokeOpacity="0.7" />
      {/* Cardinal ticks */}
      <line x1="48" y1="6" x2="48" y2="15" strokeWidth="1.2" />
      <line x1="48" y1="81" x2="48" y2="90" strokeWidth="1.2" />
      <line x1="6" y1="48" x2="15" y2="48" strokeWidth="1.2" />
      <line x1="81" y1="48" x2="90" y2="48" strokeWidth="1.2" />
      {/* Diagonal star lines */}
      <line x1="18" y1="18" x2="26" y2="26" strokeWidth="0.8" strokeOpacity="0.6" />
      <line x1="78" y1="18" x2="70" y2="26" strokeWidth="0.8" strokeOpacity="0.6" />
      <line x1="18" y1="78" x2="26" y2="70" strokeWidth="0.8" strokeOpacity="0.6" />
      <line x1="78" y1="78" x2="70" y2="70" strokeWidth="0.8" strokeOpacity="0.6" />
      {/* Clocktower spire silhouette inside dial */}
      <path d="M48 19 L55 36 V62 H41 V36 Z" strokeWidth="1.2" strokeOpacity="0.85" />
      <path d="M36 62 H60" strokeWidth="1.3" />
      <circle cx="48" cy="44" r="5" strokeWidth="1.1" />
      <path d="M48 44 L48 41.2 M48 44 L50.4 45.4" strokeWidth="1.1" strokeLinecap="round" />
      {/* Fine diamond crown */}
      <polygon points="48,14 51,18 48,22 45,18" fill={color} fillOpacity="0.75" stroke="none" />
    </svg>
  )
}
