'use client'
import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { textoDias } from '@/lib/rrhh/creditos'
import { Button } from '@/components/ui/button'
import { CreditoFormulario, type PersonaElegible } from '@/components/rrhh/credito-formulario'
import { CreditosLista, type CreditoEnPantalla } from '@/components/rrhh/creditos-lista'

/** Los días por compensación de una persona, en la pestaña Ausencias de su ficha. */
export function CreditosDeLaFicha({ creditos, disponible, persona, hoy }: {
  /** null: no se pudieron leer. */
  creditos: CreditoEnPantalla[] | null
  /** Su saldo total de hoy, o null si no se pudo calcular. */
  disponible: number | null
  /** null: quien mira no puede agregar ni pedir. */
  persona: PersonaElegible | null
  hoy: string
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md">
      <header className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-brand-10">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <CalendarPlus className="w-4 h-4 text-brand-100 shrink-0" strokeWidth={2} aria-hidden />
          <h2 className="text-sm font-medium text-ink-100">Días por compensación</h2>
          <span className="text-xs text-ink-60 tabular-nums">
            {disponible === null ? 'No se pudo calcular el saldo de vacaciones' : `Saldo de vacaciones: ${textoDias(disponible)}`}
          </span>
        </div>
        {persona && (
          <Button tamano="tactil" variante="secundario" aria-expanded={abierto} onClick={() => setAbierto(a => !a)}>
            {abierto ? 'Cerrar' : persona.directo ? 'Agregar días' : 'Pedir días'}
          </Button>
        )}
      </header>
      {abierto && persona && (
        <div className="border-b border-brand-10"><CreditoFormulario personas={[persona]} personaFija hoy={hoy} /></div>
      )}
      {creditos === null
        ? <p role="alert" className="px-4 py-6 text-sm text-error-150">No se pudieron leer los días por compensación. Recargá en un momento.</p>
        : <CreditosLista creditos={creditos} vacio="No tiene días por compensación." etiqueta="Días por compensación" />}
    </section>
  )
}
