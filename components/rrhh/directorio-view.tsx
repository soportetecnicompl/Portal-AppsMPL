'use client'
import { useMemo, useState } from 'react'
import { AtSign, LayoutGrid, List, Phone, Search, Users } from 'lucide-react'
import {
  agrupar, buscar, contacto, type Agrupador, type DirectorioPersona,
} from '@/lib/rrhh/directorio'

/**
 * El directorio.
 *
 * ── Filtra en el navegador, no en el servidor ──
 * Son decenas de filas —unos pocos KB— y filtrar mientras se escribe responde al instante. Una
 * consulta por tecla sería más lenta y más frágil, y no ahorraría nada.
 *
 * ── Lo que no muestra ──
 * Nada que no venga en `DirectorioPersona`. Esta pantalla no puede filtrar de más porque no
 * RECIBE de más: el servidor manda seis campos y la barrera está allá, no acá.
 */
export function DirectorioView({ personas }: { personas: DirectorioPersona[] }) {
  const [texto, setTexto] = useState('')
  const [por, setPor] = useState<Agrupador | 'ninguno'>('departamento')

  const encontradas = useMemo(() => buscar(personas, texto), [personas, texto])
  const grupos = useMemo(
    () => (por === 'ninguno' ? null : agrupar(encontradas, por)),
    [encontradas, por],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[16rem]">
          <Search className="w-4 h-4 text-ink-40 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={2} aria-hidden />
          <input
            value={texto}
            onChange={e => setTexto(e.target.value)}
            placeholder="Buscá por nombre, puesto, departamento o sede…"
            aria-label="Buscar en el directorio"
            className="w-full min-h-11 md:min-h-0 pl-9 pr-3 py-2 rounded-sm border border-brand-20 bg-ink-0 text-base md:text-sm text-ink-100 outline-none focus:border-brand transition-colors"
          />
        </label>

        <div className="flex gap-1 border border-brand-10 rounded-sm overflow-hidden shrink-0">
          {([
            ['departamento', 'Por departamento', LayoutGrid],
            ['sede', 'Por sede', LayoutGrid],
            ['ninguno', 'Todos', List],
          ] as const).map(([clave, label, Icono]) => (
            <button key={clave} type="button" onClick={() => setPor(clave)}
                    aria-current={por === clave ? 'true' : undefined}
                    className={`min-h-11 md:min-h-0 px-3 py-1.5 text-sm md:text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                      por === clave ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
                    }`}>
              <Icono className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      {texto.trim() && (
        <p className="text-xs text-ink-40" role="status">
          {encontradas.length === 0
            ? 'Nadie coincide con esa búsqueda.'
            : `${encontradas.length} ${encontradas.length === 1 ? 'persona' : 'personas'}`}
        </p>
      )}

      {encontradas.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <Users className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">
            {texto.trim() ? 'Nadie coincide con esa búsqueda.' : 'El directorio está vacío.'}
          </p>
          {!texto.trim() && (
            <p className="text-sm text-ink-60 mt-1.5">
              Aparece la gente activa del padrón. Si falta alguien, revisá su estado en
              Colaboradores.
            </p>
          )}
        </div>
      ) : grupos ? (
        <div className="space-y-4">
          {grupos.map(g => (
            <section key={g.nombre}>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 mb-2 px-1">
                {g.nombre}
                <span className="text-ink-40 ml-1.5 tabular-nums">{g.personas.length}</span>
              </h2>
              <Tarjetas personas={g.personas} />
            </section>
          ))}
        </div>
      ) : (
        <Tarjetas personas={encontradas} />
      )}
    </div>
  )
}

function Tarjetas({ personas }: { personas: DirectorioPersona[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {personas.map(p => {
        const tel = contacto(p)
        return (
          <li key={p.id}
              className={`bg-ink-0 border rounded-md p-3 ${
                p.soyYo ? 'border-brand-20 bg-brand-10/30' : 'border-brand-10'
              }`}>
            <p className="text-sm font-medium text-ink-100 truncate">
              {p.nombre}
              {p.soyYo && <span className="text-xs text-ink-40 font-normal ml-1.5">(vos)</span>}
            </p>
            <p className="text-xs text-ink-60 truncate">
              {[p.puesto, p.departamento].filter(Boolean).join(' · ') || 'Sin puesto'}
            </p>
            {p.sede && <p className="text-xs text-ink-40 truncate">{p.sede}</p>}

            <div className="mt-2 space-y-0.5">
              {p.email && (
                <a href={`mailto:${p.email}`}
                   className="text-xs text-brand-100 hover:text-brand-hover inline-flex items-center gap-1.5 truncate max-w-full">
                  <AtSign className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden />
                  <span className="truncate">{p.email}</span>
                </a>
              )}
              {/*
                El teléfono sale sólo si está cargado. Un renglón vacío con un icono se lee como
                "no tiene teléfono", que es distinto de "nadie lo cargó todavía" — y de las dos, la
                segunda es la verdadera hoy.
              */}
              {tel && (
                <p className="text-xs text-ink-60 inline-flex items-center gap-1.5">
                  <Phone className="w-3 h-3 shrink-0" strokeWidth={2} aria-hidden />
                  {tel}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
