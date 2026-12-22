'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  Briefcase, CircleCheck, GraduationCap, Plus, Trash2, TriangleAlert, Users,
} from 'lucide-react'
import type { Dependiente, Educacion, EmpleoAnterior } from '@/lib/rrhh/detalle-server'
import { edadDe, resumirBeneficiarios } from '@/lib/rrhh/detalle'
import {
  agregarDependiente, agregarEducacion, agregarEmpleoAnterior,
  eliminarDependiente, eliminarEducacion, eliminarEmpleoAnterior,
} from '@/lib/rrhh/detalle-actions'
import { Button } from '@/components/ui/button'

// Celular: 44 px de alto y 16 px de letra (con menos, iOS hace zoom al tocar el campo).
const INP = 'px-3 py-2 min-h-11 md:min-h-0 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand transition-colors'

const PARENTESCOS = [
  { v: 'conyuge', l: 'Cónyuge' }, { v: 'hijo', l: 'Hijo/a' }, { v: 'padre', l: 'Padre' },
  { v: 'madre', l: 'Madre' }, { v: 'hermano', l: 'Hermano/a' }, { v: 'otro', l: 'Otro' },
]
const NIVELES = [
  { v: 'primaria', l: 'Primaria' }, { v: 'secundaria', l: 'Secundaria' },
  { v: 'tecnico', l: 'Técnico' }, { v: 'universitario', l: 'Universitario' },
  { v: 'postgrado', l: 'Postgrado' }, { v: 'diplomado', l: 'Diplomado' }, { v: 'otro', l: 'Otro' },
]

interface Props {
  employeeId: string
  dependientes: Dependiente[]
  educacion: Educacion[]
  empleos: EmpleoAnterior[]
  hoy: string
  puedeEditar: boolean
  puedeEliminar: boolean
}

