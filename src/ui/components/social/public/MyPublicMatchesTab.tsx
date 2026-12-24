import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { getMatchService } from '@/application'
import type { Match } from '@/domain'
import { buildProfilePath, type MyMatchVisibilityItem } from '@/lib/socialContent'
import { updateSelfProfile } from '../../../lib/authApi'
import {
  batchUpdateItemVisibility,
  fetchMyMatchesVisibility,
  updateItemVisibility,
} from '../../../lib/socialApi'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../../motion/GrimoireConfirmDialog'
import { ShareItemModal } from '../ShareItemModal'

type FilterMode = 'all' | 'public' | 'private'

/** Owner management tab for toggling match visibility, batch actions, and share links. */
export function MyPublicMatchesTab() {
  const { user, setUser } = useAuth()
  const { t } = useLocale()
  const [items, setItems] = useState<MyMatchVisibilityItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<FilterMode>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [batchTarget, setBatchTarget] = useState<'public' | 'private' | null>(null)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [folioTitleDraft, setFolioTitleDraft] = useState(user?.folioTitle ?? '')
  const [savingFolioTitle, setSavingFolioTitle] = useState(false)
  const [shareState, setShareState] = useState<{
    item: MyMatchVisibilityItem
    match?: Match
  } | null>(null)

  const serverFolioTitle = user?.folioTitle ?? ''
  const [syncedFolioTitle, setSyncedFolioTitle] = useState(serverFolioTitle)
  if (syncedFolioTitle !== serverFolioTitle) {
    setSyncedFolioTitle(serverFolioTitle)
    setFolioTitleDraft(serverFolioTitle)
  }

  useEffect(() => {
    const controller = new AbortController()
    void fetchMyMatchesVisibility(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) {
          setItems(list)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [t])

  const counts = useMemo(() => {
    const pub = items.filter((i) => i.visibility === 'public').length
    return { all: items.length, public: pub, private: items.length - pub }
  }, [items])

  const filtered = useMemo(() => {
    if (filter === 'public') return items.filter((i) => i.visibility === 'public')
    if (filter === 'private') return items.filter((i) => i.visibility !== 'public')
    return items
  }, [items, filter])

  if (!user) return null

  const allowPublic = user.allowPublicProfile !== false
  const profilePath = buildProfilePath(user.handle)

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${profilePath}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard failure
    }
  }

  const handleToggleOne = async (item: MyMatchVisibilityItem) => {
    if (busyId || !allowPublic) return
    const next = item.visibility === 'public' ? 'private' : 'public'
    setBusyId(item.clientId)
    setError(null)
    try {
      await updateItemVisibility('match', item.clientId, next)
      setItems((prev) =>
        prev.map((x) => (x.clientId === item.clientId ? { ...x, visibility: next } : x)),
      )
      setNotice(
        next === 'public'
          ? t('common:publicPlaza.mineMadePublic')
          : t('common:publicPlaza.mineMadePrivate'),
      )
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleConfirmBatch = async () => {
    if (!batchTarget) return
    const target = batchTarget
    setBatchTarget(null)
    setBusyId('__batch__')
    setError(null)
    try {
      const res = await batchUpdateItemVisibility('match', target)
      setItems((prev) => prev.map((x) => ({ ...x, visibility: target })))
      setNotice(t('common:profileOwner.batchDone', { count: res.updatedCount }))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleOpenShare = async (item: MyMatchVisibilityItem) => {
    try {
      const local = await getMatchService().get(item.clientId)
      setShareState({ item, match: local ?? undefined })
    } catch {
      setShareState({ item })
    }
  }

  const handleSaveFolioTitle = async (e: FormEvent) => {
    e.preventDefault()
    if (savingFolioTitle) return
    setSavingFolioTitle(true)
    setError(null)
    setNotice(null)
    try {
      const res = await updateSelfProfile({ folioTitle: folioTitleDraft.trim() })
      setUser(res.user)
      setFolioTitleDraft(res.user.folioTitle ?? '')
      setNotice(t('common:publicPlaza.folioTitleSaved'))
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : t('common:publicPlaza.folioTitleSaveFailed'),
      )
    } finally {
      setSavingFolioTitle(false)
    }
  }

  const folioTitleChanged = folioTitleDraft.trim() !== (user.folioTitle ?? '').trim()

  return (
    <div className="space-y-4">
      <div className="grimoire-card relative space-y-2.5 p-4">
        <TarotCornerBrackets className="z-10" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--ink)]">
              {t(`common:auth.visibility.${user.profileVisibility}`)}
            </span>
            <Link to={profilePath} className="font-medium text-[var(--crystal)] hover:underline">
              {t('common:publicPlaza.openMyProfile')} →
            </Link>
            <button
              type="button"
              onClick={() => void handleCopyProfileLink()}
              className="btn-secondary min-h-7 px-2.5 text-[11px]"
            >
              {copied ? t('common:profile.copied') : t('common:profile.copyLink')}
            </button>
          </div>
          {allowPublic && items.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => setBatchTarget('public')}
                className="btn-secondary min-h-8 px-3 text-xs"
              >
                {t('common:profileOwner.publishAllBtn')}
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => setBatchTarget('private')}
                className="btn-ghost min-h-8 border border-[var(--line)] px-3 text-xs"
              >
                {t('common:profileOwner.hideAllBtn')}
              </button>
            </div>
          ) : null}
        </div>
        {user.profileVisibility === 'private' ? (
          <p className="relative z-10 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-deep)]/70 px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
            {t('common:publicPlaza.mineProfilePrivateHint')}
          </p>
        ) : null}
        <form
          onSubmit={(e) => void handleSaveFolioTitle(e)}
          className="relative z-10 flex flex-wrap items-center gap-2 border-t border-[var(--line)]/65 pt-2.5"
        >
          <label
            htmlFor="my-public-folio-title-input"
            className="shrink-0 text-xs font-medium text-[var(--ink)]"
          >
            {t('common:publicPlaza.folioTitleLabel')}
          </label>
          <input
            id="my-public-folio-title-input"
            type="text"
            maxLength={24}
            data-testid="my-public-folio-title-input"
            value={folioTitleDraft}
            onChange={(e) => setFolioTitleDraft(e.target.value)}
            placeholder={t('common:publicPlaza.folioTitlePlaceholder')}
            className="min-h-8 min-w-[200px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:max-w-xs"
          />
          <button
            type="submit"
            disabled={savingFolioTitle || !folioTitleChanged}
            data-testid="my-public-folio-title-save"
            className="btn-secondary min-h-8 px-3 text-xs"
          >
            {savingFolioTitle ? t('common:auth.submitting') : t('common:actions.save')}
          </button>
        </form>
        {notice ? (
          <p className="relative z-10 text-xs text-[#166534]">{notice}</p>
        ) : null}
        {error ? (
          <p className="relative z-10 text-xs text-[var(--danger)]">{error}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'all', label: `${t('common:publicPlaza.filterAll')} (${counts.all})` },
            { id: 'public', label: `${t('common:publicPlaza.filterPublic')} (${counts.public})` },
            { id: 'private', label: `${t('common:publicPlaza.filterPrivate')} (${counts.private})` },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setFilter(opt.id)}
            className={`min-h-8 rounded-[2px] border px-3 text-xs transition-colors ${
              filter === opt.id
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="py-10 text-center text-xs text-[var(--ink-muted)]">
          {t('common:loading.generic')}
        </p>
      ) : filtered.length === 0 ? (
        <div className="grimoire-sheet px-6 py-10 text-center text-xs text-[var(--ink-muted)]">
          {t('common:publicPlaza.emptyMine')}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => {
            const isPub = item.visibility === 'public'
            return (
              <div
                key={item.clientId}
                data-testid={`my-public-row-${item.clientId}`}
                className="grimoire-sheet flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-manuscript text-sm font-medium text-[var(--ink)]">
                      {item.title || item.scriptName}
                    </span>
                    <span
                      className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                        isPub
                          ? 'border-[var(--crystal)]/35 bg-[var(--crystal)]/10 text-[var(--crystal)]'
                          : 'border-[var(--line)] bg-[var(--bg-deep)]/70 text-[var(--ink-muted)]'
                      }`}
                    >
                      {isPub
                        ? t('common:publicPlaza.statusPublic')
                        : t('common:publicPlaza.statusPrivate')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {item.scriptName} · {item.playerCount}P · {item.updatedAt.slice(0, 10)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId !== null || !allowPublic}
                    data-testid={`my-public-toggle-${item.clientId}`}
                    onClick={() => void handleToggleOne(item)}
                    className={isPub ? 'btn-secondary min-h-8 px-2.5 text-xs' : 'btn-primary min-h-8 px-2.5 text-xs'}
                  >
                    {isPub
                      ? t('common:publicPlaza.setPrivateBtn')
                      : t('common:publicPlaza.setPublicBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenShare(item)}
                    className="btn-secondary min-h-8 px-2.5 text-xs"
                  >
                    {t('common:publicPlaza.shareBtn')}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <GrimoireConfirmDialog
        open={batchTarget !== null}
        dialogKey={`public-plaza-batch-${batchTarget ?? 'none'}`}
        title={
          batchTarget === 'public'
            ? t('common:profileOwner.publishAllBtn')
            : t('common:profileOwner.hideAllBtn')
        }
        description={
          batchTarget === 'public'
            ? t('common:publicPlaza.batchPublicConfirmDesc', { count: items.length })
            : t('common:publicPlaza.batchPrivateConfirmDesc', { count: items.length })
        }
        tone={batchTarget === 'private' ? 'danger' : 'primary'}
        onCancel={() => setBatchTarget(null)}
        onConfirm={() => void handleConfirmBatch()}
      />

      {shareState ? (
        <ShareItemModal
          open
          onClose={() => setShareState(null)}
          kind="match"
          clientId={shareState.item.clientId}
          itemTitle={shareState.item.title || shareState.item.scriptName}
          match={shareState.match}
          initialVisibility={shareState.item.visibility}
          onVisibilityChanged={(next) => {
            setItems((prev) =>
              prev.map((x) =>
                x.clientId === shareState.item.clientId ? { ...x, visibility: next } : x,
              ),
            )
          }}
        />
      ) : null}
    </div>
  )
}
