import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  COMMENT_MAX_LENGTH,
  formatSeatBadgeLabel,
  type CommunityCommentItem,
  type CommunityMatchSource,
  type MatchCommentsResponse,
} from '@/lib/communityContent'
import { buildProfilePath } from '@/lib/socialContent'
import {
  deleteCommunityComment,
  fetchMatchComments,
  postMatchComment,
  toggleCommentLike,
  toggleCommentPin,
  updateMatchCommunitySettings,
} from '../../lib/communityApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { UserAvatar } from '../social/UserAvatar'
import { UserGroupBadge } from '../social/UserGroupBadge'

export interface MatchCommentsSectionProps {
  source: CommunityMatchSource
  blindMode?: boolean
  isLoggedIn: boolean
  onRequestAuth?: () => void
  onCommentsChanged?: () => void
}

interface ReplyTarget {
  parentCommentId: string
  replyToUserId: string
  replyToHandle: string
}

function getSourceKey(source: CommunityMatchSource): string {
  return source.kind === 'match'
    ? `match:${source.handle.trim().toLowerCase()}:${source.clientId.trim()}`
    : `share:${source.slug.trim()}:${source.passcode?.trim() ?? ''}`
}

function getMatchClientId(
  source: CommunityMatchSource,
  data: MatchCommentsResponse | null,
): string | null {
  if (source.kind === 'match') return source.clientId.trim() || null
  if (source.matchClientId?.trim()) return source.matchClientId.trim()
  return data?.items[0]?.matchClientId?.trim() || null
}

