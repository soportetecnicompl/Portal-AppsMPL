'use client'
import { useState, type ReactNode } from 'react'
import { ETIQUETA_SECCION, type SeccionCatalogos } from '@/lib/rrhh/secciones-catalogos'

/**
 * Catálogos en pestañas. Las secciones llegan YA armadas por la página (que decide qué se lee y quién
 * las ve); acá solo se elige cuál se muestra. Las demás siguen montadas pero ocultas, para que lo que
 * alguien estaba escribiendo en una no se pierda al mirar otra.
 *
 * La pestaña abierta queda en la dirección (`?seccion=`) para poder compartir el enlace, sin recargar.
 */
export function SeccionesCatalogos({
  secciones, inicial,
}: {
  secciones: { id: SeccionCatalogos; contenido: ReactNode }[]
  inicial: SeccionCatalogos
}) {
  const [activa, setActiva] = useState<SeccionCatalogos>(inicial)

  function abrir(id: SeccionCatalogos) {
    setActiva(id)
    const url = new URL(window.location.href)
    url.searchParams.set('seccion', id)
    window.history.replaceState(null, '', url)
  }

  return (
    <div className="space-y-5">
      <nav aria-label="Secciones de Catálogos">
        <ul className="flex gap-1 overflow-x-auto rounded-md bg-brand-10 p-1 w-fit max-w-full">
          {secciones.map(s => (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                onClick={() => abrir(s.id)}
                aria-current={activa === s.id ? 'page' : undefined}
                className={`flex items-center min-h-11 md:min-h-0 px-3 py-1.5 rounded-sm text-sm md:text-xs font-semibold transition-colors ${
                  activa === s.id ? 'bg-ink-0 text-brand-100 shadow-2' : 'text-ink-60 hover:text-ink-100'
                }`}
              >
                {ETIQUETA_SECCION[s.id]}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {secciones.map(s => (
        <div key={s.id} hidden={activa !== s.id} className="space-y-5">
          {s.contenido}
        </div>
      ))}
    </div>
  )
}
