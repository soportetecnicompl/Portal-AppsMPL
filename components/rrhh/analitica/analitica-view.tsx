'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { usePestanas } from '@/components/it-manager/ui'
import { BarChart3, Download } from 'lucide-react'
import { descargarCsv } from '@/lib/csv'
import { csvDeAnalitica, nombreDeArchivo } from '@/lib/rrhh/analitica/csv'
import type { ResultadoAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import type { Etiquetado, Par } from '@/lib/rrhh/analitica/analitica'
import { PESTANAS, construirQuery, type Pestana } from '@/lib/rrhh/analitica/parametros'
import { presetActivo, rangoDePreset, validarRango, type Preset } from '@/lib/rrhh/analitica/periodos'
import { formatearPorcentaje, formatearVariacion, variacion } from '@/lib/rrhh/analitica/variacion'

const NOMBRE_PESTANA: Record<Pestana, string> = {
  plantilla: 'Plantilla y movimiento', ausentismo: 'Ausentismo',
  vacaciones: 'Vacaciones y saldos', contratos: 'Contratos y desempeño',
}
const NOMBRE_TIPO: Record<string, string> = {
  permiso_con_sueldo: 'Permiso con sueldo', permiso_sin_sueldo: 'Permiso sin sueldo',
  incapacidad: 'Incapacidad', falta_injustificada: 'Falta injustificada',
  vacaciones: 'Vacaciones', home_office: 'Home office', enfermedad: 'Enfermedad',
  maternidad: 'Maternidad', riesgo_profesional: 'Riesgo profesional',
}
const nombreTipo = (t: string) => NOMBRE_TIPO[t] ?? t

const CAMPO = 'px-3 py-1.5 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand'

function Tarjeta({
  titulo, valor, par, razon = false, ayuda,
}: { titulo: string; valor: string; par?: Par; razon?: boolean; ayuda?: string }) {
  const delta = par && par.anterior !== null ? variacion(par.actual, par.anterior) : null
  return (
    <div role="group" aria-label={titulo} className="rounded-md border border-brand-10 bg-ink-0 p-4">
      <p className="text-xs font-medium text-ink-60">{titulo}</p>
      <p className="mt-1 text-2xl font-bold text-brand-100">{valor}</p>
      {par && par.anterior !== null && (
        <p className="mt-1 text-xs text-ink-60">{formatearVariacion(delta, razon ? 'razon' : 'numero')} frente al periodo anterior</p>
      )}
      {ayuda && <p className="mt-1 text-[11px] text-ink-40">{ayuda}</p>}
    </div>
  )
}

function Barras({ titulo, items }: { titulo: string; items: Etiquetado[] }) {
  const max = Math.max(1, ...items.map(i => i.valor))
  return (
    <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
      <h3 className="mb-3 text-sm font-semibold text-brand-100">{titulo}</h3>
      {items.length === 0 ? <p className="text-sm text-ink-40">Sin datos.</p> : (
        <ul className="space-y-2">
          {items.map(i => (
            <li key={i.clave ?? 'sin'} className="text-sm">
              <div className="flex justify-between"><span className="text-ink-100">{i.etiqueta}</span><span className="font-medium text-ink-100">{i.valor}</span></div>
              <div className="mt-1 h-2 rounded-full bg-brand-10"><div className="h-2 rounded-full bg-brand-hover" style={{ width: `${(i.valor / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const num = (n: number | null) => (n === null ? '—' : String(Math.round(n * 10) / 10).replace('.', ','))

/** La incapacidad de ausentismo cuenta días hábiles; la de "registradas", días corridos: no son comparables. */
const etiquetaTipoAusentismo = (tipo: string, cuenta: boolean) => {
  const base = tipo === 'incapacidad' ? 'Incapacidad (días hábiles)' : nombreTipo(tipo)
  return `${base}${cuenta ? '' : ' (contexto)'}`
}

export function AnaliticaView({
  datos, pestanaInicial, aviso,
}: { datos: ResultadoAnalitica; pestanaInicial: Pestana; aviso: string | null }) {
  const router = useRouter()
  const [pestana, setPestana] = useState<Pestana>(pestanaInicial)
  const comparar = datos.anterior !== null
  const activo = presetActivo(datos.rango, datos.hoy)
  /** Sin comparar no se pasa el par: la tarjeta no muestra variación. */
  const vp = (x: Par) => (comparar ? x : undefined)

  function ir(cambios: Partial<{ desde: string; hasta: string; comparar: boolean }>) {
    router.push(`?${construirQuery({
      desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana, ...cambios,
    })}`)
  }
  // Borradores: el campo date dispara change con valores válidos a medio teclear (año 0002, 0020...).
  const [desdeBorrador, setDesdeBorrador] = useState(datos.rango.desde)
  const [hastaBorrador, setHastaBorrador] = useState(datos.rango.hasta)
  // Se reinician cuando el servidor responde con otro rango (ajuste de estado durante el render).
  const rangoActual = `${datos.rango.desde}|${datos.rango.hasta}`
  const [rangoVisto, setRangoVisto] = useState(rangoActual)
  if (rangoVisto !== rangoActual) {
    setRangoVisto(rangoActual)
    setDesdeBorrador(datos.rango.desde)
    setHastaBorrador(datos.rango.hasta)
  }

  /** Un rango candidato solo se navega si es completo, razonable y distinto del actual. */
  function candidatoValido(desde: string, hasta: string) {
    if (!desde || !hasta || Number(desde.slice(0, 4)) < 1900 || Number(hasta.slice(0, 4)) < 1900) return false
    return !validarRango({ desde, hasta }, datos.hoy).corregido
  }
  function editarFecha(campo: 'desde' | 'hasta', valor: string) {
    const desde = campo === 'desde' ? valor : desdeBorrador
    const hasta = campo === 'hasta' ? valor : hastaBorrador
    if (campo === 'desde') setDesdeBorrador(valor); else setHastaBorrador(valor)
    if (candidatoValido(desde, hasta) && (desde !== datos.rango.desde || hasta !== datos.rango.hasta)) ir({ desde, hasta })
  }
  function salirDeFecha() {
    if (!candidatoValido(desdeBorrador, hastaBorrador)) {
      setDesdeBorrador(datos.rango.desde)
      setHastaBorrador(datos.rango.hasta)
    } else if (desdeBorrador !== datos.rango.desde || hastaBorrador !== datos.rango.hasta) {
      ir({ desde: desdeBorrador, hasta: hastaBorrador })
    }
  }
  function cambiarPestana(id: Pestana) {
    setPestana(id)
    window.history.replaceState(null, '', `?${construirQuery({
      desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana: id,
    })}`)
  }
  const tabs = usePestanas(PESTANAS, pestana, cambiarPestana)

  const presets: { id: Preset; etiqueta: string }[] = [
    { id: 'mes', etiqueta: 'Mes' }, { id: 'trimestre', etiqueta: 'Trimestre' }, { id: 'anio', etiqueta: 'Año' },
  ]
  const p = datos.plantilla, a = datos.ausentismo, v = datos.vacaciones, c = datos.contratos

  return (
    <div className="p-6 space-y-5">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1.5" role="group" aria-label="Periodos rápidos">
          {presets.map(pr => (
            <Button key={pr.id} tamano="sm" variante={activo === pr.id ? 'primario' : 'secundario'}
                    aria-pressed={activo === pr.id}
                    onClick={() => { const r = rangoDePreset(pr.id, datos.hoy); ir({ desde: r.desde, hasta: r.hasta }) }}>
              {pr.etiqueta}
            </Button>
          ))}
        </div>
        <label className="text-xs text-ink-60">Desde
          <input type="date" aria-label="Desde" className={`${CAMPO} ml-2`} value={desdeBorrador}
                 onChange={e => editarFecha('desde', e.target.value)} onBlur={salirDeFecha} />
        </label>
        <label className="text-xs text-ink-60">Hasta
          <input type="date" aria-label="Hasta" className={`${CAMPO} ml-2`} value={hastaBorrador}
                 onChange={e => editarFecha('hasta', e.target.value)} onBlur={salirDeFecha} />
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-100">
          <input type="checkbox" aria-label="Comparar con el periodo anterior" checked={comparar}
                 onChange={e => ir({ comparar: e.target.checked })} />
          Comparar con el periodo anterior
        </label>
        <Button variante="secundario" tamano="sm" className="ml-auto"
                icono={<Download className="w-4 h-4" strokeWidth={2} aria-hidden />}
                onClick={() => descargarCsv(nombreDeArchivo(datos, pestana), csvDeAnalitica(datos, pestana))}>
          Exportar CSV
        </Button>
      </header>

      {aviso && <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-sm text-warning-200">{aviso}</p>}

      <div {...tabs.tablist} className="flex gap-1 border-b border-brand-10">
        {PESTANAS.map(id => (
          <button key={id} {...tabs.tab(id)} className={`px-3 py-2 text-sm font-medium border-b-2 ${pestana === id ? 'border-brand text-brand-100' : 'border-transparent text-ink-60 hover:text-brand-100'}`}>
            {NOMBRE_PESTANA[id]}
          </button>
        ))}
      </div>

      <div {...tabs.panel} className="space-y-4 outline-none">
        {pestana === 'plantilla' && (
          <>
            {p.datosIncompletos > 0 && (
              <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-sm text-warning-200">
                {p.datosIncompletos} {p.datosIncompletos === 1 ? 'persona' : 'personas'} con fechas de ingreso o baja incompletas o incoherentes: no cuentan en la plantilla hasta que RRHH las corrija.
              </p>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Plantilla al cierre" valor={String(p.final)} ayuda={`Al inicio: ${p.inicial}`} />
              <Tarjeta titulo="Altas" valor={num(p.altas.actual)} par={vp(p.altas)} />
              <Tarjeta titulo="Bajas" valor={num(p.bajas.actual)} par={vp(p.bajas)} />
              <Tarjeta titulo="Rotación" valor={formatearPorcentaje(p.rotacion.actual)} par={vp(p.rotacion)} razon ayuda="Bajas ÷ plantilla promedio del periodo" />
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <Barras titulo="Por departamento" items={p.porDepartamento} />
              <Barras titulo="Por sede" items={p.porSede} />
              {p.porEmpresa && <Barras titulo="Por empresa" items={p.porEmpresa} />}
            </div>
            {p.antiguedadMeses !== null && (
              <p className="text-sm text-ink-60">Antigüedad promedio: {Math.floor(p.antiguedadMeses / 12)} años y {Math.round(p.antiguedadMeses % 12)} meses.</p>
            )}
          </>
        )}

        {pestana === 'ausentismo' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Tarjeta titulo="Tasa de ausentismo" valor={formatearPorcentaje(a.tasa.actual)} par={vp(a.tasa)} razon ayuda="Días de ausencia ÷ (plantilla promedio × días hábiles). No incluye vacaciones ni home office." />
              <Tarjeta titulo="Días de ausencia" valor={num(a.diasAusencia.actual)} par={vp(a.diasAusencia)} />
              <Tarjeta titulo="Días hábiles del periodo" valor={String(a.diasHabiles)} />
            </div>
            <Barras titulo="Por mes" items={a.serie.map(s => ({ clave: s.mes, etiqueta: s.mes, valor: s.dias }))} />
            <div className="grid gap-3 lg:grid-cols-2">
              <Barras titulo="Por departamento" items={a.porDepartamento} />
              <Barras titulo="Por tipo" items={a.porTipo.map(t => ({ clave: t.tipo, etiqueta: etiquetaTipoAusentismo(t.tipo, t.cuenta), valor: t.dias }))} />
            </div>
            <Barras titulo="Incapacidades registradas (días corridos)" items={a.incapacidades.map(i => ({ clave: i.tipo, etiqueta: `${nombreTipo(i.tipo)} · ${i.casos} ${i.casos === 1 ? 'caso' : 'casos'}`, valor: i.dias }))} />
            <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
              <h3 className="mb-2 text-sm font-semibold text-brand-100">Fuera hoy</h3>
              {a.fueraHoy.length === 0
                ? <EstadoVacio icono={BarChart3} titulo="Nadie está fuera hoy." className="p-6" />
                : <ul className="space-y-1 text-sm">{a.fueraHoy.map(f => <li key={f.colaborador}><span className="text-ink-100">{f.colaborador}</span> <span className="text-ink-60">· {f.tipos.map(nombreTipo).join(', ')}</span></li>)}</ul>}
            </section>
          </>
        )}

        {pestana === 'vacaciones' && (
          <>
            <p className="text-sm text-ink-60">Foto de hoy ({datos.hoy}): los saldos no dependen del periodo seleccionado.</p>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Tarjeta titulo="Días de vacaciones acumulados" valor={String(v.total)} />
              <Tarjeta titulo="Con más de 30 días" valor={String(v.sobreUmbral)} ayuda="Personas con más de 30 días de saldo" />
              <Tarjeta titulo="Por vencer en 90 días" valor={String(v.porVencer)} />
            </div>
            <Barras titulo="Saldo por departamento" items={v.porDepartamento} />
            {v.listaPorVencer.length > 0 && (
              <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
                <h3 className="mb-2 text-sm font-semibold text-brand-100">Saldos por vencer</h3>
                <ul className="space-y-1 text-sm">{v.listaPorVencer.map(x => <li key={x.employee_id}><span className="text-ink-100">{datos.nombresDePersonas[x.employee_id] ?? '—'}</span> <span className="text-ink-60">· {x.dias} días el {x.fecha}</span></li>)}</ul>
              </section>
            )}
            {v.listaSobreUmbral.length > 0 && (
              <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
                <h3 className="mb-2 text-sm font-semibold text-brand-100">Con más de 30 días acumulados</h3>
                <ul className="space-y-1 text-sm">{v.listaSobreUmbral.map(x => <li key={x.employee_id}><span className="text-ink-100">{datos.nombresDePersonas[x.employee_id] ?? '—'}</span> <span className="text-ink-60">· {x.disponible} días</span></li>)}</ul>
              </section>
            )}
          </>
        )}

        {pestana === 'contratos' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Contratos que vencen en 30 días" valor={String(c.d30)} />
              <Tarjeta titulo="En 31 a 60 días" valor={String(c.d60)} />
              <Tarjeta titulo="En 61 a 90 días" valor={String(c.d90)} />
              <Tarjeta titulo="Vencidos sin cerrar" valor={String(c.vencidos)} ayuda="Siguen vigentes con fecha de fin pasada" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Evaluaciones en borrador" valor={String(c.evaluaciones.borrador)} />
              <Tarjeta titulo="Evaluaciones enviadas" valor={String(c.evaluaciones.enviada)} />
              <Tarjeta titulo="Evaluaciones firmadas" valor={String(c.evaluaciones.firmada)} />
              <Tarjeta titulo="Sin firmar hace más de 30 días" valor={String(c.evaluacionesSinFirmar)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Tarjeta titulo="Altas en curso" valor={String(c.procesos.onboarding)} />
              <Tarjeta titulo="Bajas en curso" valor={String(c.procesos.offboarding)} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
