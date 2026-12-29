import {
  PLAYER_TABLE_PRESETS,
  type MakerDraft,
  type MakerRoleItem,
  type MakerSelection,
  type PlayerTablePreset,
} from '@/lib/maker/types'
import { IconClose, IconPlus, IconUpload } from '../MakerIcons'
import { MakerSwitch } from '../MakerPrimitives'
import { ElementInspectorPanel } from './ElementInspectorPanels'

export interface ContentPropertiesTabProps {
  draft: MakerDraft
  selection: MakerSelection | null
  locale: 'zh-CN' | 'en'
  onUpdateDraft: (updater: (prev: MakerDraft) => MakerDraft) => void
  onOpenRoleEditor: (role: MakerRoleItem) => void
  onSelect?: (sel: MakerSelection) => void
  onJumpToTitleArt?: () => void
  onJumpToLayoutStyle?: () => void
  onNotify: (msg: string) => void
}

const MODULE_CHIPS: readonly { kind: MakerSelection['kind']; zh: string; en: string }[] = [
  { kind: 'script', zh: '剧本', en: 'Script' },
  { kind: 'ornament', zh: '角饰', en: 'Frame' },
  { kind: 'logo', zh: 'Logo', en: 'Logo' },
  { kind: 'title', zh: '标题', en: 'Title' },
  { kind: 'author-badge', zh: '作者', en: 'Meta' },
  { kind: 'role-list', zh: '角色卡', en: 'Cards' },
  { kind: 'role-icons', zh: '图标', en: 'Icons' },
  { kind: 'divider', zh: '分割线', en: 'Divider' },
  { kind: 'night-strips', zh: '夜序条', en: 'Strips' },
  { kind: 'top-notice', zh: '规则牌', en: 'Rule' },
  { kind: 'bottom-hints', zh: '机制', en: 'Terms' },
  { kind: 'front-qr', zh: '二维码', en: 'QR' },
]

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function ContentPropertiesTab({
  draft,
  selection,
  locale,
  onUpdateDraft,
  onOpenRoleEditor,
  onSelect,
  onJumpToTitleArt,
  onJumpToLayoutStyle,
  onNotify,
}: ContentPropertiesTabProps) {
  const activeKind = selection?.kind ?? 'script'
  const moduleStrip = onSelect ? (
    <div className="mb-3 flex flex-wrap gap-1 border-b border-[var(--line)] pb-2.5">
      {MODULE_CHIPS.map((chip) => {
        const active = activeKind === chip.kind
        return (
          <button
            key={chip.kind}
            type="button"
            data-testid={`maker-chip-${chip.kind}`}
            onClick={() => onSelect({ kind: chip.kind } as MakerSelection)}
            className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
              active
                ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                : 'bg-[var(--bg-elevated)] text-[var(--ink-muted)] ring-1 ring-[var(--line)] hover:text-[var(--ink)]'
            }`}
          >
            {locale === 'en' ? chip.en : chip.zh}
          </button>
        )
      })}
    </div>
  ) : null

  if (
    selection &&
    (selection.kind === 'ornament' ||
      selection.kind === 'logo' ||
      selection.kind === 'title' ||
      selection.kind === 'author-badge' ||
      selection.kind === 'role-list' ||
      selection.kind === 'role-icons' ||
      selection.kind === 'divider' ||
      selection.kind === 'night-strips' ||
      selection.kind === 'top-notice' ||
      selection.kind === 'bottom-hints' ||
      selection.kind === 'front-qr' ||
      selection.kind === 'footer-credit')
  ) {
    return (
      <div className="h-full overflow-y-auto p-3 text-[12px]">
        {moduleStrip}
        <ElementInspectorPanel
          draft={draft}
          selection={selection}
          locale={locale}
          onUpdateDraft={onUpdateDraft}
          onSelect={onSelect}
          onJumpToTitleArt={onJumpToTitleArt}
          onJumpToLayoutStyle={onJumpToLayoutStyle}
          onNotify={onNotify}
        />
      </div>
    )
  }
  const selectedRole =
    selection?.kind === 'role'
      ? draft.roles.find((r) => r.id === selection.roleId) ?? null
      : null

  if (selectedRole) {
    const patchRole = (patch: Partial<MakerRoleItem>) => {
      onUpdateDraft((prev) => ({
        ...prev,
        roles: prev.roles.map((r) => (r.id === selectedRole.id ? { ...r, ...patch } : r)),
      }))
    }

    return (
      <div className="h-full space-y-4 overflow-y-auto p-3 text-[12px]">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-[var(--ink)]">
            {locale === 'en' ? 'Selected Role' : '当前角色'}
          </h3>
          <button
            type="button"
            onClick={() => onOpenRoleEditor(selectedRole)}
            className="text-[12px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Full Editor' : '完整编辑'}
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Name' : '角色名称'}</span>
          <input
            value={selectedRole.name}
            onChange={(e) => patchRole({ name: e.target.value })}
            className="input-field h-9 w-full rounded-lg text-[12px]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Ability' : '能力描述'}</span>
          <textarea
            rows={4}
            value={selectedRole.ability}
            onChange={(e) => patchRole({ ability: e.target.value })}
            className="input-field w-full rounded-lg text-[12px] leading-relaxed"
          />
        </label>

        <MakerSwitch
          label={locale === 'en' ? 'Modifies Setup (❦)' : '改变初始配置 (❦)'}
          checked={Boolean(selectedRole.setup)}
          onChange={(v) => patchRole({ setup: v })}
        />

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'First Night' : '首夜权重'}</span>
            <input
              type="number"
              value={selectedRole.firstNight ?? 0}
              onChange={(e) => patchRole({ firstNight: Number(e.target.value) || 0 })}
              className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Other Night' : '其他夜权重'}</span>
            <input
              type="number"
              value={selectedRole.otherNight ?? 0}
              onChange={(e) => patchRole({ otherNight: Number(e.target.value) || 0 })}
              className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Icon URL' : '角色图标'}</span>
          <div className="flex items-center gap-1.5">
            <input
              value={selectedRole.imageUrl ?? ''}
              onChange={(e) => patchRole({ imageUrl: e.target.value, imageDataUrl: undefined })}
              placeholder="https://"
              className="input-field h-8 min-w-0 flex-1 rounded-md text-[11px]"
            />
            <label className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
              <IconUpload size={12} />
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const dataUrl = await readImageFileAsDataUrl(file)
                  patchRole({ imageDataUrl: dataUrl })
                  e.target.value = ''
                }}
              />
            </label>
          </div>
          <div className="space-y-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Icon Scale' : '单图标缩放'}</span>
              <div className="flex items-center gap-2">
                <span>{(selectedRole.iconScale ?? 1).toFixed(2)}×</span>
                <button
                  type="button"
                  onClick={() =>
                    patchRole({
                      iconScale: undefined,
                      iconOffsetX: undefined,
                      iconOffsetY: undefined,
                      imageDataUrl: undefined,
                    })
                  }
                  className="text-[10px] text-[var(--accent)] hover:underline"
                >
                  {locale === 'en' ? 'Reset' : '恢复默认'}
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.4}
              step={0.05}
              value={selectedRole.iconScale ?? 1}
              onChange={(e) => patchRole({ iconScale: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                  <span>X</span>
                  <span>{selectedRole.iconOffsetX ?? 0}px</span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={selectedRole.iconOffsetX ?? 0}
                  onChange={(e) => patchRole({ iconOffsetX: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                  <span>Y</span>
                  <span>{selectedRole.iconOffsetY ?? 0}px</span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={selectedRole.iconOffsetY ?? 0}
                  onChange={(e) => patchRole({ iconOffsetY: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--line)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--ink)]">{locale === 'en' ? 'Jinxes' : '相克规则'}</span>
            <button
              type="button"
              onClick={() =>
                patchRole({
                  jinxes: [
                    ...(selectedRole.jinxes ?? []),
                    { targetName: '目标角色', reason: '说明相克效果', official: false },
                  ],
                })
              }
              className="inline-flex items-center gap-0.5 text-[11px] text-[var(--accent)] hover:underline"
            >
              <IconPlus size={12} />
              <span>{locale === 'en' ? 'Add' : '新增'}</span>
            </button>
          </div>
          {(selectedRole.jinxes ?? []).map((j, idx) => (
            <div key={idx} className="space-y-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  value={j.targetName}
                  onChange={(e) => {
                    const next = [...(selectedRole.jinxes ?? [])]
                    next[idx] = { ...j, targetName: e.target.value }
                    patchRole({ jinxes: next })
                  }}
                  placeholder="相克角色名"
                  className="input-field h-7 min-w-0 flex-1 rounded-md text-[11px]"
                />
                <button
                  type="button"
                  aria-label="删除相克"
                  onClick={() =>
                    patchRole({ jinxes: (selectedRole.jinxes ?? []).filter((_, i) => i !== idx) })
                  }
                  className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                >
                  <IconClose size={13} />
                </button>
              </div>
              <textarea
                rows={2}
                value={j.reason}
                onChange={(e) => {
                  const next = [...(selectedRole.jinxes ?? [])]
                  next[idx] = { ...j, reason: e.target.value }
                  patchRole({ jinxes: next })
                }}
                className="input-field w-full rounded-md text-[11px]"
              />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (selection?.kind === 'back-cover') {
    const rows = draft.design.components.backPlayerTableRows
    const updateCell = (idx: number, key: keyof (typeof rows)[number], value: string) => {
      const next = rows.map((r, i) => (i === idx ? { ...r, [key]: value } : r))
      onUpdateDraft((prev) => ({
        ...prev,
        design: {
          ...prev.design,
          components: {
            ...prev.design.components,
            backPlayerTablePreset: 'custom',
            backPlayerTableRows: next,
          },
        },
      }))
    }
    return (
      <div className="h-full space-y-4 overflow-y-auto p-3 text-[12px]">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Back Cover Table' : '背面人数表'}
        </h3>
        <select
          value={draft.design.components.backPlayerTablePreset}
          onChange={(e) => {
            const p = e.target.value as PlayerTablePreset
            if (p === 'custom') return
            onUpdateDraft((prev) => ({
              ...prev,
              design: {
                ...prev.design,
                components: {
                  ...prev.design.components,
                  backPlayerTablePreset: p,
                  backPlayerTableRows: PLAYER_TABLE_PRESETS[p].map((r) => ({ ...r })),
                },
              },
            }))
          }}
          className="input-field h-9 w-full rounded-lg text-[12px]"
        >
          <option value="standard">标准 7–15+</option>
          <option value="teensyville">汀希维尔 5–6</option>
          <option value="full">完整 5–15+</option>
          <option value="large">超大型 15–20+</option>
          <option value="custom">自定义</option>
        </select>

        <div className="space-y-1.5">
          <div className="grid grid-cols-5 gap-1 text-center text-[10px] text-[var(--ink-muted)]">
            <span>人数</span><span>镇民</span><span>外来</span><span>爪牙</span><span>恶魔</span>
          </div>
          {rows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-5 gap-1">
              {(['players', 'townsfolk', 'outsiders', 'minions', 'demons'] as const).map((field) => (
                <input
                  key={field}
                  value={row[field]}
                  onChange={(e) => updateCell(idx, field, e.target.value)}
                  className="input-field h-7 rounded-md px-1 text-center text-[11px] tabular-nums"
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    )
  }

  // Default: Script Metadata Editor
  return (
    <div className="h-full space-y-4 overflow-y-auto p-3 text-[12px]">
      {moduleStrip}
      <h3 className="text-[13px] font-medium text-[var(--ink)]">
        {locale === 'en' ? 'Script Info' : '剧本信息'}
      </h3>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Title' : '剧本名称'}</span>
        <input
          data-testid="maker-title-input"
          value={draft.title}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, title: e.target.value }))}
          className="input-field h-9 w-full rounded-lg text-[13px]"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Subtitle' : '副标题 / 英文名'}</span>
        <input
          value={draft.subtitle}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
          className="input-field h-9 w-full rounded-lg text-[12px]"
        />
      </label>

      <div className="grid grid-cols-3 gap-2">
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Author' : '作者署名'}</span>
          <input
            value={draft.author}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, author: e.target.value }))}
            placeholder="署名"
            className="input-field h-8 w-full rounded-md px-2 text-[12px]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Version' : '版本号'}</span>
          <input
            value={draft.version ?? ''}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, version: e.target.value }))}
            placeholder="v1.0"
            className="input-field h-8 w-full rounded-md px-2 text-[12px] tabular-nums"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Players' : '推荐人数'}</span>
          <input
            value={draft.playerCountLabel}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, playerCountLabel: e.target.value }))}
            placeholder="7-15人"
            className="input-field h-8 w-full rounded-md px-2 text-[12px] tabular-nums"
          />
        </label>
      </div>

      <div className="space-y-1.5">
        <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Script Logo' : '剧本 Logo'}</span>
        <div className="flex items-center gap-1.5">
          <input
            value={draft.logoUrl}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, logoUrl: e.target.value }))}
            placeholder="https://"
            className="input-field h-8 min-w-0 flex-1 rounded-md text-[11px]"
          />
          <label className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
            <IconUpload size={12} />
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                const dataUrl = await readImageFileAsDataUrl(file)
                onUpdateDraft((prev) => ({ ...prev, logoUrl: dataUrl }))
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Almanac URL' : '百科 / 指南链接'}</span>
        <input
          value={draft.almanacUrl}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, almanacUrl: e.target.value }))}
          placeholder="https://"
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
      </label>
    </div>
  )
}
