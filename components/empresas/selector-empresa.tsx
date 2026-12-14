'use client'
import { useState, useTransition } from 'react'
import { AlertCircle, ChevronDown } from 'lucide-react'
import { cambiarEmpresaActiva } from '@/lib/empresas/actions'
import {
  VALOR_CONSOLIDADO,
  describirAmbito,
  ambitoVarias,
  nombresDeEmpresa,
  type Ambito,
} from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'

/**
 * El selector de empresa activa.
 *
 * Con UNA sola empresa no hay desplegable, solo el nombre: es el caso de la mayoría de los
 * usuarios y un `<select>` de un elemento no aporta nada.
 *
 * Es un `<select>` nativo y no un menú a medida a propósito: vive en una franja de una línea, se
 * usa con teclado, y el nativo ya es accesible sin que haya que reimplementar el foco.
 *
 * Al cambiar, la acción reescribe la cookie y revalida: la página vuelve del servidor con los
 * datos de la otra empresa. NADA de estado de empresa en el cliente — si el filtro viviera acá,
 * una pantalla que se olvidara de leerlo mostraría datos de otra empresa con el nombre correcto
 * arriba.
 */
export function SelectorEmpresa({
  ambito,
  empresas,
  puedeVerConsolidado,
}: {
  ambito: Ambito
  empresas: Empresa[]
  puedeVerConsolidado: boolean
}) {
  const [pendiente, iniciar] = useTransition()
  const [error, setError] = useState<string | null>(null)

  // `ambito.tipo === 'varias'` en vez de `esConsolidado(ambito)`: esta última no es un type guard
  // para TypeScript (devuelve `boolean`, no un predicado), así que no angosta el tipo de `ambito`
  // y `ambito.empresaId` no compilaría en la rama `else`.
  const valor = ambito.tipo === 'varias' ? VALOR_CONSOLIDADO : ambito.empresaId
  const ofreceConsolidado = puedeVerConsolidado && empresas.length > 1

  const consolidado = valor === VALOR_CONSOLIDADO
  // La píldora de la barra superior: el mismo trazo del mockup (punto de acento + nombre). El
  // consolidado cambia de color porque es otro modo: se lee, no se opera.
  const pildora = `inline-flex items-center gap-2 rounded-pill px-3 py-1.5 text-xs font-semibold max-w-full ${
    consolidado ? 'bg-warning-10 text-warning-200' : 'bg-brand-10 text-brand-100'
  }`
  const punto = (
    <span
      className={`w-2 h-2 rounded-full shrink-0 ${consolidado ? 'bg-warning-150' : 'bg-accent'}`}
      aria-hidden
    />
  )

  if (empresas.length === 1 && !ofreceConsolidado) {
    return (
      <span className={pildora}>
        {punto}
        <span className="truncate">{empresas[0].nombre}</span>
      </span>
    )
  }

  // La etiqueta de la opcion consolidada sale de `describirAmbito`, la MISMA funcion que arma la
  // etiqueta de la franja: un solo autor para la cadena "Todas las empresas (N)". El mapa de
  // nombres lo arma `nombresDeEmpresa`, que vive en lib/empresas/ambito.ts —puro— y no en
  // lib/empresas/queries.ts: ese modulo empieza con `import 'server-only'` y traerlo a este
  // componente de cliente rompe el build de Next, no solo el tipo.
  const etiquetaConsolidado = ofreceConsolidado
    ? describirAmbito(ambitoVarias(empresas.map(e => e.id)), nombresDeEmpresa(empresas))
    : ''

  return (
    <div className="relative">
      <label className={`${pildora} relative pr-8 focus-within:ring-2 focus-within:ring-accent`}>
        {punto}
        <span className="sr-only">Empresa activa</span>
        <select
          value={valor}
          disabled={pendiente}
          onChange={ev => {
            const elegido = ev.target.value
            setError(null)
            iniciar(async () => {
              // La accion DEVUELVE el motivo cuando es de permiso, no lo lanza: en produccion
              // Next reemplaza el mensaje de un `throw` de una server action por un generico con
              // digest, y el cartel quedaba inutil justo en el caso que este mensaje vino a
              // explicar. El catch sigue, para lo que si es un fallo de verdad (la red, la
              // consulta de accesos caida), y ahi el texto generico es el correcto.
              try {
                const res = await cambiarEmpresaActiva(elegido)
                if (res?.error) setError(res.error)
              } catch {
                setError('No se pudo cambiar la empresa. Recargá la página e intentá de nuevo.')
              }
            })
          }}
          className="appearance-none bg-transparent border-0 text-xs font-semibold focus:outline-none cursor-pointer disabled:opacity-60 truncate max-w-[9rem] sm:max-w-[16rem]"
        >
          {ofreceConsolidado && <option value={VALOR_CONSOLIDADO}>{etiquetaConsolidado}</option>}
          {empresas.map(e => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <ChevronDown
          className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
          strokeWidth={2.5}
          aria-hidden
        />
      </label>
      {error && (
        <p
          role="alert"
          className="absolute right-0 top-full mt-2 z-30 w-72 text-xs text-error-100 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 flex items-center gap-1.5 shadow-4"
        >
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
          {error}
        </p>
      )}
    </div>
  )
}
