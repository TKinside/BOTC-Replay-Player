import { describe, expect, it } from 'vitest'
import {
  buildNotificationTargetPath,
  formatClaimedWinRate,
  formatClaimModeLabel,
  formatNotificationText,
  formatSeatBadgeLabel,
  formatSeatNumber,
  type CommunityNotificationItem,
  type CommunitySeatBadge,
} from './communityContent'

describe('communityContent helpers', () => {
  describe('formatSeatNumber', () => {
    it('formats 0-based seat index as 1-based label in zh-CN and en', () => {
      expect(formatSeatNumber(0, 'zh-CN')).toBe('1号')
      expect(formatSeatNumber(6, 'zh-CN')).toBe('7号')
      expect(formatSeatNumber(0, 'en')).toBe('Seat 1')
      expect(formatSeatNumber(11, 'en')).toBe('Seat 12')
    })

    it('clamps negative indices safely to seat 1', () => {
      expect(formatSeatNumber(-2, 'zh-CN')).toBe('1号')
      expect(formatSeatNumber(-1, 'en')).toBe('Seat 1')
    })
  })

  describe('formatSeatBadgeLabel', () => {
    const playerBadge: CommunitySeatBadge = {
      isStoryteller: false,
      seatIndex: 0,
      seatName: '阿明',
      roleId: 'washerwoman',
      roleName: '洗衣妇',
      faction: 'townsfolk',
    }

    it('returns empty string for null or undefined badge', () => {
      expect(formatSeatBadgeLabel(null, false, 'zh-CN')).toBe('')
      expect(formatSeatBadgeLabel(undefined, true, 'en')).toBe('')
    })

    it('formats storyteller badge regardless of blindMode', () => {
      const stBadge: CommunitySeatBadge = { isStoryteller: true }
      expect(formatSeatBadgeLabel(stBadge, false, 'zh-CN')).toBe('说书人')
      expect(formatSeatBadgeLabel(stBadge, true, 'zh-CN')).toBe('说书人')
      expect(formatSeatBadgeLabel(stBadge, false, 'en')).toBe('Storyteller')
      expect(formatSeatBadgeLabel(stBadge, true, 'en')).toBe('Storyteller')
    })

    it('shows seat number and role name when blindMode is false', () => {
      expect(formatSeatBadgeLabel(playerBadge, false, 'zh-CN')).toBe('1号 · 洗衣妇')
      expect(
        formatSeatBadgeLabel({ ...playerBadge, seatIndex: 4, roleName: 'Imp' }, false, 'en'),
      ).toBe('Seat 5 · Imp')
    })

    it('strictly hides role name when blindMode is true to prevent spoilers', () => {
      expect(formatSeatBadgeLabel(playerBadge, true, 'zh-CN')).toBe('1号')
      expect(
        formatSeatBadgeLabel({ ...playerBadge, seatIndex: 4, roleName: 'Imp' }, true, 'en'),
      ).toBe('Seat 5')
    })

    it('handles missing roleName cleanly in non-blind mode', () => {
      expect(
        formatSeatBadgeLabel({ isStoryteller: false, seatIndex: 2, roleName: null }, false, 'zh-CN'),
      ).toBe('3号')
    })

    it('falls back to seatName when seatIndex is omitted', () => {
      expect(
        formatSeatBadgeLabel(
          { isStoryteller: false, seatName: '3号位', roleName: '占卜师' },
          true,
          'zh-CN',
        ),
      ).toBe('3号位')
      expect(
        formatSeatBadgeLabel(
          { isStoryteller: false, seatName: '3号位', roleName: '占卜师' },
          false,
          'zh-CN',
        ),
      ).toBe('3号位 · 占卜师')
    })
  })

  describe('formatClaimModeLabel', () => {
    it('returns localized labels for all claim modes', () => {
      expect(formatClaimModeLabel('approval', 'zh-CN')).toBe('需说书人审批')
      expect(formatClaimModeLabel('instant', 'zh-CN')).toBe('免审直接认领')
      expect(formatClaimModeLabel('closed', 'zh-CN')).toBe('已关闭认领')
      expect(formatClaimModeLabel('approval', 'en')).toBe('Approval required')
      expect(formatClaimModeLabel('instant', 'en')).toBe('Instant claim')
      expect(formatClaimModeLabel('closed', 'en')).toBe('Claims closed')
    })
  })

  describe('formatClaimedWinRate', () => {
    it('formats valid rates and falls back to em-dash on nullish values', () => {
      expect(formatClaimedWinRate(null)).toBe('—')
      expect(formatClaimedWinRate(undefined)).toBe('—')
      expect(formatClaimedWinRate(50)).toBe('50%')
      expect(formatClaimedWinRate(66.7)).toBe('66.7%')
      expect(formatClaimedWinRate(120)).toBe('100%')
      expect(formatClaimedWinRate(-5)).toBe('0%')
    })
  })

  describe('buildNotificationTargetPath', () => {
    it('builds direct match comment URLs with focus and comment id', () => {
      expect(
        buildNotificationTargetPath({
          kind: 'comment',
          ownerHandle: '@Storyteller_A',
          matchClientId: 'match_123',
          commentId: 'cmt_9',
          claimId: null,
        }),
      ).toBe('/u/storyteller_a?m=match_123&focus=comments&comment=cmt_9')
    })

    it('builds direct match claim URLs with focus and claim id', () => {
      expect(
        buildNotificationTargetPath({
          kind: 'claim_request',
          ownerHandle: 'alice',
          matchClientId: 'match_456',
          commentId: null,
          claimId: 'clm_7',
        }),
      ).toBe('/u/alice?m=match_456&focus=claims&claim=clm_7')
    })

    it('falls back to profile or plaza when matchClientId or ownerHandle is absent', () => {
      expect(
        buildNotificationTargetPath({
          kind: 'claim_approved',
          ownerHandle: 'bob',
          matchClientId: '',
          commentId: null,
          claimId: null,
        }),
      ).toBe('/u/bob')

      expect(
        buildNotificationTargetPath({
          kind: 'claim_request',
          ownerHandle: '',
          matchClientId: '',
          commentId: null,
          claimId: null,
        }),
      ).toBe('/public?tab=mine')

      expect(
        buildNotificationTargetPath({
          kind: 'reply',
          ownerHandle: '',
          matchClientId: '',
          commentId: null,
          claimId: null,
        }),
      ).toBe('/public')
    })
  })

  describe('formatNotificationText', () => {
    const base: Pick<CommunityNotificationItem, 'actor' | 'matchTitle' | 'seatName'> = {
      actor: { id: 'u1', handle: 'alice', displayName: '爱丽丝', avatarUrl: null },
      matchTitle: '暗流涌动第 12 局',
      seatName: '1号 阿明',
    }

    it('formats every notification kind cleanly in zh-CN and en', () => {
      expect(formatNotificationText({ ...base, kind: 'comment' }, 'zh-CN')).toBe(
        '爱丽丝 评论了你的对局「暗流涌动第 12 局」',
      )
      expect(formatNotificationText({ ...base, kind: 'reply' }, 'zh-CN')).toBe(
        '爱丽丝 回复了你在「暗流涌动第 12 局」中的评论',
      )
      expect(formatNotificationText({ ...base, kind: 'claim_request' }, 'zh-CN')).toBe(
        '爱丽丝 申请认领「暗流涌动第 12 局」中的 1号 阿明',
      )
      expect(formatNotificationText({ ...base, kind: 'claim_approved' }, 'en')).toBe(
        '爱丽丝 approved your claim for 1号 阿明 in "暗流涌动第 12 局".',
      )
      expect(formatNotificationText({ ...base, kind: 'claim_rejected' }, 'en')).toBe(
        '爱丽丝 declined your claim for 1号 阿明 in "暗流涌动第 12 局".',
      )
      expect(formatNotificationText({ ...base, kind: 'claim_assigned' }, 'zh-CN')).toBe(
        '爱丽丝 将「暗流涌动第 12 局」中的 1号 阿明 指派给了你',
      )
      expect(formatNotificationText({ ...base, kind: 'claim_revoked' }, 'zh-CN')).toBe(
        '爱丽丝 撤销了你在「暗流涌动第 12 局」中 1号 阿明 的认领绑定',
      )
    })

    it('uses safe fallbacks when actor, title, or seatName is missing', () => {
      expect(
        formatNotificationText(
          { kind: 'comment', actor: null, matchTitle: null, seatName: null },
          'zh-CN',
        ),
      ).toBe('一位玩家 评论了你的对局「一场对局」')
      expect(
        formatNotificationText(
          { kind: 'claim_request', actor: null, matchTitle: null, seatName: null },
          'en',
        ),
      ).toBe('A player requested to claim a seat in "a match".')
    })
  })
})
