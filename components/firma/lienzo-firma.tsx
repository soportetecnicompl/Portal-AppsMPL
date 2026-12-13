'use client'
import { useCallback, useEffect, useRef } from 'react'
import { Eraser } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Props {
  /** El PNG (data URL) del trazo, o `null` cuando no hay trazo (al borrar). */
  onChange: (png: string | null) => void
  disabled?: boolean
}

// El servidor acepta hasta 2000x1000 px (validarImagenFirma): el lienzo nunca pasa de ahí.
const MAX_ANCHO = 2000
const MAX_ALTO = 1000

/**
 * Lienzo para firmar con el dedo, el mouse o el trackpad.
 *
 * Usa eventos `pointer` (unifican los tres) y `touch-action: none`, que evita que el navegador
 * interprete el trazo como desplazamiento de la página en el celular. La resolución interna se
 * escala por `devicePixelRatio` para que el trazo no salga borroso en pantallas densas.
 */
export function LienzoFirma({ onChange, disabled = false }: Props) {
  const onChangeRef = useRef(onChange)
  useEffect(() => { onChangeRef.current = onChange })
  const lienzo = useRef<HTMLCanvasElement>(null)
  const dibujando = useRef(false)
  const hayTrazo = useRef(false)

  // El ancho CSS con el que se dimensionó el lienzo; un cambio real de ancho (girar el celular,
  // redimensionar la ventana) obliga a redimensionarlo, y eso lo BORRA: se avisa con onChange(null).
  const anchoActual = useRef(0)

  const configurar = useCallback(() => {
    const c = lienzo.current
    if (!c) return
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const rect = c.getBoundingClientRect()
    const ancho = rect.width || 320
    const alto = rect.height || 160
    anchoActual.current = ancho
    c.width = Math.min(MAX_ANCHO, Math.max(1, Math.round(ancho * dpr)))
    c.height = Math.min(MAX_ALTO, Math.max(1, Math.round(alto * dpr)))
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(c.width / ancho, c.height / alto)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111827'
  }, [])

  useEffect(() => {
    configurar()
    function alRedimensionar() {
      const c = lienzo.current
      if (!c) return
      const ancho = c.getBoundingClientRect().width
      if (!ancho || Math.abs(ancho - anchoActual.current) < 1) return
      dibujando.current = false
      hayTrazo.current = false
      configurar() // reasignar width/height borra el lienzo
      onChangeRef.current(null)
    }
    window.addEventListener('resize', alRedimensionar)
    return () => window.removeEventListener('resize', alRedimensionar)
  }, [configurar])

  const punto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const empezar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Solo el puntero primario y el botón principal: un segundo dedo o un clic derecho no dibujan.
    if (disabled || !e.isPrimary || e.button !== 0) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dibujando.current = true
    const { x, y } = punto(e)
    ctx.beginPath()
    ctx.moveTo(x, y)
    // Un toque sin movimiento deja un punto.
    ctx.lineTo(x + 0.01, y)
    ctx.stroke()
    hayTrazo.current = true
  }

  const mover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current || !e.isPrimary) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    const { x, y } = punto(e)
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  const terminar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current || !e.isPrimary) return
    dibujando.current = false
    if (hayTrazo.current) onChange(e.currentTarget.toDataURL('image/png'))
  }

  const borrar = useCallback(() => {
    const c = lienzo.current
    const ctx = c?.getContext('2d')
    if (c && ctx) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.restore()
    }
    hayTrazo.current = false
    onChange(null)
  }, [onChange])

  return (
    <div className="space-y-2">
      <canvas
        ref={lienzo}
        role="img"
        aria-label="Espacio para dibujar la firma"
        className="w-full h-40 rounded-sm border border-brand-20 bg-ink-0"
        style={{ touchAction: 'none' }}
        onPointerDown={empezar}
        onPointerMove={mover}
        onPointerUp={terminar}
        onPointerCancel={terminar}
      />
      <Button variante="secundario" tamano="tactil" icono={<Eraser className="w-4 h-4" aria-hidden />} onClick={borrar}>
        Borrar
      </Button>
    </div>
  )
}
