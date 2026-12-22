'use client'
import { useState } from 'react'
import { Send } from 'lucide-react'
import type { PlantillaActiva } from '@/lib/firma/server'
import type { PersonaAplicable } from '@/lib/plantillas/aplicar-server'
import { AplicarPlantilla } from './aplicar-plantilla'
import { Button } from '@/components/ui/button'

/** Los PDF ya subidos (versión vigente de cada uno) con el botón para pedir su firma a personas. */
export function PdfSubidos({ plantillas, personas }: { plantillas: PlantillaActiva[]; personas: PersonaAplicable[] }) {
  const [elegida, setElegida] = useState<PlantillaActiva | null>(null)

  return (
    <section aria-label="PDF subidos" className="bg-ink-0 border border-brand-10 rounded-md">
      <header className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">PDF subidos</h2>
      </header>
      {plantillas.length === 0 ? (
        <p className="px-4 py-4 text-sm text-ink-60">Todavía no hay PDF subidos. Se suben en Firmas.</p>
      ) : (
        <ul className="divide-y divide-brand-10">
          {plantillas.map(p => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <span className="text-sm text-ink-100">
                {p.nombre} <span className="text-xs text-ink-60">· Versión {p.version}</span>
              </span>
              <Button variante="secundario" tamano="tactil" onClick={() => setElegida(p)}
                aria-label={`Aplicar ${p.nombre}`} disabled={elegida?.id === p.id}
                icono={<Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
                Aplicar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {elegida && (
        <div className="p-4 border-t border-brand-10">
          <AplicarPlantilla key={elegida.id} origen={{ tipo: 'pdf', plantillaId: elegida.id }} nombre={elegida.nombre}
            personas={personas} onCerrar={() => setElegida(null)} />
        </div>
      )}
    </section>
  )
}
