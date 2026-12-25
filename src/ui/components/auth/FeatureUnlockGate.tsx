import type { ReactNode } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useLocale } from '../../hooks/useLocale'
import { requestAuthModal } from '../../lib/authApi'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../GrimoireOrnaments'

/** Small 1.5px copperplate padlock icon used beside gated navigation items and buttons. */
export function CopperLockIcon({
  className = 'size-3 shrink-0',
}: {
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="7" width="10" height="7" rx="1" />
      <path d="M5.25 7V5a2.75 2.75 0 0 1 5.5 0v2" />
    </svg>
  )
}

export interface AccountFeatureGateState {
  locked: boolean
  loading: boolean
  authAvailable: boolean
  canRegister: boolean
  openUnlockModal: () => void
  openLoginModal: () => void
}

/**
 * Shared gate predicate for account-unlocked features.
 * Static hosts (`authAvailable === false`) stay fully unlocked.
 */
export function useAccountFeatureGate(): AccountFeatureGateState {
  const { loading, authAvailable, user, capabilities } = useAuth()
  const canRegister = capabilities.registrationMode !== 'closed'
  const locked = !loading && authAvailable && !user
  return {
    locked,
    loading,
    authAvailable,
    canRegister,
    openUnlockModal: () =>
      requestAuthModal({ tab: canRegister ? 'register' : 'login' }),
    openLoginModal: () => requestAuthModal({ tab: 'login' }),
  }
}

export interface FeatureUnlockGateProps {
  testId: string
  loginBtnTestId?: string
  eyebrow?: string
  title: string
  description: string
  highlights?: readonly string[]
  localSummaryNote?: string
  primaryLabel?: string
  emblemVariant?: 'folio' | 'lens' | 'scroll' | 'bell'
  preview?: ReactNode
  compact?: boolean
}

/**
 * Restrained Storyteller's Vellum unlock card for account-gated pages and tabs.
 * Opens the global AuthModal directly on the register tab when registration is open.
 */
export function FeatureUnlockGate({
  testId,
  loginBtnTestId,
  eyebrow,
  title,
  description,
  highlights,
  localSummaryNote,
  primaryLabel,
  emblemVariant = 'folio',
  preview,
  compact = false,
}: FeatureUnlockGateProps) {
  const { t } = useLocale()
  const gate = useAccountFeatureGate()
  const ctaText =
    primaryLabel ??
    (gate.canRegister
      ? t('common:unlockGate.defaultRegisterBtn')
      : t('common:unlockGate.defaultLoginBtn'))

  return (
    <div
      data-testid={testId}
      className={`grimoire-sheet relative overflow-hidden ${compact ? 'px-4 py-6 sm:px-6 sm:py-8' : 'px-5 py-9 sm:px-7 sm:py-12'}`}
    >
      <TarotCornerBrackets ornate={!compact} />
      <div className="relative z-10 flex flex-col items-center gap-5">
        {preview ? (
          <div className="w-full max-w-4xl">{preview}</div>
        ) : null}

        <div className="mx-auto flex max-w-xl flex-col items-center gap-3 text-center">
          <div className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--brass)]">
            <CopperLockIcon className="size-3" />
            <span>{eyebrow ?? t('common:unlockGate.eyebrow')}</span>
          </div>

          {!preview ? (
            <DraftingEmptyEmblem
              variant={emblemVariant}
              className="size-11 opacity-85"
            />
          ) : null}

          <h3 className="font-manuscript text-lg font-semibold text-[var(--ink)] sm:text-xl">
            {title}
          </h3>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
            {description}
          </p>

          {localSummaryNote ? (
            <p
              data-testid={`${testId}-local-note`}
              className="w-full rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/90 px-3 py-2 text-xs leading-relaxed text-[var(--ink)]"
            >
              {localSummaryNote}
            </p>
          ) : null}

          {highlights && highlights.length > 0 ? (
            <ul className="grid w-full grid-cols-1 gap-2 pt-1 text-left sm:grid-cols-2">
              {highlights.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/70 px-3 py-2 text-xs text-[var(--ink)]"
                >
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-1.5 shrink-0 rotate-45 bg-[var(--brass)]"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {gate.authAvailable ? (
            <div className="mt-1.5 flex flex-col items-center gap-2 sm:flex-row">
              <button
                type="button"
                data-testid={loginBtnTestId ?? `${testId}-cta-btn`}
                onClick={gate.openUnlockModal}
                className="btn-primary min-h-10 px-5 py-2 text-sm"
              >
                {ctaText}
              </button>
              {gate.canRegister ? (
                <button
                  type="button"
                  data-testid={`${testId}-login-link`}
                  onClick={gate.openLoginModal}
                  className="btn-ghost min-h-9 px-3 text-xs text-[var(--ink-muted)] underline decoration-[var(--line)] underline-offset-2 hover:text-[var(--ink)]"
                >
                  {t('common:unlockGate.haveAccountLogin')}
                </button>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3.5 py-2 text-xs text-[var(--ink-muted)]">
              {t('common:unlockGate.unavailable')}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Restrained conversion footer displayed at the bottom of public `/s/:slug` and `/u/:handle` pages
 * so external readers can create their own folio without blocking read-only access.
 */
export function GuestShareConversionCard({
  authorName,
}: {
  authorName?: string | null
}) {
  const { t } = useLocale()
  const gate = useAccountFeatureGate()
  if (!gate.locked) return null

  const description = authorName
    ? t('common:shareConversion.descWithAuthor', { name: authorName })
    : t('common:shareConversion.desc')

  return (
    <section
      data-testid="guest-share-conversion-card"
      className="grimoire-sheet relative mt-4 overflow-hidden px-4 py-4 sm:px-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <h3 className="heading-card text-[var(--ink)]">
            {t('common:shareConversion.title')}
          </h3>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            {description}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="guest-share-conversion-cta"
            onClick={gate.openUnlockModal}
            className="btn-primary min-h-9 whitespace-nowrap px-4 py-1.5 text-xs"
          >
            {gate.canRegister
              ? t('common:shareConversion.registerBtn')
              : t('common:shareConversion.loginBtn')}
          </button>
          {gate.canRegister ? (
            <button
              type="button"
              onClick={gate.openLoginModal}
              className="btn-secondary min-h-9 whitespace-nowrap px-3 py-1.5 text-xs"
            >
              {t('common:auth.tabs.login')}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
