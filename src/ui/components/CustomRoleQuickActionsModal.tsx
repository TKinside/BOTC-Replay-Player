import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type {
  CustomQuickActionTiming,
  CustomRoleQuickAction,
  RoleDef,
} from '@/domain'
import {
  parseCustomQuickActionTemplate,
  renderCustomQuickActionTemplate,
  type CustomTemplateTokenKind,
} from '@/lib/customRoleQuickActions'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'
import { RoleIcon } from './RoleIcon'

export interface CustomRoleQuickActionsModalProps {
  open: boolean
  scriptName: string
  role: RoleDef | null
  allScriptRoles: readonly RoleDef[]
  actions: readonly CustomRoleQuickAction[]
  saving?: boolean
  onClose: () => void
  onSave: (actions: CustomRoleQuickAction[]) => Promise<void> | void
}

const TOKEN_CHIPS: readonly { kind: CustomTemplateTokenKind; token: string }[] = [
  { kind: 'actor', token: '{actor}' },
  { kind: 'target', token: '{target}' },
  { kind: 'players', token: '{players}' },
  { kind: 'role', token: '{role}' },
  { kind: 'number', token: '{number}' },
  { kind: 'text', token: '{text}' },
]

const TIMING_OPTIONS: readonly CustomQuickActionTiming[] = [
  'any',
  'first-night',
  'other-nights',
  'day',
]

function makeActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `qa-${crypto.randomUUID().slice(0, 8)}`
  }
  return `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function ModalBody({
  scriptName,
  role,
  allScriptRoles,
  actions,
  saving = false,
  onClose,
  onSave,
}: Omit<CustomRoleQuickActionsModalProps, 'open'> & { role: RoleDef }) {
  const { locale, t } = useLocale()
  const isPresent = useIsPresent()
  const closeRef = useRef<HTMLButtonElement>(null)
  const templateRef = useRef<HTMLTextAreaElement>(null)
  const [items, setItems] = useState<CustomRoleQuickAction[]>(() =>
    actions.map((item) => ({ ...item })),
  )
  const [editingId, setEditingId] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [template, setTemplate] = useState('{actor}')
  const [timing, setTiming] = useState<CustomQuickActionTiming>('any')
  const [oncePerGame, setOncePerGame] = useState(false)
  const [localSaving, setLocalSaving] = useState(false)

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  const localizedRole = localizeRoleName(role, locale)
  const parsedDraft = useMemo(
    () => parseCustomQuickActionTemplate(template, locale),
    [template, locale],
  )
  const previewDraft = useMemo(() => {
    const clean = template.trim()
    if (!clean) return ''
    return renderCustomQuickActionTemplate(clean, {
      actorToken: locale === 'en' ? `1 (${localizedRole})` : `1号玩家(${localizedRole})`,
      roles: allScriptRoles,
      locale,
      previewMode: true,
    })
  }, [template, locale, localizedRole, allScriptRoles])

  const canSaveForm = Boolean(label.trim() && template.trim())
  const busy = saving || localSaving

  function resetForm() {
    setEditingId(null)
    setLabel('')
    setTemplate('{actor}')
    setTiming('any')
    setOncePerGame(false)
  }

  function insertToken(token: string) {
    const el = templateRef.current
    if (!el) {
      setTemplate((cur) => `${cur}${token}`)
      return
    }
    const start = el.selectionStart ?? template.length
    const end = el.selectionEnd ?? start
    const next = `${template.slice(0, start)}${token}${template.slice(end)}`
    setTemplate(next)
    const nextPos = start + token.length
    window.requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(nextPos, nextPos)
    })
  }

  async function persistList(nextItems: CustomRoleQuickAction[]) {
    setItems(nextItems)
    setLocalSaving(true)
    try {
      await onSave(nextItems)
    } finally {
      setLocalSaving(false)
    }
  }

  function buildFormEntry(): CustomRoleQuickAction {
    return {
      id: editingId ?? makeActionId(),
      label: label.trim().slice(0, 80),
      template: template.trim().slice(0, 600),
      ...(timing !== 'any' ? { timing } : {}),
      ...(oncePerGame ? { oncePerGame: true } : {}),
    }
  }

  async function handleSaveForm() {
    if (!canSaveForm || busy) return
    const entry = buildFormEntry()
    const nextItems = editingId
      ? items.map((it) => (it.id === editingId ? entry : it))
      : [...items, entry]
    await persistList(nextItems)
    resetForm()
  }

  async function handleDone() {
    if (busy) return
    if (canSaveForm) {
      const entry = buildFormEntry()
      const nextItems = editingId
        ? items.map((it) => (it.id === editingId ? entry : it))
        : [...items, entry]
      await persistList(nextItems)
    }
    onClose()
  }

  async function handleMove(index: number, delta: -1 | 1) {
    if (busy) return
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = items.slice()
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    await persistList(next)
  }

  async function handleDelete(id: string) {
    if (busy) return
    const next = items.filter((it) => it.id !== id)
    if (editingId === id) resetForm()
    await persistList(next)
  }

  function startEdit(item: CustomRoleQuickAction) {
    setEditingId(item.id)
    setLabel(item.label)
    setTemplate(item.template)
    setTiming(item.timing ?? 'any')
    setOncePerGame(Boolean(item.oncePerGame))
  }

  function timingLabel(val: CustomQuickActionTiming): string {
    switch (val) {
      case 'first-night':
        return t('editor:customQuickActions.timingFirstNight')
      case 'other-nights':
        return t('editor:customQuickActions.timingOtherNights')
      case 'day':
        return t('editor:customQuickActions.timingDay')
      default:
        return t('editor:customQuickActions.timingAny')
    }
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-[60]"
      backdropTestId="custom-qa-backdrop"
      testId="custom-qa-modal"
      ariaLabel={t('editor:customQuickActions.title', { role: localizedRole })}
      onBackdropClick={() => {
        if (!busy) onClose()
      }}
      panelClassName="grimoire-sheet flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden shadow-lg outline-none"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-panel)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <RoleIcon role={role} size={28} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="heading-card truncate">
                {t('editor:customQuickActions.title', { role: localizedRole })}
              </h3>
              <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]">
                {scriptName}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {t('editor:customQuickActions.subtitle')}
            </p>
          </div>
        </div>
        <button
          ref={closeRef}
          type="button"
          data-testid="custom-qa-close-btn"
          disabled={busy}
          onClick={onClose}
          className="btn-ghost min-h-8 shrink-0 px-2.5 text-xs"
        >
          {t('common:actions.close')}
        </button>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4">
        {role.ability ? (
          <p className="rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-panel)]/65 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {role.ability}
          </p>
        ) : null}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[var(--ink)]">
              {t('editor:customQuickActions.listTitle', { count: items.length })}
            </h4>
          </div>
          {items.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] px-3 py-3 text-center text-xs text-[var(--ink-muted)]">
              {t('editor:customQuickActions.emptyList')}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {items.map((item, idx) => (
                <li
                  key={item.id}
                  data-testid={`custom-qa-item-${idx}`}
                  className={`rounded-[2px] border px-3 py-2 text-xs ${
                    editingId === item.id
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--ink)]">
                          {item.label}
                        </span>
                        {item.timing && item.timing !== 'any' ? (
                          <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                            {timingLabel(item.timing)}
                          </span>
                        ) : null}
                        {item.oncePerGame ? (
                          <span className="rounded-[2px] border border-[var(--accent-soft)]/45 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--accent-soft)]">
                            {t('editor:customQuickActions.onceBadge')}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 break-all font-mono text-[11px] text-[var(--ink-muted)]">
                        {item.template}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || idx === 0}
                        aria-label={t('editor:customQuickActions.moveUp')}
                        onClick={() => void handleMove(idx, -1)}
                        className="btn-ghost min-h-7 px-1.5 text-[11px] disabled:opacity-35"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={busy || idx === items.length - 1}
                        aria-label={t('editor:customQuickActions.moveDown')}
                        onClick={() => void handleMove(idx, 1)}
                        className="btn-ghost min-h-7 px-1.5 text-[11px] disabled:opacity-35"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`custom-qa-edit-${idx}`}
                        onClick={() => startEdit(item)}
                        className="btn-ghost min-h-7 px-2 text-[11px]"
                      >
                        {t('common:actions.edit')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`custom-qa-delete-${idx}`}
                        onClick={() => void handleDelete(item.id)}
                        className="btn-ghost-danger min-h-7 px-2 text-[11px] text-[var(--danger)]"
                      >
                        {t('common:actions.delete')}
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[var(--ink)]">
              {editingId
                ? t('editor:customQuickActions.formEditTitle')
                : t('editor:customQuickActions.formAddTitle')}
            </h4>
            {editingId ? (
              <button
                type="button"
                onClick={resetForm}
                className="btn-ghost min-h-7 px-2 text-[11px]"
              >
                {t('editor:customQuickActions.cancelEdit')}
              </button>
            ) : null}
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-muted)]">
                {t('editor:customQuickActions.labelField')}
              </label>
              <input
                type="text"
                maxLength={80}
                data-testid="custom-qa-label-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('editor:customQuickActions.labelPlaceholder')}
                className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
            </div>

            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.templateField')}
                </label>
                <span className="text-[10px] text-[var(--ink-muted)]">
                  {parsedDraft.isStatic
                    ? t('editor:customQuickActions.modeStaticHint')
                    : t('editor:customQuickActions.modeSlotHint', {
                        count: parsedDraft.slots.length,
                      })}
                </span>
              </div>
              <div className="mb-1.5 flex flex-wrap gap-1">
                {TOKEN_CHIPS.map((chip) => (
                  <button
                    key={chip.kind}
                    type="button"
                    data-testid={`custom-qa-token-${chip.kind}`}
                    onClick={() => insertToken(chip.token)}
                    className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--brass)]"
                  >
                    + {t(`editor:customQuickActions.tokens.${chip.kind}`)}
                  </button>
                ))}
              </div>
              <textarea
                ref={templateRef}
                rows={3}
                maxLength={600}
                data-testid="custom-qa-template-input"
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                placeholder={t('editor:customQuickActions.templatePlaceholder')}
                className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
              <p className="mt-1 text-[10px] leading-relaxed text-[var(--ink-muted)]">
                {t('editor:customQuickActions.syntaxTip')}
              </p>
            </div>

            {previewDraft ? (
              <div className="rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px]">
                <span className="mr-1.5 text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.previewLabel')}
                </span>
                <span className="text-[var(--ink)]">{previewDraft}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('editor:customQuickActions.timingLabel')}
                </span>
                {TIMING_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={timing === opt}
                    onClick={() => setTiming(opt)}
                    className={`rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
                      timing === opt
                        ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {timingLabel(opt)}
                  </button>
                ))}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)]">
                <input
                  type="checkbox"
                  data-testid="custom-qa-once-checkbox"
                  checked={oncePerGame}
                  onChange={(e) => setOncePerGame(e.target.checked)}
                />
                <span>{t('editor:customQuickActions.oncePerGameLabel')}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={!canSaveForm || busy}
                data-testid="custom-qa-save-btn"
                onClick={() => void handleSaveForm()}
                className="btn-secondary min-h-8 px-3 text-xs font-medium"
              >
                {editingId
                  ? t('editor:customQuickActions.updateItemBtn')
                  : t('editor:customQuickActions.addItemBtn')}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-panel)] px-4 py-2.5">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:customQuickActions.scopeNote')}
        </span>
        <button
          type="button"
          disabled={busy}
          data-testid="custom-qa-done-btn"
          onClick={() => void handleDone()}
          className="btn-primary min-h-8 px-3.5 text-xs"
        >
          {t('editor:customQuickActions.doneBtn')}
        </button>
      </div>
    </GrimoireDialogSurface>
  )
}

/**
 * Per-script & per-role modal for authoring free-template quick actions with placeholders.
 */
export function CustomRoleQuickActionsModal({
  open,
  role,
  ...rest
}: CustomRoleQuickActionsModalProps) {
  return (
    <AnimatePresence>
      {open && role ? (
        <ModalBody key={`${rest.scriptName}:${role.id}`} role={role} {...rest} />
      ) : null}
    </AnimatePresence>
  )
}
