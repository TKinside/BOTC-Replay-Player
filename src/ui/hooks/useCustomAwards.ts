import { useCallback, useEffect, useState } from 'react'
import type { AwardIconId, AwardToneId, CustomAwardDef } from '@/domain'
import { mergeCustomAwardDefs } from '@/lib/customAwards'
import {
  createCustomAwardDef,
  CUSTOM_AWARDS_CHANGE_EVENT,
  CUSTOM_AWARDS_STORAGE_KEY,
  deleteCustomAwardDef,
  loadCustomAwards,
  moveCustomAwardDef,
  saveCustomAwards,
  updateCustomAwardDef,
} from '../lib/customAwardsStorage'

export function useCustomAwards() {
  const [awards, setAwards] = useState<CustomAwardDef[]>(() => loadCustomAwards())

  useEffect(() => {
    const sync = () => setAwards(loadCustomAwards())
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === CUSTOM_AWARDS_STORAGE_KEY) sync()
    }
    window.addEventListener(CUSTOM_AWARDS_CHANGE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(CUSTOM_AWARDS_CHANGE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const createAward = useCallback(
    (input: {
      name: string
      tone: AwardToneId
      icon?: AwardIconId
      description?: string
    }) => {
      const created = createCustomAwardDef(input)
      if (created) setAwards(loadCustomAwards())
      return created
    },
    [],
  )

  const updateAward = useCallback(
    (
      id: string,
      patch: {
        name?: string
        tone?: AwardToneId
        icon?: AwardIconId
        description?: string
      },
    ) => {
      setAwards(updateCustomAwardDef(id, patch))
    },
    [],
  )

  const deleteAward = useCallback((id: string) => {
    setAwards(deleteCustomAwardDef(id))
  }, [])

  const moveAward = useCallback((id: string, delta: -1 | 1) => {
    setAwards(moveCustomAwardDef(id, delta))
  }, [])

  const importBackupAwards = useCallback(
    (incoming: readonly CustomAwardDef[], mode: 'skip' | 'overwrite') => {
      const res = mergeCustomAwardDefs(loadCustomAwards(), incoming, mode)
      saveCustomAwards(res.merged)
      setAwards(res.merged)
      return res
    },
    [],
  )

  return {
    awards,
    createAward,
    updateAward,
    deleteAward,
    moveAward,
    importBackupAwards,
  }
}
