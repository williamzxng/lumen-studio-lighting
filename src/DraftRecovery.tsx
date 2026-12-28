import { useEffect, useState } from 'react'
import { tr } from './i18n'
import type { Preset, Rig } from './lighting'
import { fragment, parseSetup, setup } from './setup'

const key = 'lumen.draft.v1'

function pendingDraft() {
  if (location.hash.startsWith('#lumen=')) return
  try {
    const text = sessionStorage.getItem(key)
    if (text) return { ...parseSetup(text), id: 'draft', name: 'Recovered setup' }
  } catch {
    // Denied session storage must not block startup.
  }
}

export function DraftRecovery({
  edited,
  rig,
  recover,
}: {
  edited: boolean
  rig: Rig
  recover: (preset: Preset) => void
}) {
  const [initial] = useState(rig)
  const [pending, setPending] = useState(pendingDraft)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (pending && rig === initial) return
    if (pending) setPending(undefined)
    const persist = () => {
      try {
        // Snapshot only the allow-listed lighting and camera fields. Never
        // persist a mesh, thumbnail or undo stack.
        const text = JSON.stringify(setup(rig))
        if (location.hash.startsWith('#lumen=')) {
          if (rig === initial || fragment(rig) === location.hash) return
          window.history.replaceState(window.history.state, '', location.pathname + location.search)
        }
        if (!edited) {
          sessionStorage.removeItem(key)
        } else {
          sessionStorage.setItem(key, text)
        }
        setFailed(false)
      } catch {
        if (rig !== initial) setFailed(true)
      }
    }
    // Keep writes out of the drag loop while flushing before tab suspension.
    const timer = setTimeout(persist, 300)
    const hide = () => {
      if (document.hidden) persist()
    }
    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [edited, rig, initial, pending])

  if (failed)
    return (
      <div className="draft-notice" role="alert">
        {tr('Draft recovery unavailable')}
      </div>
    )
  if (!pending) return null
  return (
    <aside className="draft-notice" role="status">
      <div>
        <strong>{tr('Recover unsaved setup?')}</strong>
        <small>{tr('Stored in this tab only. Model files are excluded.')}</small>
      </div>
      <button
        className="btn"
        onClick={() => {
          setPending(undefined)
          try {
            sessionStorage.removeItem(key)
          } catch {
            setFailed(true)
          }
        }}
      >
        {tr('Discard')}
      </button>
      <button
        className="btn primary"
        onClick={() => {
          setPending(undefined)
          recover(pending)
        }}
      >
        {tr('Recover')}
      </button>
    </aside>
  )
}
