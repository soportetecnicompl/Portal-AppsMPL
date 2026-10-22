'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Copy, KeyRound } from 'lucide-react'
import { RUTA_CASOS } from '@/lib/rrhh/casos/tipos'
import { Button, clasesBoton } from '@/components/ui/button'

/**
 * El código de un caso anónimo, la ÚNICA vez que se ve. Vive solo en el estado de la pantalla: no va
 * a la URL, ni a localStorage/sessionStorage, ni a una cookie, ni a un registro. Copiar lo lleva al
 * portapapeles (eso lo decide la persona); si el navegador no deja, se pide anotarlo a mano.
 */
export function CodigoGenerado({ codigo }: { codigo: string }) {
  const [estado, setEstado] = useState<'copiado' | 'fallo' | null>(null)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo)
      setEstado('copiado')
    } catch {
      setEstado('fallo')
    }
  }

  return (
    <section aria-labelledby="codigo-titulo" className="bg-ink-0 border border-brand-10 rounded-md p-4 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <KeyRound className="w-5 h-5 text-brand-100 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        <div className="space-y-1">
          <h2 id="codigo-titulo" className="text-sm font-semibold text-ink-100">Tu caso quedó registrado de forma anónima</h2>
          <p className="text-sm text-ink-60">Este es tu código para seguir el caso:</p>
        </div>
      </div>

      <p className="font-mono text-xl sm:text-2xl font-semibold tracking-wider text-brand-100 break-all text-center bg-page border border-brand-20 rounded-sm px-3 py-4 select-all">
        {codigo}
      </p>

      <p className="text-sm font-medium text-warning-150 bg-warning-150/10 rounded-sm p-2.5">
        Guárdalo ahora: es la única vez que lo verás y no se puede recuperar.
      </p>

      <div className="flex flex-col sm:flex-row gap-3">
        <Button tamano="md" className="min-h-11 md:min-h-0 w-full sm:w-auto" onClick={copiar}
                icono={<Copy className="w-4 h-4" aria-hidden />}>
          Copiar
        </Button>
        <Link href={`${RUTA_CASOS}/seguimiento`}
              className={clasesBoton({ variante: 'secundario', className: 'min-h-11 md:min-h-0 w-full sm:w-auto' })}>
          Seguir un caso con su código
        </Link>
      </div>
      <p role="status" className="text-sm text-ink-60">
        {estado === 'copiado' && 'Código copiado'}
        {estado === 'fallo' && 'No se pudo copiar: anótalo a mano antes de salir de esta pantalla.'}
      </p>
    </section>
  )
}
