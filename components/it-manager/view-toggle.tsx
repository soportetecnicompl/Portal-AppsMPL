'use client'
import { useState, useEffect } from 'react'

export type ViewMode = 'list' | 'grid' | 'lateral'

export function useViewMode(key: string): [ViewMode, (m: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>('list')

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`it-mgr-view-${key}`) as ViewMode | null
      if (saved && ['list', 'grid', 'lateral'].includes(saved)) setMode(saved)
    } catch {}
  }, [key])

  function change(m: ViewMode) {
    setMode(m)
    try { localStorage.setItem(`it-mgr-view-${key}`, m) } catch {}
  }

  return [mode, change]
}

export function ViewToggle({ mode, onChange }: { mode: ViewMode; onChange: (m: ViewMode) => void }) {
  const opts: { id: ViewMode; title: string; icon: React.ReactNode }[] = [
    { id: 'list',    title: 'Listado',       icon: <ListIcon />    },
    { id: 'grid',    title: 'Cuadrícula',    icon: <GridIcon />    },
    { id: 'lateral', title: 'Vista lateral', icon: <LateralIcon /> },
  ]
  return (
    <div className="flex bg-white border border-gray-200 rounded-lg overflow-hidden">
      {opts.map((o, i) => (
        <button
          key={o.id}
          title={o.title}
          onClick={() => onChange(o.id)}
          className={`px-2.5 py-2 transition-colors ${i < opts.length - 1 ? 'border-r border-gray-200' : ''} ${
            mode === o.id ? 'bg-blue-600 text-white' : 'text-[#6b7a99] hover:text-[#1a2035] hover:bg-gray-50'
          }`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  )
}

function ListIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="2.5" width="13" height="1.5" rx="0.75"/>
      <rect x="1" y="6.5" width="13" height="1.5" rx="0.75"/>
      <rect x="1" y="10.5" width="13" height="1.5" rx="0.75"/>
    </svg>
  )
}

function GridIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="1" width="5.5" height="5.5" rx="1"/>
      <rect x="8.5" y="1" width="5.5" height="5.5" rx="1"/>
      <rect x="1" y="8.5" width="5.5" height="5.5" rx="1"/>
      <rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1"/>
    </svg>
  )
}

function LateralIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="currentColor">
      <rect x="1" y="1" width="4.5" height="13" rx="1"/>
      <rect x="7.5" y="1" width="6.5" height="13" rx="1"/>
    </svg>
  )
}
