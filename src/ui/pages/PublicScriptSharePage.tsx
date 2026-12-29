import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { lookupMakerCatalogRole } from '@/lib/maker/catalog'
import { parseTownsquareToMakerDraftFields } from '@/lib/maker/jsonCodec'
import { sanitizeMakerFilename, triggerBlobDownload } from '@/lib/maker/exportCapture'
import { MAKER_TEAM_ORDER, type MakerRoleItem, type MakerRoleTeam } from '@/lib/maker/types'
import { fetchPublicCommunityScriptBySlug, type MakerCommunityScriptDetail } from '../lib/makerApi'
import { useAuth } from '../hooks/useAuth'
import { useScriptMakerGate } from '../hooks/useDesktopOnlyGate'
import { useLocale } from '../hooks/useLocale'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { requestAuthModal } from '../lib/authApi'

const TEAM_NAMES: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅行者',
  fabled: '传奇角色',
  loric: '奇遇角色',
}

const TEAM_COLORS: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '#26547C',
  outsider: '#2D6B66',
  minion: '#9B4828',
  demon: '#8E2A2A',
  traveler: '#6B4C7A',
  fabled: '#8F6A1E',
  loric: '#3B6E4C',
}

/** Public read-only landing page for printed script QR codes (`/maker/s/:slug`). */
export function PublicScriptSharePage() {
  const { slug } = useParams<{ slug: string }>()
  const { locale } = useLocale()
  const auth = useAuth()
  const makerAllowed = useScriptMakerGate()

  const [item, setItem] = useState<MakerCommunityScriptDetail | null>(null)
  const [roles, setRoles] = useState<MakerRoleItem[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!slug) {
      setNotFound(true)
      setLoading(false)
      return
    }
    setLoading(true)
    void fetchPublicCommunityScriptBySlug(slug)
      .then((detail) => {
        if (cancelled) return
        if (!detail) {
          setNotFound(true)
          return
        }
        setItem(detail)
        try {
          setRoles(parseTownsquareToMakerDraftFields(detail.scriptJson, lookupMakerCatalogRole).roles)
        } catch {
          setRoles([])
        }
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  if (loading) {
    return <GrimoireSkeleton variant="panel" label={locale === 'en' ? 'Loading script…' : '正在加载剧本…'} />
  }

  if (notFound || !item) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <div className="grimoire-card relative p-8">
          <TarotCornerBrackets />
          <h2 className="font-manuscript text-xl font-semibold text-[var(--ink)]">
            {locale === 'en' ? 'Script not found' : '未找到该公开剧本'}
          </h2>
          <p className="mt-2 text-xs text-[var(--ink-muted)]">
            {locale === 'en' ? 'The script may have been removed or hidden.' : '该剧本可能已被作者下架或链接有误。'}
          </p>
          <div className="mt-5">
            <Link to="/" className="btn-secondary px-4 py-2 text-xs">
              {locale === 'en' ? 'Back Home' : '返回首页'}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const handleActionGate = (action: () => void) => {
    if (!auth.user) {
      requestAuthModal({ tab: 'login' })
      return
    }
    if (!makerAllowed) {
      window.alert('剧本工坊目前为实验性内测功能，暂未对当前账号开放。')
      return
    }
    action()
  }

  return (
    <div
      data-testid="public-script-share-page"
      className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6"
    >
      <div className="grimoire-card relative flex flex-col gap-5 p-5 sm:flex-row sm:p-6">
        <TarotCornerBrackets />
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt={item.title}
            className="mx-auto h-56 w-40 shrink-0 rounded border border-[var(--line)] object-cover sm:mx-0"
          />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div>
            <p className="font-manuscript text-[11px] tracking-[0.18em] text-[var(--brass)] uppercase">
              {item.subtitle || 'BLOOD ON THE CLOCKTOWER SCRIPT'}
            </p>
            <h1 className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)]">
              {item.title}
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {item.authorName || item.authorDisplayName} · {item.playerCountLabel} · {roles.length} 角色 · 浏览 {item.viewCount}
            </p>
            {item.summary ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--ink)]/90">{item.summary}</p>
            ) : null}
            {item.tags.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <span key={tag} className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                handleActionGate(() => {
                  triggerBlobDownload(
                    new Blob([item.scriptJson], { type: 'application/json;charset=utf-8' }),
                    `${sanitizeMakerFilename(item.title)}.json`,
                  )
                })
              }
              className="btn-secondary px-3.5 py-1.5 text-xs"
            >
              {locale === 'en' ? 'Download JSON' : '下载 JSON'}
            </button>
            <button
              type="button"
              onClick={() => handleActionGate(() => { window.location.href = '/maker' })}
              className="btn-primary px-3.5 py-1.5 text-xs"
            >
              {locale === 'en' ? 'Open in Studio' : '进入工坊二创'}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile-friendly role list */}
      <div className="space-y-4">
        {MAKER_TEAM_ORDER.map((team) => {
          const group = roles.filter((r) => r.team === team)
          if (group.length === 0) return null
          return (
            <section key={team} className="grimoire-card p-4">
              <h2
                className="font-manuscript border-b border-[var(--line)] pb-1.5 text-sm font-semibold tracking-[0.12em]"
                style={{ color: TEAM_COLORS[team] }}
              >
                {TEAM_NAMES[team]} ({group.length})
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {group.map((role) => (
                  <div key={role.id} className="flex items-start gap-2.5">
                    {role.imageDataUrl || role.imageUrl ? (
                      <img
                        src={role.imageDataUrl || role.imageUrl}
                        alt={role.name}
                        className="size-10 shrink-0 rounded-full border border-[var(--line)] bg-white/80 object-contain"
                      />
                    ) : (
                      <div
                        className="flex size-10 shrink-0 items-center justify-center rounded-full border text-xs font-bold"
                        style={{ color: TEAM_COLORS[team], borderColor: `${TEAM_COLORS[team]}55` }}
                      >
                        {role.name.slice(0, 1)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold" style={{ color: TEAM_COLORS[team] }}>
                        {role.name}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink)]/90">
                        {role.ability}
                      </p>
                      {role.jinxes && role.jinxes.length > 0 ? (
                        <div className="mt-1 space-y-0.5">
                          {role.jinxes.map((j, idx) => (
                            <p key={idx} className="text-[11px] text-[var(--ink-muted)]">
                              <strong className="text-[var(--accent)]">与{j.targetName}相克：</strong>
                              {j.reason}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

export default PublicScriptSharePage
