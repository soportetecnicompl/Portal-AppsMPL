'use client'
import { useState, useEffect } from 'react'
import type { Employee, Asset, License } from '@/lib/it-manager/types'

export interface Catalogos {
  employees: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept' | 'status'>[]
  assets:    Pick<Asset, 'id' | 'brand' | 'model' | 'serie' | 'type'>[]
  licenses:  Pick<License, 'id' | 'name' | 'plan'>[]
}

const VACIO: Catalogos = { employees: [], assets: [], licenses: [] }

/**
 * Catálogos para los `<select>` de los modales de tickets. La página los
 * precargaba completos en el servidor (empleados + equipos + licencias) solo
 * para esto; ahora se piden cuando de verdad se abre un modal.
 */
export function useCatalogos(activo: boolean): { catalogos: Catalogos; cargando: boolean } {
  // `null` significa "todavía no llegaron". Antes había un `cargando` aparte que el efecto ponía en
  // true de forma sincrónica, o sea un render en cascada por cada apertura de modal. El estado de
  // carga NO es un dato nuevo: es no tener los datos, así que se deriva en vez de guardarse.
  const [datos, setDatos] = useState<Catalogos | null>(null)

  useEffect(() => {
    if (!activo) return
    const controlador = new AbortController()
    fetch('/api/it-manager/catalogos', { signal: controlador.signal })
      .then(r => r.json())
      .then((d: Catalogos) => setDatos(d))
      // Un fallo deja los catálogos VACÍOS y no cargando para siempre: los `select` salen sin
      // opciones, que es lo mismo que se veía antes, en vez de un spinner eterno.
      .catch((e: Error) => { if (e.name !== 'AbortError') setDatos(VACIO) })
    return () => controlador.abort()
  }, [activo])

  return { catalogos: datos ?? VACIO, cargando: activo && datos === null }
}
