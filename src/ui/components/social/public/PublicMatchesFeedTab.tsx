import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Match } from '@/domain'
import {
  buildProfilePath,
  type PublicMatchFeedItem,
  type PublicMatchesFeedResponse,
  type PublicMatchWinnerFilter,
} from '@/lib/socialContent'
import { fetchPublicMatchesFeed, fetchPublicProfileMatch } from '../../../lib/socialApi'
import { useLocale } from '../../../hooks/useLocale'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { PublicMatchViewerModal, type PublicMatchViewerAuthor } from '../PublicMatchViewerModal'
import { UserAvatar } from '../UserAvatar'
import { UserGroupBadge } from '../UserGroupBadge'

const PAGE_SIZE = 12
const SELECT_CLS =
  'min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]'

function winnerBadge(winner: string | null, t: (k: string) => string) {
  if (winner === 'good') {
    return {
      label: t('common:publicPlaza.winnerGood'),
      cls: 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
    }
  }
  if (winner === 'evil') {
    return {
      label: t('common:publicPlaza.winnerEvil'),
      cls: 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
    }
  }
  return {
    label: t('common:publicPlaza.winnerOther'),
    cls: 'border-[var(--line)] bg-[var(--bg-deep)]/75 text-[var(--ink-muted)]',
  }
}

