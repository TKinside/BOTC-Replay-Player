import { useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { AuthModal } from '../../auth/AuthModal'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'

/** Parchment sign-in gate shown when unauthenticated users open `/public`. */
export function PublicPlazaAuthGate() {
  const { t } = useLocale()
  const { authAvailable } = useAuth()
  const [authOpen, setAuthOpen] = useState(false)

  return (
    <div
      data-testid="public-plaza-auth-gate"
      className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center sm:py-16"
    >
      <TarotCornerBrackets ornate />
      <div className="relative z-10 mx-auto flex max-w-lg flex-col items-center gap-3.5">
        <DraftingEmptyEmblem variant="folio" className="size-12 opacity-85" />
        <h3 className="font-manuscript text-lg font-semibold text-[var(--ink)] sm:text-xl">
          {t('common:publicPlaza.gateTitle')}
        </h3>
        <p className="text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
          {t('common:publicPlaza.gateDesc')}
        </p>
        {authAvailable ? (
          <button
            type="button"
            data-testid="public-plaza-login-btn"
            onClick={() => setAuthOpen(true)}
            className="btn-primary mt-2 min-h-10 px-5 py-2 text-sm"
          >
            {t('common:publicPlaza.gateLoginBtn')}
          </button>
        ) : (
          <p className="mt-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3.5 py-2 text-xs text-[var(--ink-muted)]">
            {t('common:publicPlaza.gateUnavailable')}
          </p>
        )}
      </div>
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  )
}
