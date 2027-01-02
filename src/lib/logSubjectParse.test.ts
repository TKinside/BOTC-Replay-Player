import { afterEach, describe, expect, it } from 'vitest'
import type { RoleDef } from '@/domain'
import { setAppLocale } from '@/i18n'
import { parseLogText, type PlayerWithAlignment } from './customTextCompose'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
  getProxyReportPrefixTag,
  isClaimedClauseText,
  isProxyClauseText,
  PROXY_REPORT_PREFIX_TAG,
  PROXY_REPORT_PREFIX_TAG_EN,
  resolveSubjectClauses,
} from './logSubjectParse'

const ROLES: RoleDef[] = [
  { id: 'towncrier', name: '城镇公告员', faction: 'townsfolk', source: 'official' },
  { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
]

const PLAYERS: PlayerWithAlignment[] = [
  { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'towncrier' },
  { id: 'p2', seatIndex: 1, name: '小果', roleId: 'empath' },
  { id: 'p3', seatIndex: 2, name: '夜枭', roleId: 'imp' },
]

describe('logSubjectParse proxy report & claim isolation', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('exports proxy prefix tags and localizes them cleanly', () => {
    expect(PROXY_REPORT_PREFIX_TAG).toBe('【代报】')
    expect(PROXY_REPORT_PREFIX_TAG_EN).toBe('[Proxy]')
    expect(getProxyReportPrefixTag('zh-CN')).toBe('【代报】')
    expect(getProxyReportPrefixTag('en')).toBe('[Proxy]')
    setAppLocale('en', { persist: false })
    expect(getProxyReportPrefixTag()).toBe('[Proxy]')
  })

  it('detects proxy clauses and treats them identically to claimed clauses', () => {
    expect(isProxyClauseText('【代报】@@towncrier 得知了：「是」。')).toBe(true)
    expect(isProxyClauseText('  [Proxy] @@empath learned: 1.')).toBe(true)
    expect(isProxyClauseText(`${CLAIM_PREFIX_TAG}自己是洗衣妇`)).toBe(false)
    expect(isProxyClauseText('死亡了')).toBe(false)

    expect(isClaimedClauseText(`${CLAIM_PREFIX_TAG}死亡了`)).toBe(true)
    expect(isClaimedClauseText(`${CLAIM_PREFIX_TAG_EN} died`)).toBe(true)
    expect(isClaimedClauseText(`${PROXY_REPORT_PREFIX_TAG}死亡了`)).toBe(true)
    expect(isClaimedClauseText(`${PROXY_REPORT_PREFIX_TAG_EN} died`)).toBe(true)
    expect(isClaimedClauseText('死亡了')).toBe(false)
  })

  it('isolates proxy clauses with inner target players from real status/death sync while allowing subsequent sentences', () => {
    const segsZh = parseLogText(
      '@#p1【代报】@#p2死亡了。@#p3死亡了。',
      { roles: ROLES, players: PLAYERS },
    )
    const clausesZh = resolveSubjectClauses(segsZh, ROLES, PLAYERS)
    const realZh = clausesZh.filter((c) => !c.isClaimedAction)
    expect(realZh).toHaveLength(1)
    expect(realZh[0]?.playerIds).toEqual(['p3'])
    expect(realZh[0]?.predicateText).toContain('死亡了')

    const segsProxyRole = parseLogText(
      '@#p1【代报】@#p2（@共情者）中毒了。',
      { roles: ROLES, players: PLAYERS },
    )
    const clausesProxyRole = resolveSubjectClauses(segsProxyRole, ROLES, PLAYERS)
    expect(clausesProxyRole.filter((c) => !c.isClaimedAction)).toEqual([])

    const segsEn = parseLogText(
      '@#p1 [Proxy] @#p2 died. @#p3 died.',
      { roles: ROLES, players: PLAYERS },
    )
    const clausesEn = resolveSubjectClauses(segsEn, ROLES, PLAYERS)
    const realEn = clausesEn.filter((c) => !c.isClaimedAction)
    expect(realEn).toHaveLength(1)
    expect(realEn[0]?.playerIds).toEqual(['p3'])
    expect(realEn[0]?.predicateText).toContain('died')
  })

  it('isolates standalone proxy/claimed group statements without leaking into real actions', () => {
    const segs = parseLogText(
      '[Proxy] All players died. @#p3 died.',
      { roles: ROLES, players: PLAYERS },
    )
    const clauses = resolveSubjectClauses(segs, ROLES, PLAYERS)
    const real = clauses.filter((c) => !c.isClaimedAction)
    expect(real).toHaveLength(1)
    expect(real[0]?.playerIds).toEqual(['p3'])
  })
})
