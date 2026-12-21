import { Link } from 'react-router-dom'
import { useLocale } from '../hooks/useLocale'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'

const SECTION_KEYS = [
  'localFirst',
  'cloud',
  'recovery',
  'sharing',
  'deletion',
] as const

/** Bilingual single-theme parchment usage terms and privacy policy page at `/legal`. */
export function LegalPage() {
  const { t } = useLocale()

  return (
    <div
      data-testid="legal-page"
      className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-2 sm:py-4"
    >
      <header className="grimoire-sheet relative p-5 sm:p-6">
        <TarotCornerBrackets ornate />
        <div className="relative z-10 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-manuscript text-[10px] tracking-[0.18em] text-[var(--brass)]">
              {t('common:legal.eyebrow')}
            </p>
            <h1 className="heading-page mt-0.5 text-[var(--ink)]">
              {t('common:legal.title')}
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {t('common:legal.updatedAt')}
            </p>
          </div>
          <Link
            to="/"
            className="btn-secondary min-h-9 shrink-0 self-start px-3.5 text-xs sm:self-auto"
          >
            {t('common:legal.backHome')}
          </Link>
        </div>
      </header>

      <article className="grimoire-sheet relative divide-y divide-[var(--line)]/70 p-5 sm:p-6">
        <TarotCornerBrackets />
        {SECTION_KEYS.map((key) => (
          <section key={key} className="relative z-10 py-4 first:pt-0 last:pb-0">
            <h2 className="heading-card text-[var(--ink)]">
              {t(`common:legal.sections.${key}Title`)}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--ink)]/90 sm:text-sm">
              {t(`common:legal.sections.${key}Body`)}
            </p>
          </section>
        ))}
      </article>
    </div>
  )
}

export default LegalPage
