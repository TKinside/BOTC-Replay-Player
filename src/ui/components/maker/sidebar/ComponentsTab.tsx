import {
  PLAYER_TABLE_PRESETS,
  type MakerComponentsConfig,
  type MakerMechanicsMode,
  type PlayerTablePreset,
} from '@/lib/maker/types'
import { MakerSwitch } from '../MakerPrimitives'

export interface ComponentsTabProps {
  components: MakerComponentsConfig
  publishedSlug?: string
  mechanicsMode?: MakerMechanicsMode
  frontQrEnabled?: boolean
  showFirstNightStrip?: boolean
  showOtherNightStrip?: boolean
  ornamentEnabled?: boolean
  locale: 'zh-CN' | 'en'
  onChange: (patch: Partial<MakerComponentsConfig>) => void
  onChangeMechanicsMode?: (mode: MakerMechanicsMode) => void
  onToggleFrontQr?: (enabled: boolean) => void
  onToggleFirstNightStrip?: (enabled: boolean) => void
  onToggleOtherNightStrip?: (enabled: boolean) => void
  onToggleOrnament?: (enabled: boolean) => void
}

export function ComponentsTab({
  components,
  publishedSlug,
  mechanicsMode = 'tags',
  frontQrEnabled = false,
  showFirstNightStrip = true,
  showOtherNightStrip = true,
  ornamentEnabled = true,
  locale,
  onChange,
  onChangeMechanicsMode,
  onToggleFrontQr,
  onToggleFirstNightStrip,
  onToggleOtherNightStrip,
  onToggleOrnament,
}: ComponentsTabProps) {
  const hintChoices = ['可能', '中毒·醉酒', '疯狂', '处决', '* 首个夜晚']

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
    <div className="h-full space-y-5 overflow-y-auto p-3">
      {/* Group 1: Front sheet blocks */}
      <section className="space-y-1">
        <div className="mb-1 px-2 text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Front Sheet' : '正面版块'}
        </div>
        <MakerSwitch
          label={locale === 'en' ? 'Night-Order Side Strips' : '夜晚顺序竖条'}
          description={locale === 'en' ? 'Icons along left & right edges' : '两侧显示首夜与其他夜行动序'}
          checked={components.showNightStrips}
          onChange={(v) => onChange({ showNightStrips: v })}
        />
        {components.showNightStrips && (onToggleFirstNightStrip || onToggleOtherNightStrip) ? (
          <div className="mx-2 grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2">
            {onToggleFirstNightStrip ? (
              <button
                type="button"
                onClick={() => onToggleFirstNightStrip(!showFirstNightStrip)}
                className={`h-7 rounded border text-[11px] transition-colors ${
                  showFirstNightStrip
                    ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                    : 'border-[var(--line)] text-[var(--ink-muted)]'
                }`}
              >
                {locale === 'en' ? 'Left: First' : '左侧首夜'}
              </button>
            ) : null}
            {onToggleOtherNightStrip ? (
              <button
                type="button"
                onClick={() => onToggleOtherNightStrip(!showOtherNightStrip)}
                className={`h-7 rounded border text-[11px] transition-colors ${
                  showOtherNightStrip
                    ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                    : 'border-[var(--line)] text-[var(--ink-muted)]'
                }`}
              >
                {locale === 'en' ? 'Right: Other' : '右侧其他夜'}
              </button>
            ) : null}
          </div>
        ) : null}
        {onToggleOrnament ? (
          <MakerSwitch
            testId="maker-toggle-ornament"
            label={locale === 'en' ? 'Corner Ornaments' : '四角装饰'}
            description={locale === 'en' ? 'Decorative SVG corner filigree' : '在四角绘制矢量花饰（点右侧角饰精调）'}
            checked={ornamentEnabled}
            onChange={onToggleOrnament}
          />
        ) : null}
        <MakerSwitch
          label={locale === 'en' ? 'Author & Player Badge' : '作者与人数徽章'}
          checked={components.showAuthorBadge}
          onChange={(v) => onChange({ showAuthorBadge: v })}
        />
        <MakerSwitch
          label={locale === 'en' ? 'Top Notice Banner' : '顶部说明牌'}
          description={locale === 'en' ? 'Custom rules or Fabled banner' : '展示特殊规则或置顶传奇角色'}
          checked={components.showTopNotice}
          onChange={(v) => onChange({ showTopNotice: v })}
        />
        {components.showTopNotice ? (
          <div className="mx-2 mt-1 space-y-2 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
            <input
              value={components.topNoticeTitle}
              onChange={(e) => onChange({ topNoticeTitle: e.target.value })}
              placeholder={locale === 'en' ? 'Title' : '标题'}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
            <textarea
              rows={2}
              value={components.topNoticeText}
              onChange={(e) => onChange({ topNoticeText: e.target.value })}
              placeholder={locale === 'en' ? 'Notice details' : '输入特别规则说明'}
              className="input-field w-full rounded-md text-[12px]"
            />
          </div>
        ) : null}

        <MakerSwitch
          label={locale === 'en' ? 'Bottom Rule Hints' : '底部机制说明'}
          checked={components.showBottomHints}
          onChange={(v) => onChange({ showBottomHints: v })}
        />
        {components.showBottomHints ? (
          <div className="mx-2 mt-1 space-y-2 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
            {onChangeMechanicsMode ? (
              <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
                {([
                  ['tags', locale === 'en' ? 'Tags' : '精简标签'],
                  ['card', locale === 'en' ? 'Glossary' : '解释卡片'],
                ] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    data-testid={`maker-mechanics-mode-${m}`}
                    onClick={() => onChangeMechanicsMode(m)}
                    className={`h-7 whitespace-nowrap rounded text-[11px] transition-colors ${
                      mechanicsMode === m
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {hintChoices.map((tag) => {
                const active = components.bottomHintTags.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleHintTag(tag)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                      active
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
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
              placeholder={locale === 'en' ? 'Custom hint text' : '补充提示文案'}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
          </div>
        ) : null}
        {onToggleFrontQr ? (
          <MakerSwitch
            testId="maker-toggle-front-qr"
            label={locale === 'en' ? 'Front QR Stamp' : '正面二维码徽章'}
            description={locale === 'en' ? 'Corner QR linking almanac or share page' : '角落显示扫码徽章（可在画布点击调整）'}
            checked={frontQrEnabled}
            onChange={onToggleFrontQr}
          />
        ) : null}
      </section>

      {/* Group 2: Back cover & QR */}
      <section className="space-y-2 border-t border-[var(--line)] pt-4">
        <div className="px-2 text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Back Cover' : '背面与二维码'}
        </div>
        <div className="px-2">
          <label className="block space-y-1">
            <span className="text-[12px] text-[var(--ink)]">
              {locale === 'en' ? 'Player Count Table' : '人数阵营配置表'}
            </span>
            <select
              value={components.backPlayerTablePreset}
              onChange={(e) => handleTablePreset(e.target.value as PlayerTablePreset)}
              className="input-field h-8 w-full rounded-md text-[12px]"
            >
              <option value="standard">{locale === 'en' ? 'Standard 7–15+' : '标准 7–15+'}</option>
              <option value="teensyville">{locale === 'en' ? 'Teensyville 5–6' : '汀希维尔 5–6'}</option>
              <option value="full">{locale === 'en' ? 'Full 5–15+' : '完整 5–15+'}</option>
              <option value="large">{locale === 'en' ? 'Large 15–20+' : '超大型 15–20+'}</option>
              <option value="custom">{locale === 'en' ? 'Custom' : '自定义'}</option>
            </select>
          </label>
        </div>
        <MakerSwitch
          testId="maker-toggle-back-qr"
          label={locale === 'en' ? 'Back Cover QR Code' : '背面剧本二维码'}
          description={publishedSlug ? `/maker/s/${publishedSlug}` : (locale === 'en' ? 'Published link or custom URL' : '发布后自动绑定扫码页')}
          checked={components.showBackQrCode}
          onChange={(v) => onChange({ showBackQrCode: v })}
        />
        {components.showBackQrCode ? (
          <div className="mx-2 space-y-2 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5">
            <select
              value={components.backQrMode}
              onChange={(e) => onChange({ backQrMode: e.target.value as 'published' | 'custom' })}
              className="input-field h-8 w-full rounded-md text-[12px]"
            >
              <option value="published">{locale === 'en' ? 'Published share link' : '已发布扫码链接'}</option>
              <option value="custom">{locale === 'en' ? 'Custom URL' : '自定义网址'}</option>
            </select>
            {components.backQrMode === 'custom' ? (
              <input
                value={components.backQrCustomUrl}
                onChange={(e) => onChange({ backQrCustomUrl: e.target.value })}
                placeholder="https://"
                className="input-field h-8 w-full rounded-md text-[12px]"
              />
            ) : null}
            <input
              value={components.backQrLabel}
              onChange={(e) => onChange({ backQrLabel: e.target.value })}
              placeholder={locale === 'en' ? 'Caption under QR' : '二维码下方文字'}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
          </div>
        ) : null}
      </section>

      {/* Group 3: Extra page & credit */}
      <section className="space-y-1 border-t border-[var(--line)] pt-4">
        <div className="mb-1 px-2 text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Extras & Credit' : '附加页与署名'}
        </div>
        <MakerSwitch
          testId="maker-toggle-night-order-page"
          label={locale === 'en' ? 'Storyteller Night-Order Page' : '第 3 页 · 完整夜序表'}
          description={locale === 'en' ? 'Printable night guide' : '为说书人单独生成可打印页'}
          checked={components.showNightOrderPage}
          onChange={(v) => onChange({ showNightOrderPage: v })}
        />
        <MakerSwitch
          label={locale === 'en' ? 'Footer Credit' : '页脚站点署名'}
          checked={components.showFooterCredit}
          onChange={(v) => onChange({ showFooterCredit: v })}
        />
        {components.showFooterCredit ? (
          <div className="px-2 pt-1">
            <input
              value={components.footerCreditText}
              onChange={(e) => onChange({ footerCreditText: e.target.value })}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
          </div>
        ) : null}
      </section>
    </div>
  )
}
