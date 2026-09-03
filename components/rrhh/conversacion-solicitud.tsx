'use client'
import { useState } from 'react'
import { MessageSquare } from 'lucide-react'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { HiloComentarios } from '@/components/rrhh/hilo-comentarios'

/**
 * El botón que abre el hilo de una solicitud, para pantallas de SERVIDOR.
 *
 * `MisVacacionesView` no tiene estado a propósito —es un componente de servidor, y eso es lo que
 * la mantiene simple— pero un hilo que se abre y se cierra necesita estado. Este envoltorio es la
 * pieza mínima de cliente: sostiene "abierto o cerrado" y nada más.
 *
 * Colapsado por defecto: en un historial de veinte solicitudes, veinte hilos abiertos vuelven la
 * lista ilegible. El número al lado del icono es lo que dice si hay algo que leer sin abrirlo.
 */
export function ConversacionSolicitud({
  solicitudId, comentarios, miEmail,
}: {
  solicitudId: string
  comentarios: Comentario[]
  miEmail: string
}) {
  const [abierto, setAbierto] = useState(false)

  return (
    <div>
      <button type="button" onClick={() => setAbierto(v => !v)} aria-expanded={abierto}
              className={`mt-1 text-xs inline-flex items-center gap-1.5 transition-colors ${
                abierto ? 'text-brand-100' : 'text-ink-40 hover:text-brand-100'
              }`}>
        <MessageSquare className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        {comentarios.length === 0
          ? 'Comentar'
          : `${comentarios.length} ${comentarios.length === 1 ? 'comentario' : 'comentarios'}`}
      </button>
      {abierto && (
        <HiloComentarios
          sobre={{ tipo: 'solicitud', id: solicitudId }}
          comentarios={comentarios}
          miEmail={miEmail}
          vacio="Escribí acá si necesitás aclarar algo de esta solicitud."
        />
      )}
    </div>
  )
}
