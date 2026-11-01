'use client'
import { useState } from 'react'
import { MessageSquare } from 'lucide-react'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import { HiloComentarios } from '@/components/rrhh/hilo-comentarios'

/**
 * El hilo de un trámite, colapsado por defecto (molde de ConversacionSolicitud). Quién puede escribir
 * lo decide `comentarTramite`, no esta pantalla.
 */
export function ConversacionTramite({ tramiteId, comentarios, miEmail }: {
  tramiteId: string; comentarios: Comentario[]; miEmail: string
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setAbierto(v => !v)} aria-expanded={abierto}
              className={`text-xs inline-flex items-center gap-1.5 py-1 transition-colors ${abierto ? 'text-brand-100' : 'text-ink-40 hover:text-brand-100'}`}>
        <MessageSquare className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        {comentarios.length === 0 ? 'Comentar' : `${comentarios.length} ${comentarios.length === 1 ? 'comentario' : 'comentarios'}`}
      </button>
      {abierto && (
        <HiloComentarios sobre={{ tipo: 'tramite', id: tramiteId }} comentarios={comentarios} miEmail={miEmail}
                         vacio="Escribe aquí si necesitas aclarar algo de este trámite." />
      )}
    </div>
  )
}
