import { describe, expect, it } from 'vitest'
import type { Player, RoleDef } from '@/domain'
import {
  countUnassignedPlayers,
  cycleMatchIndex,
  filterRolesByQuery,
  findNextUnassignedPlayer,
  flattenGroupedRoles,
  groupRolesByFaction,
  shouldAutoCloseAfterRoleAssign,
  shouldAutoFocusRoleSearch,
  shouldShowRoleSearchKeyboardGuide,
} from './roleAssignFlow'

function role(id: string, name: string, faction: RoleDef['faction']): RoleDef {
  return { id, name, faction, source: 'official' }
}

function seat(id: string, seatIndex: number, roleId?: string): Player {
  return { id, seatIndex, name: `玩家${seatIndex + 1}`, roleId }
}

describe('roleAssignFlow', () => {
  it('filters, groups, flattens, and cycles matched roles with Tab / Shift+Tab', () => {
    const roles = [
      role('imp', '小恶魔', 'demon'),
      role('chef', '厨师', 'townsfolk'),
      role('fortune_teller', '占卜师', 'townsfolk'),
      role('drunk', '酒鬼', 'outsider'),
      role('poisoner', '投毒者', 'minion'),
    ]

    const matched = filterRolesByQuery(roles, '师')
    const flat = flattenGroupedRoles(groupRolesByFaction(matched))
    expect(flat.map((r) => r.name)).toEqual(['厨师', '占卜师'])

    expect(cycleMatchIndex(0, flat.length, 'next')).toBe(1)
    expect(cycleMatchIndex(1, flat.length, 'next')).toBe(0)
    expect(cycleMatchIndex(0, flat.length, 'prev')).toBe(1)
    expect(cycleMatchIndex(0, 0, 'next')).toBe(-1)
  })

  it('decides auto-close cleanly for normal and cognitive-override assignment', () => {
    expect(
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: false,
        nextRoleId: 'librarian',
      }),
    ).toBe(true)

    expect(
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: true,
        nextRoleId: 'librarian',
        nextOverrideRoleId: undefined,
      }),
    ).toBe(false)

    expect(
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: true,
        nextRoleId: undefined,
        nextOverrideRoleId: 'drunk',
      }),
    ).toBe(false)

    expect(
      shouldAutoCloseAfterRoleAssign({
        isCognitiveOverride: true,
        nextRoleId: 'librarian',
        nextOverrideRoleId: 'drunk',
      }),
    ).toBe(true)
  })

  it('steps through unassigned players from seat 1, wraps skipped seats, and stops when all assigned', () => {
    const players = [
      seat('p1', 0),
      seat('p2', 1, 'washerwoman'),
      seat('p3', 2),
      seat('p4', 3),
    ]

    expect(countUnassignedPlayers(players)).toBe(3)
    // Start from Seat 1
    expect(findNextUnassignedPlayer(players)?.id).toBe('p1')
    // After assigning p1, skips already-assigned p2 and lands on p3
    expect(
      findNextUnassignedPlayer(players, {
        afterSeatIndex: 0,
        excludePlayerId: 'p1',
      })?.id,
    ).toBe('p3')
    // If p1 was skipped and p4 was just assigned, wraps back to p1
    expect(
      findNextUnassignedPlayer(
        [
          seat('p1', 0),
          seat('p2', 1, 'washerwoman'),
          seat('p3', 2, 'chef'),
          seat('p4', 3),
        ],
        { afterSeatIndex: 3, excludePlayerId: 'p4' },
      )?.id,
    ).toBe('p1')

    // All assigned -> returns undefined
    const allAssigned = [seat('p1', 0, 'chef'), seat('p2', 1, 'imp')]
    expect(countUnassignedPlayers(allAssigned)).toBe(0)
    expect(findNextUnassignedPlayer(allAssigned)).toBeUndefined()
  })

  it('auto-focuses role search only for fine hover pointers without coarse pointers', () => {
    expect(
      shouldAutoFocusRoleSearch({
        hasFineHoverPointer: true,
        hasCoarsePointer: false,
      }),
    ).toBe(true)

    expect(
      shouldAutoFocusRoleSearch({
        hasFineHoverPointer: false,
        hasCoarsePointer: true,
      }),
    ).toBe(false)

    expect(
      shouldAutoFocusRoleSearch({
        hasFineHoverPointer: true,
        hasCoarsePointer: true,
      }),
    ).toBe(false)

    expect(
      shouldAutoFocusRoleSearch({
        hasFineHoverPointer: false,
        hasCoarsePointer: false,
      }),
    ).toBe(false)
  })

  it('shows keyboard guide only when search is focused or query is non-empty', () => {
    expect(
      shouldShowRoleSearchKeyboardGuide({
        isSearchFocused: false,
        roleQuery: '',
      }),
    ).toBe(false)

    expect(
      shouldShowRoleSearchKeyboardGuide({
        isSearchFocused: false,
        roleQuery: '   ',
      }),
    ).toBe(false)

    expect(
      shouldShowRoleSearchKeyboardGuide({
        isSearchFocused: true,
        roleQuery: '',
      }),
    ).toBe(true)

    expect(
      shouldShowRoleSearchKeyboardGuide({
        isSearchFocused: false,
        roleQuery: '洗衣',
      }),
    ).toBe(true)

    expect(
      shouldShowRoleSearchKeyboardGuide({
        isSearchFocused: true,
        roleQuery: '洗衣',
      }),
    ).toBe(true)
  })
})