/** Authenticated plaza feed browsing all opted-in public match replays. */
export function PublicMatchesFeedTab() {
  const { locale, t } = useLocale()
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [scriptName, setScriptName] = useState('')
  const [winner, setWinner] = useState<PublicMatchWinnerFilter>('all')
  const [page, setPage] = useState(1)

  const [data, setData] = useState<PublicMatchesFeedResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const reqKey = `${debouncedQ}|${scriptName}|${winner}|${page}`
  const loading = loadedKey !== reqKey

  const [openingId, setOpeningId] = useState<string | null>(null)
  const [activeMatch, setActiveMatch] = useState<Match | null>(null)
  const [activeAuthor, setActiveAuthor] = useState<PublicMatchViewerAuthor | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q.trim())
      setPage(1)
    }, 220)
    return () => window.clearTimeout(timer)
  }, [q])

  useEffect(() => {
    const controller = new AbortController()
    void fetchPublicMatchesFeed(
      { q: debouncedQ, scriptName, winner, page, pageSize: PAGE_SIZE },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res)
          setError(null)
          setLoadedKey(reqKey)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
          setLoadedKey(reqKey)
        }
      })
    return () => controller.abort()
  }, [debouncedQ, scriptName, winner, page, reqKey, t])

  const handleOpenMatch = async (item: PublicMatchFeedItem) => {
    if (openingId) return
    const key = `${item.author.handle}:${item.clientId}`
    setOpeningId(key)
    setError(null)
    try {
      const res = await fetchPublicProfileMatch(item.author.handle, item.clientId)
      setActiveMatch(res.match)
      setActiveAuthor(res.author)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setOpeningId(null)
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const isDirty = q !== '' || scriptName !== '' || winner !== 'all'

  return (
    <div className="space-y-4">
      <div className="grimoire-sheet flex flex-wrap items-center gap-2.5 px-3 py-2.5 sm:px-4">
        <input
          type="search"
          value={q}
          data-testid="public-feed-search"
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('common:publicPlaza.searchPlaceholder')}
          className="min-h-9 min-w-[200px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        <select
          value={scriptName}
          data-testid="public-feed-script"
          onChange={(e) => {
            setScriptName(e.target.value)
            setPage(1)
          }}
          className={`${SELECT_CLS} max-w-[200px]`}
        >
          <option value="">{t('common:publicPlaza.allScripts')}</option>
          {(data?.availableScripts ?? []).map((s) => (
            <option key={s.scriptName} value={s.scriptName}>
              {s.scriptName} ({s.count})
            </option>
          ))}
        </select>
        <select
          value={winner}
          data-testid="public-feed-winner"
          onChange={(e) => {
            setWinner(e.target.value as PublicMatchWinnerFilter)
            setPage(1)
          }}
          className={SELECT_CLS}
        >
          <option value="all">{t('common:publicPlaza.winnerAll')}</option>
          <option value="good">{t('common:publicPlaza.winnerGood')}</option>
          <option value="evil">{t('common:publicPlaza.winnerEvil')}</option>
          <option value="ongoing">{t('common:publicPlaza.winnerOther')}</option>
        </select>
        {isDirty ? (
          <button
            type="button"
            onClick={() => {
              setQ('')
              setDebouncedQ('')
              setScriptName('')
              setWinner('all')
              setPage(1)
            }}
            className="btn-ghost min-h-8 px-2.5 text-xs"
          >
            {t('common:actions.reset')}
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <p className="py-10 text-center text-xs text-[var(--ink-muted)]">
          {t('common:loading.generic')}
        </p>
      ) : !data || data.items.length === 0 ? (
        <div className="grimoire-sheet relative px-6 py-12 text-center">
          <TarotCornerBrackets />
          <div className="relative z-10 flex flex-col items-center gap-2.5">
            <DraftingEmptyEmblem variant="folio" className="size-10 opacity-75" />
            <p className="font-manuscript text-sm text-[var(--ink)]">
              {t('common:publicPlaza.emptyFeed')}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">
              {t('common:publicPlaza.emptyFeedHint')}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {data.items.map((item) => {
              const badge = winnerBadge(item.winner, (k) => t(k as 'common:publicPlaza.winnerGood'))
              const itemKey = `${item.author.handle}:${item.clientId}`
              const busy = openingId === itemKey
              return (
                <article
                  key={itemKey}
                  data-testid={`public-feed-card-${item.clientId}`}
                  className="grimoire-card relative flex flex-col justify-between gap-3 p-4 transition-colors hover:border-[var(--line-ornament)]"
                >
                  <TarotCornerBrackets className="z-10" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenMatch(item)}
                    className="relative z-10 flex flex-1 flex-col gap-1.5 text-left"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                        {item.title || item.scriptName}
                      </h3>
                      <span className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                      <span>{item.scriptName}</span>
                      {item.scriptVersion ? (
                        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 font-mono text-[10px]">
                          {item.scriptVersion}
                        </span>
                      ) : null}
                      <span>· {item.playerCount}P</span>
                      <span>· {item.eventCount} {locale === 'en' ? 'logs' : '条'}</span>
                    </p>
                  </button>

                  <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--line)]/65 pt-2.5 text-xs">
                    <Link
                      to={buildProfilePath(item.author.handle)}
                      className="inline-flex min-w-0 items-center gap-2 text-[var(--ink)] hover:text-[var(--accent)]"
                    >
                      <UserAvatar
                        avatarUrl={item.author.avatarUrl}
                        displayName={item.author.displayName}
                        handle={item.author.handle}
                        size="xs"
                      />
                      <span className="truncate font-medium">{item.author.displayName}</span>
                      <UserGroupBadge badge={item.author.groupBadge ?? null} />
                    </Link>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {item.updatedAt.slice(0, 10)}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOpenMatch(item)}
                        className="btn-secondary min-h-7 px-2.5 text-[11px]"
                      >
                        {busy ? t('common:loading.generic') : t('common:profile.viewMatch')}
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between gap-2 pt-1 text-xs text-[var(--ink-muted)]">
              <span className="tabular-nums">
                {t('common:publicPlaza.pageSummary', {
                  page: data.page,
                  totalPages,
                  total: data.total,
                })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-secondary min-h-8 px-3 text-xs"
                >
                  {t('common:publicPlaza.prevPage')}
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="btn-secondary min-h-8 px-3 text-xs"
                >
                  {t('common:publicPlaza.nextPage')}
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}

      <PublicMatchViewerModal
        match={activeMatch}
        author={activeAuthor}
        onClose={() => {
          setActiveMatch(null)
          setActiveAuthor(null)
        }}
      />
    </div>
  )
}
