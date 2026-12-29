import { alignNightOrderToOfficial, diagnoseNightOrderMismatches } from '@/lib/maker/nightOrder'
import {
  PLAYER_TABLE_PRESETS,
  type MakerDraft,
  type MakerRoleItem,
  type MakerSelection,
  type PlayerTablePreset,
} from '@/lib/maker/types'

export interface ContentPropertiesTabProps {
  draft: MakerDraft
  selection: MakerSelection | null
  locale: 'zh-CN' | 'en'
  onUpdateDraft: (updater: (prev: MakerDraft) => MakerDraft) => void
  onOpenRoleEditor: (role: MakerRoleItem) => void
  onNotify: (msg: string) => void
}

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
  onNotify,
}: ContentPropertiesTabProps) {
  const selectedRole =
    selection?.kind === 'role'
      ? draft.roles.find((r) => r.id === selection.roleId) ?? null
      : null

  const mismatches = diagnoseNightOrderMismatches(draft.roles)

  if (selectedRole) {
    const patchRole = (patch: Partial<MakerRoleItem>) => {
      onUpdateDraft((prev) => ({
        ...prev,
        roles: prev.roles.map((r) => (r.id === selectedRole.id ? { ...r, ...patch } : r)),
      }))
    }

    return (
      <div className="space-y-3 overflow-y-auto p-3 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-[var(--ink)]">
            {locale === 'en' ? 'Selected Role' : '当前角色属性'}
          </h3>
          <button
            type="button"
            onClick={() => onOpenRoleEditor(selectedRole)}
            className="text-[11px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Full Editor' : '完整编辑'}
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Name' : '角色名称'}</span>
          <input
            value={selectedRole.name}
            onChange={(e) => patchRole({ name: e.target.value })}
            className="input-field w-full py-1 text-xs"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Ability' : '能力描述'}</span>
          <textarea
            rows={4}
            value={selectedRole.ability}
            onChange={(e) => patchRole({ ability: e.target.value })}
            className="input-field w-full text-xs"
          />
        </label>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={Boolean(selectedRole.setup)}
            onChange={(e) => patchRole({ setup: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span>{locale === 'en' ? 'Modifies Setup (❦)' : '改变初始配置 (❦)'}</span>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'First Night #' : '首夜权重'}</span>
            <input
              type="number"
              value={selectedRole.firstNight ?? 0}
              onChange={(e) => patchRole({ firstNight: Number(e.target.value) || 0 })}
              className="input-field w-full py-1 text-xs"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Other Night #' : '其他夜权重'}</span>
            <input
              type="number"
              value={selectedRole.otherNight ?? 0}
              onChange={(e) => patchRole({ otherNight: Number(e.target.value) || 0 })}
              className="input-field w-full py-1 text-xs"
            />
          </label>
        </div>

        <div className="space-y-1">
          <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Icon URL or Upload' : '图标链接或上传'}</span>
          <input
            value={selectedRole.imageUrl ?? ''}
            onChange={(e) => patchRole({ imageUrl: e.target.value, imageDataUrl: undefined })}
            placeholder="https://..."
            className="input-field w-full py-1 text-xs"
          />
          <label className="btn-secondary mt-1 inline-block cursor-pointer px-2.5 py-1 text-[11px]">
            {locale === 'en' ? 'Upload Icon' : '上传本地图标'}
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

        <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--ink)]">{locale === 'en' ? 'Jinxes' : '相克规则'}</span>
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
              className="text-[11px] text-[var(--accent)] hover:underline"
            >
              + {locale === 'en' ? 'Add' : '新增'}
            </button>
          </div>
          {(selectedRole.jinxes ?? []).map((j, idx) => (
            <div key={idx} className="space-y-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2">
              <div className="flex items-center gap-1">
                <input
                  value={j.targetName}
                  onChange={(e) => {
                    const next = [...(selectedRole.jinxes ?? [])]
                    next[idx] = { ...j, targetName: e.target.value }
                    patchRole({ jinxes: next })
                  }}
                  placeholder="相克角色名"
                  className="input-field min-w-0 flex-1 py-0.5 text-[11px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    patchRole({ jinxes: (selectedRole.jinxes ?? []).filter((_, i) => i !== idx) })
                  }
                  className="px-1 text-[#8E3B36]"
                >
                  ×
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
                className="input-field w-full text-[11px]"
              />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (selection?.kind === 'night-strips') {
    return (
      <div className="space-y-3 overflow-y-auto p-3 text-xs">
        <h3 className="font-semibold text-[var(--ink)]">
          {locale === 'en' ? 'Night-Order Strips' : '夜晚顺序竖条设置'}
        </h3>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Minion Info Slot' : '爪牙信息位置'}</span>
            <input
              type="number"
              min={1}
              max={40}
              value={draft.design.nightOrder.minionInfoPos}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  design: {
                    ...prev.design,
                    nightOrder: { ...prev.design.nightOrder, minionInfoPos: Number(e.target.value) || 1 },
                  },
                }))
              }
              className="input-field w-full py-1 text-xs"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Demon Info Slot' : '恶魔信息位置'}</span>
            <input
              type="number"
              min={1}
              max={40}
              value={draft.design.nightOrder.demonInfoPos}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  design: {
                    ...prev.design,
                    nightOrder: { ...prev.design.nightOrder, demonInfoPos: Number(e.target.value) || 2 },
                  },
                }))
              }
              className="input-field w-full py-1 text-xs"
            />
          </label>
        </div>

        <div className="rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2.5">
          {mismatches.length === 0 ? (
            <p className="text-[#35536B]">
              {locale === 'en' ? 'Aligned with official night order.' : '已与官方标准夜序完全一致。'}
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-[#8E3B36]">
                {locale === 'en'
                  ? `${mismatches.length} mismatch(es) vs official order`
                  : `检测到 ${mismatches.length} 处与官方夜序不一致`}
              </p>
              <button
                type="button"
                onClick={() => {
                  const res = alignNightOrderToOfficial(draft.roles)
                  onUpdateDraft((prev) => ({ ...prev, roles: res.roles }))
                  onNotify(
                    locale === 'en'
                      ? `Aligned ${res.updatedCount} roles`
                      : `已对齐 ${res.updatedCount} 个官方角色的夜序`,
                  )
                }}
                className="btn-primary w-full py-1.5 text-xs"
              >
                {locale === 'en' ? 'Align to Official Order' : '一键对齐官方标准夜序'}
              </button>
            </div>
          )}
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
      <div className="space-y-3 overflow-y-auto p-3 text-xs">
        <h3 className="font-semibold text-[var(--ink)]">
          {locale === 'en' ? 'Back Cover & Table' : '背面封底与人数表'}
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
          className="input-field w-full py-1 text-xs"
        >
          <option value="standard">标准 7–15+</option>
          <option value="teensyville">汀希维尔 5–6</option>
          <option value="full">完整 5–15+</option>
          <option value="large">超大型 15–20+</option>
          <option value="custom">自定义</option>
        </select>

        <div className="space-y-1.5">
          {rows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-5 gap-1">
              {(['players', 'townsfolk', 'outsiders', 'minions', 'demons'] as const).map((field) => (
                <input
                  key={field}
                  value={row[field]}
                  onChange={(e) => updateCell(idx, field, e.target.value)}
                  className="input-field px-1 py-0.5 text-center text-[11px]"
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
    <div className="space-y-3 overflow-y-auto p-3 text-xs">
      <h3 className="font-semibold text-[var(--ink)]">
        {locale === 'en' ? 'Script Metadata' : '剧本基本信息'}
      </h3>

      <label className="block space-y-1">
        <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Title' : '剧本名称'}</span>
        <input
          data-testid="maker-title-input"
          value={draft.title}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, title: e.target.value }))}
          className="input-field w-full py-1 text-xs"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Subtitle' : '副标题 / 英文名'}</span>
        <input
          value={draft.subtitle}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
          className="input-field w-full py-1 text-xs"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Author' : '作者署名'}</span>
          <input
            value={draft.author}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, author: e.target.value }))}
            placeholder="TKinside"
            className="input-field w-full py-1 text-xs"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Players' : '推荐人数'}</span>
          <input
            value={draft.playerCountLabel}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, playerCountLabel: e.target.value }))}
            placeholder="7-15人"
            className="input-field w-full py-1 text-xs"
          />
        </label>
      </div>

      <div className="space-y-1">
        <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Script Logo' : '剧本 Logo'}</span>
        <input
          value={draft.logoUrl}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, logoUrl: e.target.value }))}
          placeholder="https://..."
          className="input-field w-full py-1 text-xs"
        />
        <label className="btn-secondary mt-1 inline-block cursor-pointer px-2.5 py-1 text-[11px]">
          {locale === 'en' ? 'Upload Logo' : '上传 Logo'}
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

      <label className="block space-y-1">
        <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Almanac URL' : '百科/指南链接'}</span>
        <input
          value={draft.almanacUrl}
          onChange={(e) => onUpdateDraft((prev) => ({ ...prev, almanacUrl: e.target.value }))}
          placeholder="https://..."
          className="input-field w-full py-1 text-xs"
        />
      </label>
    </div>
  )
}
