import { useCallback, useEffect, useRef, useState } from 'react'
import { makerDraftRepository } from '@/adapters/persistence/indexedDbMakerDraftRepository'
import { buildDraftFromPreset } from '@/lib/maker/catalog'
import { createEmptyMakerDraft } from '@/lib/maker/jsonCodec'
import { ensureMakerFontLoaded } from '@/lib/maker/fontRegistry'
import {
  cloneMakerDraft,
  hydrateMakerDraft,
  type MakerCustomFontAsset,
  type MakerDraft,
  type MakerRolePack,
} from '@/lib/maker/types'
import { fetchEnabledRolePacks } from '../lib/makerApi'

const MAX_HISTORY = 40

export interface MakerWorkspaceState {
  loading: boolean
  drafts: MakerDraft[]
  activeDraft: MakerDraft
  adminPacks: MakerRolePack[]
  personalPacks: MakerRolePack[]
  customFonts: MakerCustomFontAsset[]
  saveState: 'saved' | 'saving' | 'idle'
  canUndo: boolean
  canRedo: boolean
  updateDraft: (updater: (prev: MakerDraft) => MakerDraft, options?: { recordUndo?: boolean }) => void
  undo: () => void
  redo: () => void
  selectDraft: (id: string) => void
  createNewDraft: (presetId?: string) => void
  duplicateActiveDraft: () => void
  deleteDraftById: (id: string) => Promise<void>
  replaceActiveDraftContent: (next: MakerDraft) => void
  addPersonalPack: (pack: MakerRolePack) => Promise<void>
  removePersonalPack: (id: string) => Promise<void>
  addCustomFont: (asset: MakerCustomFontAsset) => Promise<void>
  removeCustomFont: (id: string) => Promise<void>
}

