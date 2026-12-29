import {
  PLAYER_TABLE_PRESETS,
  type MakerComponentsConfig,
  type PlayerTablePreset,
} from '@/lib/maker/types'

export interface ComponentsTabProps {
  components: MakerComponentsConfig
  publishedSlug?: string
  locale: 'zh-CN' | 'en'
  onChange: (patch: Partial<MakerComponentsConfig>) => void
}

function ToggleRow({
  label,
  desc,
  checked,
  onToggle,
  testId,
}: {
  label: string
  desc?: string
  checked: boolean
  onToggle: (next: boolean) => void
  testId?: string
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-2 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--ink)]">{label}</div>
        {desc ? <div className="mt-0.5 text-[10px] text-[var(--ink-muted)]">{desc}</div> : null}
      </div>
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(e) => onToggle(e.target.checked)}
        className="mt-0.5 accent-[var(--accent)]"
      />
    </label>
  )
}

export function ComponentsTab({
  components,
  publishedSlug,
  locale,
  onChange,
}: ComponentsTabProps) {
  const hintChoices = ['可能', '中毒·醉酒', '疯狂', '处决']

  const toggleHintTag = (tag: string) => {
    const exists = components.bottomHintTags.includes(tag)
    onChange({
      bottomHintTags: exists
        ? components.bottomHintTags.filter((t) => t !== tag)
        : [...components.bottomHintTags, tag],
    })
  }

  const handleTablePreset = (preset: PlayerTablePreset) => {
    if (preset === 'custom') {
      onChange({ backPlayerTablePreset: 'custom' })
      return
    }
    onChange({
      backPlayerTablePreset: preset,
      backPlayerTableRows: PLAYER_TABLE_PRESETS[preset].map((r) => ({ ...r })),
    })
  }

  return (
    <div className="space-y-2.5 overflow-y-auto p-3">
      <ToggleRow
        label={locale === 'en' ? 'Night-Order Side Strips' : '左右夜晚顺序竖条'}
        desc={locale === 'en' ? 'First & Other nights icons on front page' : '在正面两侧展示首夜/其他夜行动序'}
        checked={components.showNightStrips}
        onToggle={(v) => onChange({ showNightStrips: v })}
      />
      <ToggleRow
        label={locale === 'en' ? 'Author & Player Badge' : '右上角作者与人数徽章'}
        checked={components.showAuthorBadge}
        onToggle={(v) => onChange({ showAuthorBadge: v })}
      />
      <ToggleRow
        label={locale === 'en' ? 'Top Notice Banner' : '顶部说明牌'}
        desc={locale === 'en' ? 'Show custom rules or promoted Fabled role' : '展示特殊规则或置顶的传奇/私货规则'}
        checked={components.showTopNotice}
        onToggle={(v) => onChange({ showTopNotice: v })}
      />
      {components.showTopNotice ? (
        <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2">
          <input
            value={components.topNoticeTitle}
            onChange={(e) => onChange({ topNoticeTitle: e.target.value })}
            placeholder={locale === 'en' ? 'Title' : '标题'}
            className="input-field w-full py-1 text-xs"
          />
          <textarea
            rows={2}
            value={components.topNoticeText}
            onChange={(e) => onChange({ topNoticeText: e.target.value })}
            placeholder={locale === 'en' ? 'Notice details…' : '输入特别规则说明…'}
            className="input-field w-full text-xs"
          />
        </div>
      ) : null}

      <ToggleRow
        label={locale === 'en' ? 'Bottom Rule Hints' : '底部规则提示框'}
        checked={components.showBottomHints}
        onToggle={(v) => onChange({ showBottomHints: v })}
      />
      {components.showBottomHints ? (
        <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2">
          <div className="flex flex-wrap gap-1">
            {hintChoices.map((tag) => {
              const active = components.bottomHintTags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleHintTag(tag)}
                  className={`rounded border px-2 py-0.5 text-[10px] ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[#FBF8F0]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                  }`}
                >
                  {tag}
                </button>
              )
            })}
          </div>
          <input
            value={components.bottomHintCustomText}
            onChange={(e) => onChange({ bottomHintCustomText: e.target.value })}
            placeholder={locale === 'en' ? 'Custom footer hint…' : '自定义提示文案…'}
            className="input-field w-full py-1 text-xs"
          />
        </div>
      ) : null}

      <ToggleRow
        testId="maker-toggle-night-order-page"
        label={locale === 'en' ? '3rd Page: Night-Order Sheet' : '第 3 页：说书人完整夜序表'}
        desc={locale === 'en' ? 'Dedicated printable storyteller night guide' : '为说书人单独生成一页可打印夜序提示'}
        checked={components.showNightOrderPage}
        onToggle={(v) => onChange({ showNightOrderPage: v })}
      />

      {/* Back Player Table Preset */}
      <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
        <div className="text-xs font-semibold text-[var(--ink)]">
          {locale === 'en' ? 'Back Player Count Table' : '背面人数配置表'}
        </div>
        <select
          value={components.backPlayerTablePreset}
          onChange={(e) => handleTablePreset(e.target.value as PlayerTablePreset)}
          className="input-field w-full py-1 text-xs"
        >
          <option value="standard">{locale === 'en' ? 'Standard 7–15+' : '标准 7–15+'}</option>
          <option value="teensyville">{locale === 'en' ? 'Teensyville 5–6' : '汀希维尔 5–6'}</option>
          <option value="full">{locale === 'en' ? 'Full 5–15+' : '完整 5–15+'}</option>
          <option value="large">{locale === 'en' ? 'Large 15–20+' : '超大型 15–20+'}</option>
          <option value="custom">{locale === 'en' ? 'Custom' : '自定义'}</option>
        </select>
      </div>

      {/* Back QR Code */}
      <ToggleRow
        testId="maker-toggle-back-qr"
        label={locale === 'en' ? 'Back Cover QR Code' : '背面剧本二维码'}
        desc={publishedSlug ? `/maker/s/${publishedSlug}` : (locale === 'en' ? 'Links to published page or custom URL' : '发布后自动绑定扫码页，或填自定义网址')}
        checked={components.showBackQrCode}
        onToggle={(v) => onChange({ showBackQrCode: v })}
      />
      {components.showBackQrCode ? (
        <div className="space-y-1.5 rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2">
          <select
            value={components.backQrMode}
            onChange={(e) => onChange({ backQrMode: e.target.value as 'published' | 'custom' })}
            className="input-field w-full py-1 text-xs"
          >
            <option value="published">{locale === 'en' ? 'Published share link' : '已发布扫码链接'}</option>
            <option value="custom">{locale === 'en' ? 'Custom URL' : '自定义网址'}</option>
          </select>
          {components.backQrMode === 'custom' ? (
            <input
              value={components.backQrCustomUrl}
              onChange={(e) => onChange({ backQrCustomUrl: e.target.value })}
              placeholder="https://..."
              className="input-field w-full py-1 text-xs"
            />
          ) : null}
          <input
            value={components.backQrLabel}
            onChange={(e) => onChange({ backQrLabel: e.target.value })}
            placeholder={locale === 'en' ? 'Caption under QR' : '二维码下方说明'}
            className="input-field w-full py-1 text-xs"
          />
        </div>
      ) : null}

      {/* Footer Credit */}
      <ToggleRow
        label={locale === 'en' ? 'Footer Site Credit' : '页脚站点署名'}
        desc={locale === 'en' ? 'Toggleable or customizable' : '默认开启，可自由关闭或改写'}
        checked={components.showFooterCredit}
        onToggle={(v) => onChange({ showFooterCredit: v })}
      />
      {components.showFooterCredit ? (
        <input
          value={components.footerCreditText}
          onChange={(e) => onChange({ footerCreditText: e.target.value })}
          className="input-field w-full py-1 text-xs"
        />
      ) : null}
    </div>
  )
}