function formatCommentTime(iso: string, locale: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function updateCommentLikeInTree(
  items: readonly CommunityCommentItem[],
  commentId: string,
  liked: boolean,
  likeCount: number,
): CommunityCommentItem[] {
  return items.map((item) => {
    if (item.id === commentId) {
      return { ...item, likedByMe: liked, likeCount }
    }
    if (item.replies.length > 0) {
      return {
        ...item,
        replies: item.replies.map((reply) =>
          reply.id === commentId
            ? { ...reply, likedByMe: liked, likeCount }
            : reply,
        ),
      }
    }
    return item
  })
}

/**
 * Match comments & one-level nested replies section supporting public matches and share pages.
 * Strictly masks claimed role names in seat badges when `blindMode` is enabled.
 */
export function MatchCommentsSection({
  source,
  blindMode = false,
  isLoggedIn,
  onRequestAuth,
  onCommentsChanged,
}: MatchCommentsSectionProps) {
  const { locale, t } = useLocale()
  const sourceKey = getSourceKey(source)

  const [data, setData] = useState<MatchCommentsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [draft, setDraft] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [replySubmitting, setReplySubmitting] = useState(false)

  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CommunityCommentItem | null>(null)

  const stableSource = useMemo<CommunityMatchSource>(
    () =>
      source.kind === 'match'
        ? { kind: 'match', handle: source.handle, clientId: source.clientId }
        : {
            kind: 'share',
            slug: source.slug,
            passcode: source.passcode,
            matchClientId: source.matchClientId,
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceKey],
  )

  const loadComments = useCallback(
    async (signal?: AbortSignal) => {
      setError(null)
      setLoading(true)
      try {
        const res = await fetchMatchComments(stableSource, signal)
        if (!signal?.aborted) {
          setData(res)
        }
      } catch (err: unknown) {
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : t('common:community.comments.loadFailed'))
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [stableSource, t],
  )

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void loadComments(controller.signal)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [loadComments])

  const matchClientId = getMatchClientId(stableSource, data)

  const handleSubmitTopLevel = async (e: FormEvent) => {
    e.preventDefault()
    if (!isLoggedIn) {
      onRequestAuth?.()
      return
    }
    const cleanBody = draft.trim()
    if (!cleanBody || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await postMatchComment(stableSource, { body: cleanBody })
      setDraft('')
      await loadComments()
      onCommentsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmitReply = async (e: FormEvent) => {
    e.preventDefault()
    if (!replyTarget) return
    if (!isLoggedIn) {
      onRequestAuth?.()
      return
    }
    const cleanBody = replyDraft.trim()
    if (!cleanBody || replySubmitting) return
    setReplySubmitting(true)
    setError(null)
    try {
      await postMatchComment(stableSource, {
        body: cleanBody,
        parentCommentId: replyTarget.parentCommentId,
        replyToUserId: replyTarget.replyToUserId,
      })
      setReplyDraft('')
      setReplyTarget(null)
      await loadComments()
      onCommentsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setReplySubmitting(false)
    }
  }

  const handleToggleLike = async (commentId: string) => {
    if (!isLoggedIn) {
      onRequestAuth?.()
      return
    }
    if (busyId === `like:${commentId}`) return
    setBusyId(`like:${commentId}`)
    setError(null)
    try {
      const res = await toggleCommentLike(commentId)
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: updateCommentLikeInTree(prev.items, commentId, res.liked, res.likeCount),
            }
          : prev,
      )
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleTogglePin = async (item: CommunityCommentItem) => {
    if (busyId === `pin:${item.id}`) return
    setBusyId(`pin:${item.id}`)
    setError(null)
    try {
      await toggleCommentPin(item.id, !item.isPinned)
      await loadComments()
      onCommentsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleToggleCommentsEnabled = async () => {
    if (!data || !matchClientId || busyId === 'toggle-comments') return
    setBusyId('toggle-comments')
    setError(null)
    try {
      await updateMatchCommunitySettings(matchClientId, {
        commentsEnabled: !data.commentsEnabled,
      })
      await loadComments()
      onCommentsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setBusyId(`del:${pendingDelete.id}`)
    setError(null)
    try {
      await deleteCommunityComment(pendingDelete.id)
      setPendingDelete(null)
      await loadComments()
      onCommentsChanged?.()
    } catch (err: unknown) {
      setPendingDelete(null)
      setError(err instanceof Error ? err.message : t('common:community.comments.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const renderIdentityBadge = (item: CommunityCommentItem) => {
    const label = formatSeatBadgeLabel(item.seatBadge, blindMode, locale)
    if (!label) return null
    if (item.seatBadge?.isStoryteller) {
      return (
        <span
          data-testid={`comment-badge-storyteller-${item.id}`}
          className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--accent)]/45 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] leading-tight font-medium text-[var(--accent)]"
        >
          {t('common:community.comments.storytellerBadge')}
        </span>
      )
    }
    return (
      <span
        data-testid={`comment-badge-seat-${item.id}`}
        className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--crystal)]/35 bg-[#E8EEF2] px-1.5 py-0.5 text-[10px] leading-tight font-medium text-[var(--crystal)]"
      >
        {label}
      </span>
    )
  }

  const renderCommentCard = (
    item: CommunityCommentItem,
    topParentId: string,
    isReply: boolean,
  ) => {
    const likeBusy = busyId === `like:${item.id}`
    const pinBusy = busyId === `pin:${item.id}`
    return (
      <article
        key={item.id}
        data-testid={`comment-item-${item.id}`}
        className={
          isReply
            ? 'rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)]/85 p-2.5'
            : `rounded-[2px] border p-3 ${
                item.isPinned
                  ? 'border-[var(--brass)]/65 bg-[#FBF6E8]/75'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/75'
              }`
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Link
              to={buildProfilePath(item.author.handle)}
              className="inline-flex items-center gap-1.5 hover:underline"
            >
              <UserAvatar
                avatarUrl={item.author.avatarUrl}
                displayName={item.author.displayName}
                handle={item.author.handle}
                size={isReply ? 'xs' : 'sm'}
              />
              <span className="text-xs font-semibold text-[var(--ink)]">
                {item.author.displayName}
              </span>
            </Link>
            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
              @{item.author.handle}
            </span>
            <UserGroupBadge badge={item.author.groupBadge} />
            {renderIdentityBadge(item)}
            {item.isPinned && !isReply ? (
              <span
                data-testid={`comment-pinned-badge-${item.id}`}
                className="rounded-[2px] border border-[var(--brass)]/55 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5C22]"
              >
                {t('common:community.comments.pinnedBadge')}
              </span>
            ) : null}
          </div>

          <time
            dateTime={item.createdAt}
            className="shrink-0 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums"
          >
            {formatCommentTime(item.createdAt, locale)}
          </time>
        </div>

        <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--ink)] sm:text-[13px]">
          {isReply && item.replyToUser ? (
            <span className="mr-1.5 font-medium text-[var(--crystal)]">
              {t('common:community.comments.replyToPrefix')} @{item.replyToUser.handle}
            </span>
          ) : null}
          {item.body}
        </p>

        {/* Actions */}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
          <button
            type="button"
            data-testid={`comment-like-btn-${item.id}`}
            aria-pressed={item.likedByMe}
            aria-label={
              item.likedByMe
                ? t('common:community.comments.unlikeAria')
                : t('common:community.comments.likeAria')
            }
            disabled={likeBusy}
            onClick={() => void handleToggleLike(item.id)}
            className={`inline-flex min-h-6 items-center gap-1 rounded-[2px] border px-2 py-0.5 transition-colors tabular-nums ${
              item.likedByMe
                ? 'border-[var(--accent)]/45 bg-[#F4E6E3] font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
            }`}
          >
            <svg
              viewBox="0 0 20 20"
              fill={item.likedByMe ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.6"
              className="size-3.5"
              aria-hidden="true"
            >
              <path d="M10 17.2l-1.2-1.1C4.5 12.2 2 9.9 2 6.8 2 4.4 3.9 2.6 6.2 2.6c1.4 0 2.8.7 3.8 1.9 1-1.2 2.4-1.9 3.8-1.9 2.3 0 4.2 1.8 4.2 4.2 0 3.1-2.5 5.4-6.8 9.3L10 17.2z" />
            </svg>
            <span>{item.likeCount}</span>
          </button>

          {data?.commentsEnabled ? (
            <button
              type="button"
              data-testid={`comment-reply-btn-${item.id}`}
              onClick={() => {
                if (!isLoggedIn) {
                  onRequestAuth?.()
                  return
                }
                setReplyTarget({
                  parentCommentId: topParentId,
                  replyToUserId: item.author.id,
                  replyToHandle: item.author.handle,
                })
                setReplyDraft('')
              }}
              className="px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] hover:underline"
            >
              {t('common:community.comments.replyBtn')}
            </button>
          ) : null}

          {!isReply && data?.canModerate ? (
            <button
              type="button"
              data-testid={`comment-pin-btn-${item.id}`}
              disabled={pinBusy}
              onClick={() => void handleTogglePin(item)}
              className="px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--brass)] hover:underline"
            >
              {item.isPinned
                ? t('common:community.comments.unpinBtn')
                : t('common:community.comments.pinBtn')}
            </button>
          ) : null}

          {item.canDelete ? (
            <button
              type="button"
              data-testid={`comment-delete-btn-${item.id}`}
              disabled={busyId === `del:${item.id}`}
              onClick={() => setPendingDelete(item)}
              className="px-1.5 py-0.5 text-[var(--danger)] hover:underline"
            >
              {t('common:community.comments.deleteBtn')}
            </button>
          ) : null}
        </div>
      </article>
    )
  }

  return (
    <section
      data-testid="match-comments-section"
      aria-label={t('common:community.comments.title')}
      className="grimoire-card relative space-y-3.5 p-4 sm:p-5"
    >
      <TarotCornerBrackets className="z-10" />

      {/* Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="heading-card text-[var(--ink)]">
            {t('common:community.comments.title')}
          </h3>
          {data ? (
            <span
              data-testid="comments-total-count"
              className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums"
            >
              {t('common:community.comments.count', { count: data.totalCount })}
            </span>
          ) : null}
          {data && !data.commentsEnabled ? (
            <span className="rounded-[2px] border border-[var(--accent)]/35 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">
              {t('common:community.comments.disabledLabel')}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {data?.canModerate && matchClientId ? (
            <button
              type="button"
              data-testid="toggle-comments-enabled-btn"
              disabled={busyId === 'toggle-comments'}
              onClick={() => void handleToggleCommentsEnabled()}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {data.commentsEnabled
                ? t('common:community.comments.toggleDisableBtn')
                : t('common:community.comments.toggleEnableBtn')}
            </button>
          ) : null}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments()}
            className="btn-secondary min-h-8 px-2.5 text-xs"
          >
            {t('common:community.comments.refreshBtn')}
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="relative z-10 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}

      {/* Top-level composer or state gate */}
      {data && !data.commentsEnabled ? (
        <p className="relative z-10 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-2 text-xs text-[var(--ink-muted)]">
          {t('common:community.comments.disabledHint')}
        </p>
      ) : !isLoggedIn ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-panel)]/85 px-3 py-2 text-xs">
          <span className="text-[var(--ink-muted)]">
            {t('common:community.comments.guestHint')}
          </span>
          {onRequestAuth ? (
            <button
              type="button"
              data-testid="comments-guest-login-btn"
              onClick={onRequestAuth}
              className="btn-primary min-h-7 px-2.5 text-xs"
            >
              {t('common:community.comments.loginBtn')}
            </button>
          ) : null}
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmitTopLevel(e)} className="relative z-10 space-y-2">
          <textarea
            data-testid="comment-composer-input"
            rows={3}
            maxLength={COMMENT_MAX_LENGTH}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t('common:community.comments.placeholder')}
            className="w-full resize-y rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:text-[13px]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {t('common:community.comments.charCount', {
                count: draft.length,
                max: COMMENT_MAX_LENGTH,
              })}
            </span>
            <button
              type="submit"
              data-testid="comment-submit-btn"
              disabled={submitting || !draft.trim()}
              className="btn-primary min-h-8 px-3 text-xs"
            >
              {submitting
                ? t('common:community.comments.submittingBtn')
                : t('common:community.comments.submitBtn')}
            </button>
          </div>
        </form>
      )}

      {/* Comment list */}
      {loading && !data ? (
        <div className="relative z-10 space-y-2.5">
          {Array.from({ length: 2 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70"
            />
          ))}
        </div>
      ) : !data || data.items.length === 0 ? (
        <p className="relative z-10 py-6 text-center text-xs text-[var(--ink-muted)]">
          {t('common:community.comments.empty')}
        </p>
      ) : (
        <div data-testid="comments-list" className="relative z-10 space-y-3">
          {data.items.map((top) => (
            <div key={top.id} className="space-y-2">
              {renderCommentCard(top, top.id, false)}

              {/* One-level nested replies */}
              {top.replies.length > 0 || replyTarget?.parentCommentId === top.id ? (
                <div className="ml-4 space-y-2 border-l border-[var(--brass)]/35 pl-3 sm:ml-8">
                  {top.replies.map((reply) => renderCommentCard(reply, top.id, true))}

                  {replyTarget?.parentCommentId === top.id ? (
                    <form
                      onSubmit={(e) => void handleSubmitReply(e)}
                      className="space-y-2 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] p-2.5"
                    >
                      <textarea
                        data-testid="comment-reply-input"
                        rows={2}
                        maxLength={COMMENT_MAX_LENGTH}
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        placeholder={t('common:community.comments.replyPlaceholder', {
                          handle: replyTarget.replyToHandle,
                        })}
                        className="w-full resize-y rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                          {t('common:community.comments.charCount', {
                            count: replyDraft.length,
                            max: COMMENT_MAX_LENGTH,
                          })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTarget(null)
                              setReplyDraft('')
                            }}
                            className="btn-ghost min-h-7 px-2 text-[11px]"
                          >
                            {t('common:community.comments.cancelBtn')}
                          </button>
                          <button
                            type="submit"
                            data-testid="comment-reply-submit-btn"
                            disabled={replySubmitting || !replyDraft.trim()}
                            className="btn-primary min-h-7 px-2.5 text-[11px]"
                          >
                            {replySubmitting
                              ? t('common:community.comments.submittingBtn')
                              : t('common:community.comments.replySubmitBtn')}
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      <GrimoireConfirmDialog
        open={Boolean(pendingDelete)}
        dialogKey="community-delete-comment-confirm"
        title={t('common:community.comments.deleteConfirmTitle')}
        description={t('common:community.comments.deleteConfirmDesc')}
        tone="danger"
        busy={Boolean(pendingDelete && busyId === `del:${pendingDelete.id}`)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  )
}
