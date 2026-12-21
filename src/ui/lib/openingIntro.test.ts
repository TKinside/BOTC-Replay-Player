import { describe, expect, it } from 'vitest'
import { buildBackupPayload } from '@/lib/matchBackup'
import { APP_SETTINGS_STORAGE_KEY, DEFAULT_APP_SETTINGS, loadAppSettings } from './appSettings'
import {
  OPENING_PLAY_EVENT,
  OPENING_SESSION_KEY,
  canEnterFromOpening,
  hasPlayedOpeningThisSession,
  isAdminPath,
  isDirectPublicPath,
  isOpeningEnterKey,
  markOpeningPlayed,
  requestOpeningPlayback,
  resolveOpeningCutDelayMs,
  resolveOpeningReadyDelayMs,
  resolveOpeningTimeScale,
  shouldAutoPlayOpening,
  type SessionStorageLike,
} from './openingIntro'

function memoryStorage(initial: Record<string, string> = {}): SessionStorageLike {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

const throwingStorage: SessionStorageLike = {
  getItem: () => {
    throw new Error('denied')
  },
  setItem: () => {
    throw new Error('denied')
  },
}

describe('shouldAutoPlayOpening', () => {
  const base = {
    enabled: true,
    motionLevel: 'immersive' as const,
    pathname: '/',
    alreadyPlayed: false,
  }

  it('plays on the first screen of a session for any non-admin route', () => {
    expect(shouldAutoPlayOpening(base)).toBe(true)
    expect(shouldAutoPlayOpening({ ...base, pathname: '/matches/abc' })).toBe(true)
    expect(shouldAutoPlayOpening({ ...base, motionLevel: 'narrative' })).toBe(true)
  })

  it('skips when disabled, motion is off, already played, or on admin/direct public routes', () => {
    expect(shouldAutoPlayOpening({ ...base, enabled: false })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, motionLevel: 'off' })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, alreadyPlayed: true })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, pathname: '/admin' })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, pathname: '/admin/x' })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, pathname: '/u/alice' })).toBe(false)
    expect(shouldAutoPlayOpening({ ...base, pathname: '/s/abc1234567' })).toBe(false)
  })
})

describe('isAdminPath', () => {
  it('matches only the admin route segment', () => {
    expect(isAdminPath('/admin')).toBe(true)
    expect(isAdminPath('/administrator')).toBe(false)
    expect(isAdminPath('/settings')).toBe(false)
  })
})

describe('isDirectPublicPath', () => {
  it('matches /u/ and /s/ public landing routes only', () => {
    expect(isDirectPublicPath('/u/alice')).toBe(true)
    expect(isDirectPublicPath('/s/abc123')).toBe(true)
    expect(isDirectPublicPath('/settings')).toBe(false)
    expect(isDirectPublicPath('/stats')).toBe(false)
    expect(isDirectPublicPath('/matches/1')).toBe(false)
  })
})

describe('resolveOpeningTimeScale & ready delay', () => {
  it('shortens the timeline below the desktop breakpoint', () => {
    expect(resolveOpeningTimeScale(1440)).toBe(1)
    expect(resolveOpeningTimeScale(1024)).toBe(1)
    expect(resolveOpeningTimeScale(1023)).toBe(0.85)
  })

  it('computes ready and cut delays from 2.1s / 1.38s scaled durations', () => {
    expect(resolveOpeningReadyDelayMs(1)).toBe(2100)
    expect(resolveOpeningReadyDelayMs(0.85)).toBe(1785)
    expect(resolveOpeningReadyDelayMs(0)).toBe(2100)
    expect(resolveOpeningCutDelayMs(1)).toBe(1380)
    expect(resolveOpeningCutDelayMs(0.85)).toBe(1173)
    expect(resolveOpeningCutDelayMs(0)).toBe(1380)
  })
})

describe('unskippable opening phase gate', () => {
  it('allows entry only once playback settles into ready', () => {
    expect(canEnterFromOpening('playing')).toBe(false)
    expect(canEnterFromOpening('ready')).toBe(true)
    expect(canEnterFromOpening('exiting')).toBe(false)
  })

  it('accepts Enter and Space only as keyboard entry keys', () => {
    expect(isOpeningEnterKey('Enter')).toBe(true)
    expect(isOpeningEnterKey(' ')).toBe(true)
    expect(isOpeningEnterKey('Escape')).toBe(false)
    expect(isOpeningEnterKey('a')).toBe(false)
  })
})

describe('session played flag', () => {
  it('round-trips through storage', () => {
    const storage = memoryStorage()
    expect(hasPlayedOpeningThisSession(storage)).toBe(false)
    markOpeningPlayed(storage)
    expect(storage.getItem(OPENING_SESSION_KEY)).toBe('1')
    expect(hasPlayedOpeningThisSession(storage)).toBe(true)
  })

  it('tolerates missing or throwing storage', () => {
    expect(hasPlayedOpeningThisSession(null)).toBe(false)
    expect(hasPlayedOpeningThisSession(throwingStorage)).toBe(false)
    expect(() => markOpeningPlayed(throwingStorage)).not.toThrow()
    expect(() => markOpeningPlayed(null)).not.toThrow()
  })
})

describe('requestOpeningPlayback', () => {
  it('dispatches the play event on the given target', () => {
    const target = new EventTarget()
    let received = 0
    target.addEventListener(OPENING_PLAY_EVENT, () => {
      received += 1
    })
    requestOpeningPlayback(target)
    expect(received).toBe(1)
  })
})

describe('openingAnimationEnabled setting', () => {
  it('defaults to enabled and normalizes invalid stored values', () => {
    expect(DEFAULT_APP_SETTINGS.openingAnimationEnabled).toBe(true)
    const storage = {
      getItem: () => JSON.stringify({ openingAnimationEnabled: 'no' }),
      setItem: () => undefined,
    }
    expect(loadAppSettings(storage).openingAnimationEnabled).toBe(true)
    const disabled = {
      getItem: (key: string) =>
        key === APP_SETTINGS_STORAGE_KEY
          ? JSON.stringify({ openingAnimationEnabled: false })
          : null,
      setItem: () => undefined,
    }
    expect(loadAppSettings(disabled).openingAnimationEnabled).toBe(false)
  })

  it('is preserved in local backups', () => {
    const payload = buildBackupPayload({
      matches: [],
      appSettings: { openingAnimationEnabled: false },
    })
    expect(payload.appSettings?.openingAnimationEnabled).toBe(false)
  })
})
