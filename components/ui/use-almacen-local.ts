'use client'
import { useCallback, useSyncExternalStore } from 'react'

/**
 * Un texto guardado en localStorage, como estado de React.
 *
 * localStorage es estado EXTERNO a React y el servidor no lo tiene: `useSyncExternalStore` es la
 * herramienta para eso (la misma que usa `view-toggle` de IT Manager). Durante el render del
 * servidor y la hidratación devuelve `porDefecto`; el valor guardado aparece justo después, sin
 * que el HTML de ambos lados difiera y sin un `setState` dentro de un efecto.
 *
 * Los cambios hechos en esta pestaña avisan a quien escucha con un evento propio (el evento
 * `storage` del navegador solo salta en las OTRAS pestañas).
 */
const EVENTO = 'mpl-almacen-local'

function suscribir(avisar: () => void) {
  window.addEventListener('storage', avisar)
  window.addEventListener(EVENTO, avisar)
  return () => {
    window.removeEventListener('storage', avisar)
    window.removeEventListener(EVENTO, avisar)
  }
}

function leer(clave: string): string | null {
  try { return window.localStorage.getItem(clave) } catch { return null }
}

export function useAlmacenLocal(clave: string, porDefecto: string): [string, (valor: string) => void] {
  const valor = useSyncExternalStore(
    suscribir,
    () => leer(clave) ?? porDefecto,
    () => porDefecto,
  )
  const guardar = useCallback((nuevo: string) => {
    // Sin almacenamiento (modo privado estricto) no se recuerda, pero el aviso igual sale: la
    // pantalla relee y se queda con lo que haya.
    try { window.localStorage.setItem(clave, nuevo) } catch { /* no se recuerda */ }
    window.dispatchEvent(new Event(EVENTO))
  }, [clave])
  return [valor, guardar]
}
