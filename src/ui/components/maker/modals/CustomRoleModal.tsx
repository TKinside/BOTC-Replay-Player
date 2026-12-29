import { useEffect, useState } from 'react'
import type { MakerRoleItem, MakerRoleTeam } from '@/lib/maker/types'
import { IconClose } from '../MakerIcons'

export interface CustomRoleModalProps {
  open: boolean
  editingRole: MakerRoleItem | null
  locale: 'zh-CN' | 'en'
  onClose: () => void
  onSave: (role: MakerRoleItem) => void
}

export function CustomRoleModal({
  open,
  editingRole,
  locale,
  onClose,
  onSave,
}: CustomRoleModalProps) {
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [enName, setEnName] = useState('')
  const [team, setTeam] = useState<MakerRoleTeam>('townsfolk')
  const [ability, setAbility] = useState('')
  const [setup, setSetup] = useState(false)
  const [firstNight, setFirstNight] = useState('0')
  const [firstNightReminder, setFirstNightReminder] = useState('')
  const [otherNight, setOtherNight] = useState('0')
  const [otherNightReminder, setOtherNightReminder] = useState('')
  const [remindersText, setRemindersText] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!open) return
    if (editingRole) {
      setId(editingRole.id)
      setName(editingRole.name)
      setEnName(editingRole.enName ?? '')
      setTeam(editingRole.team)
      setAbility(editingRole.ability)
      setSetup(Boolean(editingRole.setup))
      setFirstNight(String(editingRole.firstNight ?? 0))
      setFirstNightReminder(editingRole.firstNightReminder ?? '')
      setOtherNight(String(editingRole.otherNight ?? 0))
      setOtherNightReminder(editingRole.otherNightReminder ?? '')
      setRemindersText((editingRole.reminders ?? []).join(', '))
      setImageUrl(editingRole.imageUrl ?? '')
      setImageDataUrl(editingRole.imageDataUrl)
    } else {
      setId(`custom_${Date.now().toString(36)}`)
      setName('')
      setEnName('')
      setTeam('townsfolk')
      setAbility('')
      setSetup(false)
      setFirstNight('0')
      setFirstNightReminder('')
      setOtherNight('0')
      setOtherNightReminder('')
      setRemindersText('')
      setImageUrl('')
      setImageDataUrl(undefined)
    }
  }, [editingRole, open])

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const cleanId = (id.trim().toLowerCase().replace(/[^a-z0-9_]/g, '') || `custom_${Date.now().toString(36)}`)
    onSave({
      id: cleanId,
      name: name.trim(),
      enName: enName.trim() || undefined,
      team,
      ability: ability.trim(),
      setup,
      firstNight: Number(firstNight) || 0,
      firstNightReminder: firstNightReminder.trim() || undefined,
      otherNight: Number(otherNight) || 0,
      otherNightReminder: otherNightReminder.trim() || undefined,
      reminders: remindersText
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
      imageUrl: imageUrl.trim() || undefined,
      imageDataUrl,
      jinxes: editingRole?.jinxes,
      isCustom: true,
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1812]/55 p-4 backdrop-blur-[2px]">
      <form
        onSubmit={handleSubmit}
        data-testid="maker-custom-role-modal"
        className="grimoire-card flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden"
      >
        <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <h3 className="font-manuscript text-base font-semibold text-[var(--ink)]">
            {editingRole
              ? (locale === 'en' ? 'Edit Role' : '编辑角色')
              : (locale === 'en' ? 'New Custom Role' : '新建自制角色')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'en' ? 'Close' : '关闭'}
            className="rounded p-1 text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-desk)]/60 hover:text-[var(--ink)]"
          >
            <IconClose size={16} />
          </button>
        </header>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Role Name *' : '角色名称 *'}</span>
              <input
                data-testid="maker-custom-role-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-field w-full py-1 text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'English Name' : '英文名'}</span>
              <input value={enName} onChange={(e) => setEnName(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Role ID' : '角色 ID'}</span>
              <input value={id} onChange={(e) => setId(e.target.value)} className="input-field w-full py-1 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Team' : '阵营类型'}</span>
              <select
                value={team}
                onChange={(e) => setTeam(e.target.value as MakerRoleTeam)}
                className="input-field w-full py-1 text-xs"
              >
                <option value="townsfolk">镇民 (Townsfolk)</option>
                <option value="outsider">外来者 (Outsider)</option>
                <option value="minion">爪牙 (Minion)</option>
                <option value="demon">恶魔 (Demon)</option>
                <option value="traveler">旅行者 (Traveller)</option>
                <option value="fabled">传奇 (Fabled)</option>
                <option value="loric">奇遇 (Loric)</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Ability Text' : '能力描述（[...] 会自动高亮）'}</span>
            <textarea
              data-testid="maker-custom-role-ability"
              rows={3}
              value={ability}
              onChange={(e) => setAbility(e.target.value)}
              className="input-field w-full text-xs"
            />
          </label>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={setup} onChange={(e) => setSetup(e.target.checked)} className="accent-[var(--accent)]" />
            <span>{locale === 'en' ? 'Modifies Setup (❦)' : '改变初始配置（显示 ❦ 标记）'}</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'First Night Order' : '首夜顺位 (0=不醒)'}</span>
              <input type="number" value={firstNight} onChange={(e) => setFirstNight(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Other Night Order' : '其他夜顺位 (0=不醒)'}</span>
              <input type="number" value={otherNight} onChange={(e) => setOtherNight(e.target.value)} className="input-field w-full py-1 text-xs" />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'First Night Reminder' : '首夜说书人提醒'}</span>
            <input value={firstNightReminder} onChange={(e) => setFirstNightReminder(e.target.value)} className="input-field w-full py-1 text-xs" />
          </label>

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Other Night Reminder' : '其他夜说书人提醒'}</span>
            <input value={otherNightReminder} onChange={(e) => setOtherNightReminder(e.target.value)} className="input-field w-full py-1 text-xs" />
          </label>

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Reminders (comma-separated)' : '提示标记（逗号分隔）'}</span>
            <input value={remindersText} onChange={(e) => setRemindersText(e.target.value)} className="input-field w-full py-1 text-xs" />
          </label>

          <div className="space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Icon URL / Upload' : '角色图标（URL 或上传）'}</span>
            <div className="flex items-center gap-2">
              <input
                value={imageUrl}
                onChange={(e) => { setImageUrl(e.target.value); setImageDataUrl(undefined) }}
                placeholder="https://..."
                className="input-field min-w-0 flex-1 py-1 text-xs"
              />
              <label className="btn-secondary shrink-0 cursor-pointer px-2.5 py-1 text-[11px]">
                {locale === 'en' ? 'Upload' : '上传'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const reader = new FileReader()
                    reader.onload = () => setImageDataUrl(String(reader.result))
                    reader.readAsDataURL(file)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          </div>
        </div>

        <footer className="flex justify-end gap-2 border-t border-[var(--line)] px-4 py-2.5">
          <button type="button" onClick={onClose} className="btn-secondary px-3 py-1.5 text-xs">
            {locale === 'en' ? 'Cancel' : '取消'}
          </button>
          <button type="submit" data-testid="maker-custom-role-save" className="btn-primary px-4 py-1.5 text-xs">
            {locale === 'en' ? 'Save Role' : '保存角色'}
          </button>
        </footer>
      </form>
    </div>
  )
}
