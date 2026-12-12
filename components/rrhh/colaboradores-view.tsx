'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, LayoutGrid, List, Search, Users } from 'lucide-react'
import type { Colaborador, Departamento } from '@/lib/rrhh/types'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Insignia } from '@/components/ui/insignia'
import { AlternadorVista, CAMPO_PANEL, PanelControl } from '@/components/ui/panel-control'
import { useAlmacenLocal } from '@/components/ui/use-almacen-local'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL'] as const
type Vista = 'lista' | 'tarjetas'
const ALMACEN_VISTA = 'mpl_vista_colaboradores'

interface Props {
  colaboradores: Colaborador[]
  departamentos: Departamento[]
  puedeVerCompensacion: boolean
}

const iniciales = (c: Colaborador) => (c.first_name[0] ?? '') + (c.last_name[0] ?? '')

export function ColaboradoresView({ colaboradores, departamentos }: Props) {
  const [busqueda, setBusqueda] = useState('')
  const [sede, setSede] = useState('')
  const [departamento, setDepartamento] = useState('')
  // La vista se recuerda en este navegador (el servidor pinta la de lista y la guardada entra después).
  const [guardada, guardarVista] = useAlmacenLocal(ALMACEN_VISTA, 'lista')
  const vista: Vista = guardada === 'tarjetas' ? 'tarjetas' : 'lista'
  const cambiarVista = guardarVista

  const nombreDepto = useMemo(
    () => new Map(departamentos.map(d => [d.id, d.nombre])),
    [departamentos],
  )

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return colaboradores.filter(c => {
      const coincide = !q ||
        `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      return coincide && (!sede || c.sede === sede) && (!departamento || c.departamento_id === departamento)
    })
  }, [colaboradores, busqueda, sede, departamento])

  const estado = (c: Colaborador) => (
    <Insignia variante={c.status === 'active' ? 'exito' : 'neutro'} className={c.status === 'active' ? '' : 'text-ink-60'}>
      {c.status === 'active' ? 'Activo' : 'Inactivo'}
    </Insignia>
  )

  return (
    <div className="space-y-4">
      <PanelControl
        derecha={
          <AlternadorVista<Vista>
            etiqueta="Vista"
            valor={vista}
            onCambio={cambiarVista}
            opciones={[
              { valor: 'lista', etiqueta: 'Vista de lista', icono: <List className="w-4 h-4" strokeWidth={2} aria-hidden /> },
              { valor: 'tarjetas', etiqueta: 'Vista de tarjetas', icono: <LayoutGrid className="w-4 h-4" strokeWidth={2} aria-hidden /> },
            ]}
          />
        }
      >
        <div className="relative flex-1 min-w-[14rem]">
          <Search className="w-4 h-4 text-ink-40 absolute left-3.5 top-1/2 -translate-y-1/2" strokeWidth={2} aria-hidden />
          <input
            className={`${CAMPO_PANEL} w-full pl-10`}
            placeholder="Buscar por nombre o correo"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            aria-label="Buscar colaborador"
          />
        </div>
        <select className={CAMPO_PANEL} value={sede} onChange={e => setSede(e.target.value)} aria-label="Filtrar por sede">
          <option value="">Todas las sedes</option>
          {SEDES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={CAMPO_PANEL} value={departamento} onChange={e => setDepartamento(e.target.value)} aria-label="Filtrar por departamento">
          <option value="">Todos los departamentos</option>
          {departamentos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </PanelControl>

      {filtrados.length === 0 ? (
        <EstadoVacio
          icono={Users}
          titulo={colaboradores.length === 0 ? 'No hay colaboradores dentro de tu alcance.' : 'Ningún colaborador coincide con los filtros.'}
        />
      ) : vista === 'lista' ? (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10 overflow-hidden shadow-2">
          {filtrados.map(c => (
            <li key={c.id}>
              <Link
                href={`/portales/rrhh/colaboradores/${c.id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-accent-10/60 transition-colors group"
              >
                <span className="w-9 h-9 rounded-full bg-accent-20 text-brand-100 text-xs font-semibold grid place-items-center shrink-0">
                  {iniciales(c)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink-100 truncate">
                    {c.first_name} {c.last_name}
                  </span>
                  <span className="block text-xs text-ink-60 truncate">{c.email}</span>
                </span>
                <span className="hidden sm:block text-xs text-ink-60 shrink-0">
                  {nombreDepto.get(c.departamento_id ?? '') ?? c.sede}
                </span>
                {estado(c)}
                <ChevronRight className="w-4 h-4 text-ink-40 group-hover:text-brand-100 transition-colors shrink-0" strokeWidth={2} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtrados.map(c => (
            <li key={c.id}>
              <Link
                href={`/portales/rrhh/colaboradores/${c.id}`}
                className="flex h-full flex-col items-center gap-2 rounded-md border border-brand-10 bg-ink-0 p-5 text-center shadow-2 transition-all hover:-translate-y-0.5 hover:border-accent-20 hover:shadow-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="relative w-14 h-14 rounded-full bg-accent-20 text-brand-100 text-base font-semibold grid place-items-center">
                  {iniciales(c)}
                  {c.status === 'active' && <span className="absolute top-0 right-0.5 w-2.5 h-2.5 rounded-full bg-accent" aria-hidden />}
                </span>
                <span className="min-w-0 w-full">
                  <span className="block text-sm font-semibold text-ink-100 truncate">{c.first_name} {c.last_name}</span>
                  <span className="block text-xs text-ink-60 truncate">{c.email}</span>
                </span>
                <span className="text-xs text-ink-60">{nombreDepto.get(c.departamento_id ?? '') ?? c.sede}</span>
                {estado(c)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
