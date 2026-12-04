'use client'
import { useId, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { firmarPorToken } from '@/lib/firma/firmar'
import { Button } from '@/components/ui/button'
import { LienzoFirma } from './lienzo-firma'

type Metodo = 'dibujada' | 'escrita'

// Sin fuentes externas (la CSP solo permite las propias): una pila de fuentes manuscritas del sistema.
const LETRA_MANUSCRITA = "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', 'Lucida Handwriting', cursive"

interface Props { token: string; nombreDocumento: string }

/**
 * La ventana de firma de la página pública. El firmante ve el documento (lo muestra la página),
 * escribe su nombre completo, firma dibujando o escribiendo, acepta y envía.
 *
 * El nombre es obligatorio en AMBOS métodos: es quien firma y queda en la hoja de firma. En Dibujar
 * hace falta además el trazo. Los errores son genéricos: la causa (enlace usado, vencido…) no se
 * distingue a propósito.
 */
export function VentanaFirma({ token, nombreDocumento }: Props) {
  const [metodo, setMetodo] = useState<Metodo>('dibujada')
  const [nombre, setNombre] = useState('')
  const [trazo, setTrazo] = useState<string | null>(null)
  const [acepto, setAcepto] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(false)
  const [firmado, setFirmado] = useState(false)
  const id = useId()

  const nombreLimpio = nombre.trim()
  const listo = acepto && nombreLimpio.length > 0 && (metodo === 'escrita' || trazo !== null)

  async function enviar() {
    if (!listo || enviando) return
    setEnviando(true)
    setError(false)
    try {
      const r = await firmarPorToken(
        token,
        metodo === 'dibujada'
          ? { metodo, nombre: nombreLimpio, imagenPng: trazo as string, acepto: true }
          : { metodo, nombre: nombreLimpio, acepto: true },
      )
      if (r.ok) setFirmado(true)
      else setError(true)
    } catch {
      setError(true)
    } finally {
      setEnviando(false)
    }
  }

  if (firmado) {
    return (
      <div role="status" className="flex flex-col items-center text-center gap-2 py-8">
        <CheckCircle2 className="w-10 h-10 text-success-100" aria-hidden />
        <h2 className="text-lg font-semibold">Documento firmado</h2>
        <p className="text-sm text-brand-60">
          Registramos tu firma en «{nombreDocumento}». Ya puedes cerrar esta página.
        </p>
      </div>
    )
  }

  const pestana = (valor: Metodo, texto: string) => (
    <button
      type="button"
      role="tab"
      id={`${id}-tab-${valor}`}
      aria-selected={metodo === valor}
      aria-controls={`${id}-panel`}
      onClick={() => {
        // El lienzo se desmonta al salir de Dibujar: el trazo viejo no puede sobrevivir y habilitar
        // «Firmar» sobre un lienzo que al volver está en blanco.
        if (valor !== metodo) setTrazo(null)
        setMetodo(valor)
      }}
      className={`min-h-11 flex-1 px-4 text-sm font-semibold rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
        metodo === valor ? 'bg-brand-hover text-ink-0' : 'bg-brand-10 text-brand-100 hover:bg-brand-20'
      }`}
    >
      {texto}
    </button>
  )

  return (
    <form onSubmit={e => { e.preventDefault(); void enviar() }} className="space-y-4">
      <div>
        <label htmlFor={`${id}-nombre`} className="block text-sm font-medium mb-1">Nombre completo</label>
        <input
          id={`${id}-nombre`}
          value={nombre}
          onChange={e => setNombre(e.target.value)}
          maxLength={120}
          autoComplete="name"
          required
          className="w-full min-h-11 px-3 rounded-sm border border-brand-20 text-base"
        />
      </div>

      <div role="tablist" aria-label="Cómo firmar" className="flex gap-2">
        {pestana('dibujada', 'Dibujar')}
        {pestana('escrita', 'Escribir')}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${metodo}`}>
        {metodo === 'dibujada' ? (
          <LienzoFirma onChange={setTrazo} disabled={enviando} />
        ) : (
          <div
            aria-label="Vista previa de la firma"
            className="min-h-40 flex items-center justify-center rounded-sm border border-brand-20 bg-ink-0 px-4 text-3xl break-words text-center"
            style={{ fontFamily: LETRA_MANUSCRITA }}
          >
            {nombreLimpio || <span className="text-sm text-brand-60">Escribe tu nombre arriba</span>}
          </div>
        )}
      </div>

      <label className="flex items-start gap-3 min-h-11 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={acepto}
          onChange={e => setAcepto(e.target.checked)}
          className="mt-0.5 w-5 h-5 shrink-0"
        />
        <span>Acepto firmar este documento electrónicamente</span>
      </label>

      {error && (
        <p role="alert" className="text-sm text-error-100">
          No se pudo registrar la firma. Revisa tus datos e inténtalo de nuevo; si el problema sigue, pide a RRHH un enlace nuevo.
        </p>
      )}

      <Button type="submit" tamano="tactil" className="w-full" disabled={!listo} cargando={enviando}>
        Firmar
      </Button>
    </form>
  )
}