export function useMakerWorkspace(enabled: boolean): MakerWorkspaceState {
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<MakerDraft[]>(() => [buildDraftFromPreset('tb')])
  const [activeId, setActiveId] = useState<string>(() => drafts[0]!.id)
  const [adminPacks, setAdminPacks] = useState<MakerRolePack[]>([])
  const [personalPacks, setPersonalPacks] = useState<MakerRolePack[]>([])
  const [customFonts, setCustomFonts] = useState<MakerCustomFontAsset[]>([])
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'idle'>('idle')
  const [undoStack, setUndoStack] = useState<MakerDraft[]>([])
  const [redoStack, setRedoStack] = useState<MakerDraft[]>([])

  const saveTimerRef = useRef<number | null>(null)
  const activeDraft = drafts.find((d) => d.id === activeId) ?? drafts[0]!

  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const [savedDrafts, savedPacks, savedFonts, remotePacks] = await Promise.all([
          makerDraftRepository.listDrafts().catch(() => []),
          makerDraftRepository.listPersonalPacks().catch(() => []),
          makerDraftRepository.listCustomFonts().catch(() => []),
          fetchEnabledRolePacks().catch(() => []),
        ])
        if (cancelled) return
        if (savedDrafts.length > 0) {
          const hydrated = savedDrafts.map((d) => hydrateMakerDraft(d))
          setDrafts(hydrated)
          setActiveId(hydrated[0]!.id)
        } else {
          const initial = buildDraftFromPreset('tb')
          setDrafts([initial])
          setActiveId(initial.id)
          void makerDraftRepository.saveDraft(initial).catch(() => {})
        }
        setPersonalPacks(savedPacks)
        setCustomFonts(savedFonts)
        setAdminPacks(remotePacks)
        setSaveState('saved')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [enabled])

  // Ensure active title font is loaded lazily whenever fontId changes
  useEffect(() => {
    if (!enabled) return
    void ensureMakerFontLoaded(activeDraft.design.titleArt.fontId, customFonts).catch(() => {})
  }, [activeDraft.design.titleArt.fontId, customFonts, enabled])

  const scheduleSave = useCallback((draft: MakerDraft) => {
    setSaveState('saving')
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      void makerDraftRepository
        .saveDraft(draft)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('idle'))
    }, 500)
  }, [])

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
    }
  }, [])

  const updateDraft = useCallback(
    (updater: (prev: MakerDraft) => MakerDraft, options?: { recordUndo?: boolean }) => {
      const recordUndo = options?.recordUndo !== false
      setDrafts((prevList) => {
        const idx = prevList.findIndex((d) => d.id === activeId)
        if (idx === -1) return prevList
        const current = prevList[idx]!
        if (recordUndo) {
          const snap = cloneMakerDraft(current)
          setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), snap])
          setRedoStack([])
        }
        const updated = updater(current)
        const stamped: MakerDraft = {
          ...updated,
          id: current.id,
          updatedAt: new Date().toISOString(),
        }
        scheduleSave(stamped)
        const nextList = [...prevList]
        nextList[idx] = stamped
        return nextList
      })
    },
    [activeId, scheduleSave],
  )

  const undo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u
      const prevSnap = u[u.length - 1]!
      setDrafts((list) => {
        const cur = list.find((d) => d.id === activeId)
        if (cur) {
          setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), cloneMakerDraft(cur)])
        }
        const next = list.map((d) => (d.id === activeId ? { ...prevSnap, id: activeId, updatedAt: new Date().toISOString() } : d))
        const target = next.find((d) => d.id === activeId)
        if (target) scheduleSave(target)
        return next
      })
      return u.slice(0, -1)
    })
  }, [activeId, scheduleSave])

  const redo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r
      const nextSnap = r[r.length - 1]!
      setDrafts((list) => {
        const cur = list.find((d) => d.id === activeId)
        if (cur) {
          setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), cloneMakerDraft(cur)])
        }
        const next = list.map((d) => (d.id === activeId ? { ...nextSnap, id: activeId, updatedAt: new Date().toISOString() } : d))
        const target = next.find((d) => d.id === activeId)
        if (target) scheduleSave(target)
        return next
      })
      return r.slice(0, -1)
    })
  }, [activeId, scheduleSave])

  // Keyboard Undo / Redo shortcuts inside /maker
  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, redo, undo])

  const selectDraft = useCallback((id: string) => {
    setActiveId(id)
    setUndoStack([])
    setRedoStack([])
  }, [])

  const createNewDraft = useCallback((presetId?: string) => {
    const fresh = presetId ? buildDraftFromPreset(presetId) : createEmptyMakerDraft('新建空白剧本')
    setDrafts((prev) => [fresh, ...prev])
    setActiveId(fresh.id)
    setUndoStack([])
    setRedoStack([])
    void makerDraftRepository.saveDraft(fresh).catch(() => {})
  }, [])

  const duplicateActiveDraft = useCallback(() => {
    const copy = cloneMakerDraft(activeDraft)
    copy.id = `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    copy.title = `${activeDraft.title} (副本)`
    copy.publishedId = undefined
    copy.publishedSlug = undefined
    copy.updatedAt = new Date().toISOString()
    copy.createdAt = copy.updatedAt
    setDrafts((prev) => [copy, ...prev])
    setActiveId(copy.id)
    setUndoStack([])
    setRedoStack([])
    void makerDraftRepository.saveDraft(copy).catch(() => {})
  }, [activeDraft])

  const deleteDraftById = useCallback(
    async (id: string) => {
      await makerDraftRepository.deleteDraft(id).catch(() => {})
      setDrafts((prev) => {
        const remaining = prev.filter((d) => d.id !== id)
        if (remaining.length === 0) {
          const fallback = buildDraftFromPreset('tb')
          setActiveId(fallback.id)
          void makerDraftRepository.saveDraft(fallback).catch(() => {})
          return [fallback]
        }
        if (activeId === id) {
          setActiveId(remaining[0]!.id)
        }
        return remaining
      })
      setUndoStack([])
      setRedoStack([])
    },
    [activeId],
  )

  const replaceActiveDraftContent = useCallback(
    (next: MakerDraft) => {
      updateDraft(() => ({ ...next, id: activeId }))
    },
    [activeId, updateDraft],
  )

  const addPersonalPack = useCallback(async (pack: MakerRolePack) => {
    await makerDraftRepository.savePersonalPack(pack)
    setPersonalPacks((prev) => [...prev.filter((p) => p.id !== pack.id), pack])
  }, [])

  const removePersonalPack = useCallback(async (id: string) => {
    await makerDraftRepository.deletePersonalPack(id)
    setPersonalPacks((prev) => prev.filter((p) => p.id !== id))
  }, [])

  const addCustomFont = useCallback(async (asset: MakerCustomFontAsset) => {
    await makerDraftRepository.saveCustomFont(asset)
    setCustomFonts((prev) => [...prev.filter((f) => f.id !== asset.id), asset])
    await ensureMakerFontLoaded(`custom:${asset.id}`, [asset]).catch(() => {})
  }, [])

  const removeCustomFont = useCallback(async (id: string) => {
    await makerDraftRepository.deleteCustomFont(id)
    setCustomFonts((prev) => prev.filter((f) => f.id !== id))
  }, [])

  return {
    loading,
    drafts,
    activeDraft,
    adminPacks,
    personalPacks,
    customFonts,
    saveState,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    updateDraft,
    undo,
    redo,
    selectDraft,
    createNewDraft,
    duplicateActiveDraft,
    deleteDraftById,
    replaceActiveDraftContent,
    addPersonalPack,
    removePersonalPack,
    addCustomFont,
    removeCustomFont,
  }
}