export function DetalleView({
  employeeId, dependientes, educacion, empleos, hoy, puedeEditar, puedeEliminar,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)

  const [dep, setDep] = useState({ nombre: '', parentesco: 'hijo', fecha_nacimiento: '', es_beneficiario: false, porcentaje: '' })
  const [edu, setEdu] = useState({ nivel: 'universitario', titulo: '', institucion: '', anio: '' })
  const [emp, setEmp] = useState({ empresa: '', puesto: '', desde: '', hasta: '' })

  const reparto = resumirBeneficiarios(dependientes)

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 6000)
  }

  function correr(accion: () => Promise<{ error: string } | { ok: true }>, exito: string, limpiar?: () => void) {
    startTransition(async () => {
      const r = await accion()
      if ('error' in r) { mostrar(r.error, false); return }
      mostrar(exito)
      limpiar?.()
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {/* Dependientes y beneficiarios */}
      <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-brand-10 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
            Dependientes y beneficiarios
          </h2>
          {reparto.cuantos > 0 && (
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              reparto.completo ? 'bg-success-10 text-success-150' : 'bg-warning-10 text-warning-150'
            }`}>
              {reparto.cuantos} {reparto.cuantos === 1 ? 'beneficiario' : 'beneficiarios'} · {reparto.suma}%
              {!reparto.completo && ' — no suma 100%'}
            </span>
          )}
        </div>

        <ul className="divide-y divide-brand-10">
          {dependientes.filter(d => d.activo).map(d => {
            const edad = edadDe(d.fecha_nacimiento, hoy)
            return (
              <li key={d.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm text-ink-100">{d.nombre}</span>
                <span className="text-xs text-ink-60">
                  {PARENTESCOS.find(p => p.v === d.parentesco)?.l ?? d.parentesco}
                </span>
                {edad !== null && <span className="text-xs text-ink-40">{edad} años</span>}
                {d.es_beneficiario && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-10 text-brand-100">
                    Beneficiario {d.porcentaje !== null ? `${d.porcentaje}%` : '— sin %'}
                  </span>
                )}
                {puedeEliminar && (
                  <button
                    onClick={() => correr(() => eliminarDependiente(employeeId, d.id), `${d.nombre} eliminado`)}
                    disabled={isPending}
                    className="ml-auto min-w-11 min-h-11 md:min-w-0 md:min-h-0 inline-flex items-center justify-center text-ink-40 hover:text-error-150 transition-colors shrink-0"
                    aria-label={`Eliminar ${d.nombre}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
          {dependientes.filter(d => d.activo).length === 0 && (
            <li className="px-4 py-5 text-sm text-ink-40">Sin dependientes registrados.</li>
          )}
        </ul>

        {puedeEditar && (
          <div className="px-4 py-3 border-t border-brand-10 bg-page/60 space-y-2">
            <div className="grid gap-2 sm:grid-cols-[1fr_9rem_10rem]">
              <input aria-label="Nombre completo" className={INP} placeholder="Nombre completo" value={dep.nombre}
                onChange={e => setDep(d => ({ ...d, nombre: e.target.value }))} />
              <select aria-label="Parentesco" className={INP} value={dep.parentesco}
                onChange={e => setDep(d => ({ ...d, parentesco: e.target.value }))}>
                {PARENTESCOS.map(p => <option key={p.v} value={p.v}>{p.l}</option>)}
              </select>
              <input type="date" aria-label="Fecha de nacimiento" className={INP} value={dep.fecha_nacimiento}
                onChange={e => setDep(d => ({ ...d, fecha_nacimiento: e.target.value }))} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-ink-60">
                <input type="checkbox" checked={dep.es_beneficiario}
                  onChange={e => setDep(d => ({ ...d, es_beneficiario: e.target.checked }))} />
                Es beneficiario
              </label>
              {dep.es_beneficiario && (
                <input type="number" min="0.01" max="100" step="0.01" className={`${INP} w-28`}
                  placeholder="%" value={dep.porcentaje}
                  onChange={e => setDep(d => ({ ...d, porcentaje: e.target.value }))} />
              )}
              <Button
                tamano="tactil"
                disabled={isPending || !dep.nombre.trim()}
                className="ml-auto"
                onClick={() => correr(
                  () => agregarDependiente(employeeId, {
                    nombre: dep.nombre,
                    parentesco: dep.parentesco,
                    fecha_nacimiento: dep.fecha_nacimiento || null,
                    es_beneficiario: dep.es_beneficiario,
                    porcentaje: dep.porcentaje ? Number(dep.porcentaje) : null,
                  }),
                  `${dep.nombre.trim()} agregado`,
                  () => setDep({ nombre: '', parentesco: 'hijo', fecha_nacimiento: '', es_beneficiario: false, porcentaje: '' }),
                )}
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Agregar
              </Button>
            </div>
            {dep.es_beneficiario && (
              <p className="text-[10px] text-ink-40 leading-snug">
                Los porcentajes de todos los beneficiarios tienen que sumar 100%. Si no cuadra, el
                sistema lo rechaza y dice cuánto falta.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Educación */}
      <Lista
        titulo="Educación"
        Icon={GraduationCap}
        vacio="Sin estudios registrados."
        items={educacion.map(e => ({
          id: e.id,
          principal: e.titulo || NIVELES.find(n => n.v === e.nivel)?.l || e.nivel,
          secundario: [e.institucion, e.anio].filter(Boolean).join(' · '),
          etiqueta: NIVELES.find(n => n.v === e.nivel)?.l,
        }))}
        puedeEliminar={puedeEliminar}
        isPending={isPending}
        onEliminar={id => correr(() => eliminarEducacion(employeeId, id), 'Registro eliminado')}
        formulario={puedeEditar ? (
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr_1fr_6rem_auto]">
            <select aria-label="Nivel de estudio" className={INP} value={edu.nivel} onChange={e => setEdu(d => ({ ...d, nivel: e.target.value }))}>
              {NIVELES.map(n => <option key={n.v} value={n.v}>{n.l}</option>)}
            </select>
            <input className={INP} placeholder="Título" value={edu.titulo}
              onChange={e => setEdu(d => ({ ...d, titulo: e.target.value }))} />
            <input className={INP} placeholder="Institución" value={edu.institucion}
              onChange={e => setEdu(d => ({ ...d, institucion: e.target.value }))} />
            <input type="number" className={INP} placeholder="Año" value={edu.anio}
              onChange={e => setEdu(d => ({ ...d, anio: e.target.value }))} />
            <Button tamano="tactil" disabled={isPending} aria-label="Agregar estudio"
              onClick={() => correr(
                () => agregarEducacion(employeeId, {
                  nivel: edu.nivel, titulo: edu.titulo, institucion: edu.institucion,
                  anio: edu.anio ? Number(edu.anio) : null,
                }),
                'Estudio agregado',
                () => setEdu({ nivel: 'universitario', titulo: '', institucion: '', anio: '' }),
              )}>
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> <span className="md:sr-only">Agregar</span>
            </Button>
          </div>
        ) : null}
      />

      {/* Historial laboral */}
      <Lista
        titulo="Historial laboral anterior a MPL"
        Icon={Briefcase}
        vacio="Sin empleos anteriores registrados."
        nota="La trayectoria DENTRO de MPL no va acá: sale de la pestaña Trayectoria, que se alimenta de los movimientos del expediente."
        items={empleos.map(e => ({
          id: e.id,
          principal: e.empresa,
          secundario: [e.puesto, [e.desde, e.hasta].filter(Boolean).join(' a '), e.motivo_salida]
            .filter(Boolean).join(' · '),
        }))}
        puedeEliminar={puedeEliminar}
        isPending={isPending}
        onEliminar={id => correr(() => eliminarEmpleoAnterior(employeeId, id), 'Empleo eliminado')}
        formulario={puedeEditar ? (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_9rem_auto]">
            <input className={INP} placeholder="Empresa" value={emp.empresa}
              onChange={e => setEmp(d => ({ ...d, empresa: e.target.value }))} />
            <input className={INP} placeholder="Puesto" value={emp.puesto}
              onChange={e => setEmp(d => ({ ...d, puesto: e.target.value }))} />
            <input type="date" aria-label="Desde" className={INP} value={emp.desde}
              onChange={e => setEmp(d => ({ ...d, desde: e.target.value }))} />
            <input type="date" aria-label="Hasta" className={INP} value={emp.hasta}
              onChange={e => setEmp(d => ({ ...d, hasta: e.target.value }))} />
            <Button tamano="tactil" disabled={isPending || !emp.empresa.trim()} aria-label="Agregar empleo anterior"
              onClick={() => correr(
                () => agregarEmpleoAnterior(employeeId, {
                  empresa: emp.empresa, puesto: emp.puesto,
                  desde: emp.desde || null, hasta: emp.hasta || null,
                }),
                'Empleo agregado',
                () => setEmp({ empresa: '', puesto: '', desde: '', hasta: '' }),
              )}>
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> <span className="md:sr-only">Agregar</span>
            </Button>
          </div>
        ) : null}
      />
    </div>
  )
}

function Lista({ titulo, Icon, vacio, nota, items, puedeEliminar, isPending, onEliminar, formulario }: {
  titulo: string
  Icon: typeof Users
  vacio: string
  nota?: string
  items: { id: string; principal: string; secundario: string; etiqueta?: string }[]
  puedeEliminar: boolean
  isPending: boolean
  onEliminar: (id: string) => void
  formulario: React.ReactNode
}) {
  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 flex items-center gap-1.5">
          <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          {titulo}
        </h2>
        {nota && <p className="text-[10px] text-ink-40 mt-1 leading-snug">{nota}</p>}
      </div>
      <ul className="divide-y divide-brand-10">
        {items.map(i => (
          <li key={i.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm text-ink-100">{i.principal}</span>
            {i.etiqueta && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-10 text-brand-100">{i.etiqueta}</span>}
            {i.secundario && <span className="text-xs text-ink-60">{i.secundario}</span>}
            {puedeEliminar && (
              <button onClick={() => onEliminar(i.id)} disabled={isPending}
                className="ml-auto min-w-11 min-h-11 md:min-w-0 md:min-h-0 inline-flex items-center justify-center text-ink-40 hover:text-error-150 transition-colors shrink-0"
                aria-label={`Eliminar ${i.principal}`}>
                <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
              </button>
            )}
          </li>
        ))}
        {items.length === 0 && <li className="px-4 py-5 text-sm text-ink-40">{vacio}</li>}
      </ul>
      {formulario && <div className="px-4 py-3 border-t border-brand-10 bg-page/60">{formulario}</div>}
    </section>
  )
}
