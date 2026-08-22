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
  const [catalogos, setCatalogos] = useState<Catalogos>(VACIO)
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    if (!activo) return
    const controlador = new AbortController()
    setCargando(true)
    fetch('/api/it-manager/catalogos', { signal: controlador.signal })
      .then(r => r.json())
      .then((d: Catalogos) => { setCatalogos(d); setCargando(false) })
      .catch((e: Error) => { if (e.name !== 'AbortError') setCargando(false) })
    return () => controlador.abort()
  }, [activo])

  return { catalogos, cargando }
}
