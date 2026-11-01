'use client'

import { useState, type Ref } from 'react'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import type { ColumnaDeLista } from '@/lib/rrhh/analitica/listas'

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const diaMesAnio = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

function celda<F>(c: ColumnaDeLista<F>, f: F): string {
  const v = c.valor(f)
  if (v === null || v === '') return '—'
  if (c.tipo === 'fecha') return diaMesAnio(String(v))
  return String(v)
}

/**
 * La lista de personas detrás de una cifra: título, cuántas son, buscador por nombre y una tabla
 * con el nombre enlazado a la ficha del colaborador (que ya comprueba el alcance y da 404 a quien
 * no corresponde). `total` es el total REAL: si es mayor que las filas recibidas, la lista llegó
 * recortada y se avisa. El buscador filtra en el navegador, sobre las filas que llegaron.
 */
export function ListaDetalle<F extends { id: string; nombre: string }>({
  titulo, columnas, filas, total, onCerrar, aviso, unidad = ['persona', 'personas'], ref,
}: {
  /** La región de la lista (para que quien la abre pueda desplazarla a la vista). */
  ref?: Ref<HTMLElement>
  titulo: string
  columnas: ColumnaDeLista<F>[]
  filas: F[]
  total: number
  onCerrar: () => void
  /** Reemplaza el texto por defecto del aviso de recorte ("Mostrando N de M…"). */
  aviso?: string
  /** Qué cuenta cada fila [singular, plural]; por defecto, personas. */
  unidad?: readonly [string, string]
}) {
  const [busqueda, setBusqueda] = useState('')
  const q = sinAcentos(busqueda.trim())
  const visibles = q ? filas.filter(f => sinAcentos(f.nombre).includes(q)) : filas
  const personas = (n: number) => `${n} ${n === 1 ? unidad[0] : unidad[1]}`

  return (
    <section ref={ref} role="region" aria-label={titulo} className="rounded-md border border-brand-20 bg-ink-0 p-4 space-y-3">
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-semibold text-brand-100">{titulo}</h3>
        <span className="text-xs text-ink-60">
          {q ? `${visibles.length} de ${personas(filas.length)}` : personas(filas.length)}
        </span>
        <input type="search" aria-label="Buscar por nombre" placeholder="Buscar por nombre"
               className="ml-auto px-3 py-1.5 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand"
               value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        <Button variante="secundario" tamano="sm" onClick={onCerrar}>Cerrar</Button>
      </header>

      {total > filas.length && (
        <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-xs text-warning-200">
          {aviso ?? `Mostrando ${filas.length} de ${total}; el Excel trae todas.`}
        </p>
      )}

      {filas.length === 0 ? (
        <EstadoVacio icono={Users} titulo="Nadie en esta lista." className="p-6" />
      ) : visibles.length === 0 ? (
        <EstadoVacio icono={Users} titulo="Nadie coincide con la búsqueda." className="p-6" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-60">
                {columnas.map(c => <th key={c.encabezado} scope="col" className="px-2 py-1.5 font-medium">{c.encabezado}</th>)}
              </tr>
            </thead>
            <tbody>
              {visibles.map(f => (
                <tr key={f.id + '|' + columnas.map(c => String(c.valor(f))).join('|')} className="border-t border-brand-10">
                  {columnas.map((c, i) => (
                    <td key={c.encabezado} className="px-2 py-1.5 text-ink-100">
                      {i === 0
                        ? <a href={`/portales/rrhh/colaboradores/${f.id}`} className="text-brand-100 underline decoration-brand-30 hover:text-brand-hover">{f.nombre}</a>
                        : celda(c, f)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
