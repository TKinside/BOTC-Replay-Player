import {
  hydrateMakerDesign,
  type MakerDraft,
  type MakerFrontQrPosition,
  type MakerLogoFrame,
  type MakerLogoPosition,
  type MakerMechanicsCardStyle,
  type MakerMechanicsMode,
  type MakerMetaBadgePosition,
  type MakerMetaBadgeStyle,
  type MakerNoticePosition,
  type MakerNoticeStyle,
  type MakerSelection,
} from '@/lib/maker/types'
import { IconUpload } from '../MakerIcons'
import { MakerSwitch } from '../MakerPrimitives'

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (next: T) => void
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-[11px] text-[var(--ink-muted)]">{label}</span>
      <div
        className="grid gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5"
        style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 4)}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`h-7 rounded-md px-1 text-[11px] transition-colors ${
                active
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function OffsetControls({
  offsetX,
  offsetY,
  locale,
  onChange,
}: {
  offsetX: number
  offsetY: number
  locale: 'zh-CN' | 'en'
  onChange: (x: number, y: number) => void
}) {
  const dirty = offsetX !== 0 || offsetY !== 0
  return (
    <div className="space-y-2 border-t border-[var(--line)] pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Position Offset' : '位置微调 (X / Y)'}
        </span>
        {dirty ? (
          <button
            type="button"
            onClick={() => onChange(0, 0)}
            className="text-[11px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Reset' : '复位偏移'}
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>X</span>
            <span>{offsetX}px</span>
          </div>
          <input
            type="range"
            min={-120}
            max={120}
            step={2}
            value={offsetX}
            onChange={(e) => onChange(Number(e.target.value), offsetY)}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>Y</span>
            <span>{offsetY}px</span>
          </div>
          <input
            type="range"
            min={-120}
            max={120}
            step={2}
            value={offsetY}
            onChange={(e) => onChange(offsetX, Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
      </div>
    </div>
  )
}

export function ElementInspectorPanel({
  draft,
  selection,
  locale,
  onUpdateDraft,
  onJumpToTitleArt,
  onJumpToLayoutStyle,
}: {
  draft: MakerDraft
  selection: MakerSelection
  locale: 'zh-CN' | 'en'
  onUpdateDraft: (updater: (prev: MakerDraft) => MakerDraft) => void
  onJumpToTitleArt?: () => void
  onJumpToLayoutStyle?: () => void
}) {
  const design = hydrateMakerDesign(draft.design)
  const { elements, roleStyle } = design

  const updateElements = (
    updater: (prev: typeof elements) => typeof elements,
  ) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, elements: updater(hd.elements) } }
    })
  }

  const updateRoleStyle = (patch: Partial<typeof roleStyle>) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, roleStyle: { ...hd.roleStyle, ...patch } } }
    })
  }

  if (selection.kind === 'logo') {
    const lg = elements.logo
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-logo">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Script Logo' : '剧本 Logo 设置'}
        </h3>
        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Logo URL / Upload' : '图标地址或上传'}</span>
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
        <SegmentedRow<MakerLogoPosition>
          label={locale === 'en' ? 'Position' : 'Logo 位置'}
          value={lg.position}
          options={[
            { id: 'left', label: locale === 'en' ? 'Left' : '左侧' },
            { id: 'top', label: locale === 'en' ? 'Top' : '上方' },
            { id: 'right', label: locale === 'en' ? 'Right' : '右侧' },
            { id: 'logo-only', label: locale === 'en' ? 'Only' : '仅Logo' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, logo: { ...el.logo, position } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Logo Size' : 'Logo 尺寸'}</span>
            <span>{lg.size}px</span>
          </div>
          <input
            type="range"
            min={36}
            max={140}
            step={2}
            value={lg.size}
            onChange={(e) => updateElements((el) => ({ ...el, logo: { ...el.logo, size: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <SegmentedRow<MakerLogoFrame>
          label={locale === 'en' ? 'Frame Style' : '边框样式'}
          value={lg.frame}
          options={[
            { id: 'none', label: locale === 'en' ? 'None' : '无框' },
            { id: 'circle', label: locale === 'en' ? 'Circle' : '圆形徽章' },
            { id: 'crest', label: locale === 'en' ? 'Crest' : '雕版双框' },
          ]}
          onChange={(frame) => updateElements((el) => ({ ...el, logo: { ...el.logo, frame } }))}
        />
        <OffsetControls
          offsetX={lg.offsetX}
          offsetY={lg.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, logo: { ...el.logo, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'title') {
    const tf = elements.titleOffset
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-title">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Title & Subtitle' : '标题与副标题'}
        </h3>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Title' : '剧本名称'}</span>
          <input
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
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Title Size' : '标题字号'}</span>
            <span>{design.titleArt.fontSize}px</span>
          </div>
          <input
            type="range"
            min={26}
            max={80}
            value={design.titleArt.fontSize}
            onChange={(e) =>
              onUpdateDraft((prev) => {
                const hd = hydrateMakerDesign(prev.design)
                return { ...prev, design: { ...hd, titleArt: { ...hd.titleArt, fontSize: Number(e.target.value) } } }
              })
            }
            className="w-full accent-[var(--accent)]"
          />
        </label>
        {onJumpToTitleArt ? (
          <button
            type="button"
            onClick={onJumpToTitleArt}
            className="btn-secondary h-8 w-full rounded-lg text-[12px]"
          >
            {locale === 'en' ? 'Open Title Fonts & Effects' : '前往标题字体与字效设置'}
          </button>
        ) : null}
        <OffsetControls
          offsetX={tf.offsetX}
          offsetY={tf.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, titleOffset: { offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'author-badge') {
    const mb = elements.metaBadge
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-meta-badge">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Author, Version & Players' : '作者、版本号与人数'}
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Author' : '作者署名'}</span>
            <input
              value={draft.author}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, author: e.target.value }))}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Version' : '版本号'}</span>
            <input
              data-testid="maker-version-input"
              value={draft.version ?? ''}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, version: e.target.value }))}
              placeholder="v1.0"
              className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Players Label' : '推荐人数'}</span>
          <input
            value={draft.playerCountLabel}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, playerCountLabel: e.target.value }))}
            placeholder="7-15人"
            className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
          />
        </label>
        <MakerSwitch
          label={locale === 'en' ? 'Show Version Tag' : '显示版本号'}
          checked={mb.showVersion}
          onChange={(showVersion) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, showVersion } }))}
        />
        <SegmentedRow<MakerMetaBadgePosition>
          label={locale === 'en' ? 'Slot Position' : '位置槽位'}
          value={mb.position}
          options={[
            { id: 'top-right', label: locale === 'en' ? 'Top-R' : '右上' },
            { id: 'under-title', label: locale === 'en' ? 'Center' : '题下' },
            { id: 'top-left', label: locale === 'en' ? 'Top-L' : '左上' },
            { id: 'footer', label: locale === 'en' ? 'Footer' : '页脚' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, position } }))}
        />
        <SegmentedRow<MakerMetaBadgeStyle>
          label={locale === 'en' ? 'Badge Style' : '徽章样式'}
          value={mb.style}
          options={[
            { id: 'plain', label: locale === 'en' ? 'Plain' : '纯文字' },
            { id: 'pill', label: locale === 'en' ? 'Pill' : '细框胶囊' },
            { id: 'seal', label: locale === 'en' ? 'Seal' : '雕版印章' },
          ]}
          onChange={(style) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, style } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '徽章字号'}</span>
            <span>{mb.fontSize}px</span>
          </div>
          <input
            type="range"
            min={8.5}
            max={18}
            step={0.5}
            value={mb.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={mb.offsetX}
          offsetY={mb.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'role-list') {
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-role-list">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Role Cards & Dividers' : '角色卡片与分割样式'}
        </h3>
        <SegmentedRow
          label={locale === 'en' ? 'Card Backing' : '角色卡片底纹'}
          value={roleStyle.cardStyle}
          options={[
            { id: 'none', label: locale === 'en' ? 'None' : '无' },
            { id: 'soft-tint', label: locale === 'en' ? 'Tint' : '柔底条' },
            { id: 'framed-card', label: locale === 'en' ? 'Card' : '细边卡' },
            { id: 'ribbon', label: locale === 'en' ? 'Ribbon' : '纸带' },
          ]}
          onChange={(cardStyle) => updateRoleStyle({ cardStyle })}
        />
        <SegmentedRow
          label={locale === 'en' ? 'Faction Divider' : '阵营分割样式'}
          value={roleStyle.dividerStyle}
          options={[
            { id: 'diamond', label: locale === 'en' ? 'Dia' : '菱形' },
            { id: 'double-rule', label: locale === 'en' ? 'Line' : '双线' },
            { id: 'pill', label: locale === 'en' ? 'Pill' : '色带' },
            { id: 'crest', label: locale === 'en' ? 'Crest' : '花饰' },
          ]}
          onChange={(dividerStyle) => updateRoleStyle({ dividerStyle })}
        />
        <MakerSwitch
          label={locale === 'en' ? 'Semantic Keyword Coloring' : '能力关键词着色'}
          description={locale === 'en' ? 'Highlights good/evil/night/status' : '轻高亮善良、邪恶、夜晚与状态词'}
          checked={roleStyle.semanticHighlight}
          onChange={(semanticHighlight) => updateRoleStyle({ semanticHighlight })}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Role Name Delta' : '角色名字号增量'}</span>
            <span>+{roleStyle.nameSizeDelta.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={-1}
            max={5}
            step={0.2}
            value={roleStyle.nameSizeDelta}
            onChange={(e) => updateRoleStyle({ nameSizeDelta: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Ability Size Adjust' : '能力正文字号微调'}</span>
            <span>{roleStyle.abilitySizeDelta >= 0 ? '+' : ''}{roleStyle.abilitySizeDelta.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={-2.5}
            max={4.5}
            step={0.2}
            value={roleStyle.abilitySizeDelta}
            onChange={(e) => updateRoleStyle({ abilitySizeDelta: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Card Padding' : '卡片上下内边距'}</span>
            <span>{roleStyle.cardPadY}px</span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={roleStyle.cardPadY}
            onChange={(e) => updateRoleStyle({ cardPadY: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        {onJumpToLayoutStyle ? (
          <button type="button" onClick={onJumpToLayoutStyle} className="btn-secondary h-8 w-full rounded-lg text-[12px]">
            {locale === 'en' ? 'Open Full Layout Controls' : '前往完整版式与护底调节'}
          </button>
        ) : null}
      </div>
    )
  }

  if (selection.kind === 'top-notice') {
    const nt = elements.topNotice
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-notice">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Custom Rule Plaque' : '自定义规则 / 私货牌'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Rule Plaque' : '显示规则牌'}
          checked={design.components.showTopNotice}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showTopNotice: v } } }
            })
          }
        />
        <input
          value={design.components.topNoticeTitle}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, topNoticeTitle: e.target.value } } }
            })
          }
          placeholder="规则牌标题"
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
        <textarea
          rows={3}
          value={design.components.topNoticeText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, topNoticeText: e.target.value } } }
            })
          }
          placeholder="填写剧本特别规则或私货商人说明"
          className="input-field w-full rounded-md text-[12px]"
        />
        <SegmentedRow<MakerNoticePosition>
          label={locale === 'en' ? 'Placement' : '摆放位置'}
          value={nt.position}
          options={[
            { id: 'top', label: locale === 'en' ? 'Top' : '顶部通栏' },
            { id: 'top-right', label: locale === 'en' ? 'Float-R' : '右上浮牌' },
            { id: 'bottom', label: locale === 'en' ? 'Bottom' : '角色下方' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, position } }))}
        />
        <SegmentedRow<MakerNoticeStyle>
          label={locale === 'en' ? 'Plaque Style' : '牌面风格'}
          value={nt.style}
          options={[
            { id: 'engraved', label: locale === 'en' ? 'Engraved' : '雕版框' },
            { id: 'parchment', label: locale === 'en' ? 'Paper' : '羊皮卡' },
            { id: 'banner', label: locale === 'en' ? 'Banner' : '横幅' },
          ]}
          onChange={(style) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, style } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '文字大小'}</span>
            <span>{nt.fontSize}px</span>
          </div>
          <input
            type="range"
            min={8.5}
            max={15}
            step={0.5}
            value={nt.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={nt.offsetX}
          offsetY={nt.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'bottom-hints') {
    const mc = elements.mechanics
    const tags = ['可能', '中毒·醉酒', '疯狂', '处决', '* 首个夜晚']
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-mechanics">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Mechanics Explanation' : '底部机制解释区'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Mechanics Area' : '显示机制说明区'}
          checked={design.components.showBottomHints}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showBottomHints: v } } }
            })
          }
        />
        <SegmentedRow<MakerMechanicsMode>
          label={locale === 'en' ? 'Display Mode' : '显示形式'}
          value={mc.mode}
          options={[
            { id: 'tags', label: locale === 'en' ? 'Tag Bar' : '精简标签' },
            { id: 'card', label: locale === 'en' ? 'Glossary' : '解释卡片' },
          ]}
          onChange={(mode) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, mode } }))}
        />
        {mc.mode === 'card' ? (
          <SegmentedRow<MakerMechanicsCardStyle>
            label={locale === 'en' ? 'Card Style' : '卡片样式'}
            value={mc.cardStyle}
            options={[
              { id: 'engraved', label: locale === 'en' ? 'Engraved' : '雕版' },
              { id: 'tinted', label: locale === 'en' ? 'Tinted' : '淡染' },
              { id: 'minimal', label: locale === 'en' ? 'Minimal' : '细线' },
            ]}
            onChange={(cardStyle) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, cardStyle } }))}
          />
        ) : null}
        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Included Terms' : '显示词条'}</span>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const active = design.components.bottomHintTags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    onUpdateDraft((prev) => {
                      const hd = hydrateMakerDesign(prev.design)
                      const nextTags = active
                        ? hd.components.bottomHintTags.filter((t) => t !== tag)
                        : [...hd.components.bottomHintTags, tag]
                      return { ...prev, design: { ...hd, components: { ...hd.components, bottomHintTags: nextTags } } }
                    })
                  }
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
        </div>
        <input
          value={design.components.bottomHintCustomText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, bottomHintCustomText: e.target.value } } }
            })
          }
          placeholder="自定义补充说明"
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '文字大小'}</span>
            <span>{mc.fontSize.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={8}
            max={13}
            step={0.5}
            value={mc.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={mc.offsetX}
          offsetY={mc.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'front-qr') {
    const qr = elements.frontQr
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-front-qr">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Front QR Stamp' : '正面二维码徽章'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Front QR' : '在正面显示二维码'}
          checked={qr.enabled}
          onChange={(enabled) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, enabled } }))}
        />
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Target URL (Almanac)' : '扫码目标链接（历书/指南）'}</span>
          <input
            value={draft.almanacUrl}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, almanacUrl: e.target.value }))}
            placeholder="https://..."
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Caption' : '底部文字'}</span>
          <input
            value={qr.label}
            onChange={(e) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, label: e.target.value } }))}
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <SegmentedRow<MakerFrontQrPosition>
          label={locale === 'en' ? 'Corner' : '摆放角落'}
          value={qr.position}
          options={[
            { id: 'top-right', label: locale === 'en' ? 'Top-R' : '右上' },
            { id: 'top-left', label: locale === 'en' ? 'Top-L' : '左上' },
            { id: 'bottom-right', label: locale === 'en' ? 'Bot-R' : '右下' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, position } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Size' : '二维码尺寸'}</span>
            <span>{qr.size}px</span>
          </div>
          <input
            type="range"
            min={38}
            max={96}
            step={2}
            value={qr.size}
            onChange={(e) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, size: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={qr.offsetX}
          offsetY={qr.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'footer-credit') {
    return (
      <div className="space-y-4 text-[12px]">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Footer Credit' : '页脚署名'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Footer Credit' : '显示页脚署名'}
          checked={design.components.showFooterCredit}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showFooterCredit: v } } }
            })
          }
        />
        <input
          value={design.components.footerCreditText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, footerCreditText: e.target.value } } }
            })
          }
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
      </div>
    )
  }

  return null
}
