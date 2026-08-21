'use client'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Search, Users } from 'lucide-react'
import type { Colaborador, Departamento } from '@/lib/rrhh/types'

const SEDES = ['TGU', 'SPS', 'OS', 'CHL'] as const
const INP = 'px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors'

interface Props {
  colaboradores: Colaborador[]
  departamentos: Departamento[]
  puedeVerCompensacion: boolean
}

export function ColaboradoresView({ colaboradores, departamentos }: Props) {
  const [busqueda, setBusqueda] = useState('')
  const [sede, setSede] = useState('')
  const [departamento, setDepartamento] = useState('')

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[14rem]">
          <Search className="w-4 h-4 text-ink-40 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={2} aria-hidden />
          <input
            className={`${INP} w-full pl-9`}
            placeholder="Buscar por nombre o correo"
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            aria-label="Buscar colaborador"
          />
        </div>
        <select className={INP} value={sede} onChange={e => setSede(e.target.value)} aria-label="Filtrar por sede">
          <option value="">Todas las sedes</option>
          {SEDES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={INP} value={departamento} onChange={e => setDepartamento(e.target.value)} aria-label="Filtrar por departamento">
          <option value="">Todos los departamentos</option>
          {departamentos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </div>

      {filtrados.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <Users className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-60">
            {colaboradores.length === 0
              ? 'No hay colaboradores dentro de tu alcance.'
              : 'Ningún colaborador coincide con los filtros.'}
          </p>
        </div>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10 overflow-hidden">
          {filtrados.map(c => (
            <li key={c.id}>
              <Link
                href={`/portales/rrhh/colaboradores/${c.id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-brand-10/40 transition-colors group"
              >
                <span className="w-8 h-8 rounded-full bg-brand-10 text-brand-100 text-xs font-semibold grid place-items-center shrink-0">
                  {(c.first_name[0] ?? '') + (c.last_name[0] ?? '')}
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
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                  c.status === 'active' ? 'bg-success-10 text-success-150' : 'bg-ink-10 text-ink-40'
                }`}>
                  {c.status === 'active' ? 'Activo' : 'Inactivo'}
                </span>
                <ChevronRight className="w-4 h-4 text-ink-40 group-hover:text-brand-100 transition-colors shrink-0" strokeWidth={2} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
