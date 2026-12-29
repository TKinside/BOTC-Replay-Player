import { Link } from 'react-router-dom'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'

/** Shown when `/maker` is still in closed experimental testing and the viewer's group lacks permission. */
export function ScriptMakerExperimentalGate() {
  const { t } = useLocale()
  return (
    <div
      data-testid="script-maker-experimental-gate"
      className="mx-auto flex max-w-xl flex-col items-center justify-center py-16 text-center"
    >
      <div className="grimoire-card relative w-full p-8">
        <TarotCornerBrackets />
        <p className="font-manuscript text-xs tracking-[0.2em] text-[var(--brass)] uppercase">
          {t('maker:gate.experimentalEyebrow')}
        </p>
        <h2 className="font-manuscript mt-2 text-2xl font-semibold text-[var(--ink)]">
          {t('maker:gate.experimentalTitle')}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
          {t('maker:gate.experimentalDesc')}
        </p>
        <div className="mt-6 flex justify-center">
          <Link to="/" className="btn-secondary px-4 py-2 text-xs">
            {t('common:nav.backToList')}
          </Link>
        </div>
      </div>
    </div>
  )
}

/** Ready-to-swap login preview wall for future GA release of `/maker`. */
export function ScriptMakerAuthGate({ onOpenAuth }: { onOpenAuth: () => void }) {
  const { t } = useLocale()
  return (
    <div
      data-testid="script-maker-auth-gate"
      className="mx-auto flex max-w-2xl flex-col items-center justify-center py-16 text-center"
    >
      <div className="grimoire-card relative w-full p-8">
        <TarotCornerBrackets />
        <p className="font-manuscript text-xs tracking-[0.2em] text-[var(--brass)] uppercase">
          {t('maker:gate.authEyebrow')}
        </p>
        <h2 className="font-manuscript mt-2 text-2xl font-semibold text-[var(--ink)]">
          {t('maker:gate.authTitle')}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
          {t('maker:gate.authDesc')}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button type="button" onClick={onOpenAuth} className="btn-primary px-5 py-2 text-xs">
            {t('maker:gate.authCta')}
          </button>
          <Link to="/" className="btn-secondary px-4 py-2 text-xs">
            {t('common:nav.backToList')}
          </Link>
        </div>
      </div>
    </div>
  )
}
