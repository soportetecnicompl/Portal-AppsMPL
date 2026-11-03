'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Button, clasesBoton } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { usePestanas } from '@/components/it-manager/ui'
import { BarChart3, Download } from 'lucide-react'
import type { DatosAnalitica, Etiquetado, Par } from '@/lib/rrhh/analitica/analitica'
import type { DetalleAnalitica } from '@/lib/rrhh/analitica/detalle'
import { etiquetaTipo } from '@/lib/rrhh/analitica/etiquetas'
import { LISTAS, type ColumnaDeLista } from '@/lib/rrhh/analitica/listas'
import type { ListaClave } from '@/lib/rrhh/analitica/recorte'
import { ListaDetalle } from './lista-detalle'
import { PESTANAS, construirQuery, type Pestana } from '@/lib/rrhh/analitica/parametros'
import { presetActivo, rangoDePreset, validarRango, type Preset } from '@/lib/rrhh/analitica/periodos'
import { formatearPorcentaje, formatearVariacion, variacion } from '@/lib/rrhh/analitica/variacion'

const NOMBRE_PESTANA: Record<Pestana, string> = {
  plantilla: 'Plantilla y movimiento', ausentismo: 'Ausentismo',
  vacaciones: 'Vacaciones y saldos', contratos: 'Contratos y desempeño',
}
const CAMPO = 'px-3 py-1.5 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand'

const TARJETA = 'rounded-md border bg-ink-0 p-4'
const VER_PERSONAS = <span className="mt-1 block text-[11px] font-medium text-brand-hover">Ver personas</span>

/** Con `onAbrir`, la tarjeta es un botón que despliega la lista de personas detrás de la cifra. */
function Tarjeta({
  titulo, valor, par, razon = false, ayuda, onAbrir, abierta = false,
}: { titulo: string; valor: string; par?: Par; razon?: boolean; ayuda?: string; onAbrir?: () => void; abierta?: boolean }) {
  const delta = par && par.anterior !== null ? variacion(par.actual, par.anterior) : null
  const contenido = (
    <>
      <span className="block text-xs font-medium text-ink-60">{titulo}</span>
      <span className="mt-1 block text-2xl font-bold text-brand-100">{valor}</span>
      {par && par.anterior !== null && (
        <span className="mt-1 block text-xs text-ink-60">{formatearVariacion(delta, razon ? 'razon' : 'numero')} frente al periodo anterior</span>
      )}
      {ayuda && <span className="mt-1 block text-[11px] text-ink-40">{ayuda}</span>}
    </>
  )
  if (!onAbrir) return <div role="group" aria-label={titulo} className={`${TARJETA} border-brand-10`}>{contenido}</div>
  return (
    <div role="group" aria-label={titulo}>
      <button type="button" aria-expanded={abierta} onClick={onAbrir}
              className={`${TARJETA} block h-full w-full text-left hover:border-brand-30 ${abierta ? 'border-brand-30' : 'border-brand-10'}`}>
        {contenido}
        {VER_PERSONAS}
      </button>
    </div>
  )
}

/** Con `onAbrir`, cada barra es un botón que abre la lista de ese ítem (recibe la clave del ítem). */
function Barras({
  titulo, items, onAbrir, abierta,
}: { titulo: string; items: Etiquetado[]; onAbrir?: (i: Etiquetado) => void; abierta?: (i: Etiquetado) => boolean }) {
  const max = Math.max(1, ...items.map(i => i.valor))
  const fila = (i: Etiquetado) => (
    <>
      <span className="flex justify-between"><span className="text-ink-100">{i.etiqueta}</span><span className="font-medium text-ink-100">{i.valor}</span></span>
      <span className="mt-1 block h-2 rounded-full bg-brand-10"><span className="block h-2 rounded-full bg-brand-hover" style={{ width: `${(i.valor / max) * 100}%` }} /></span>
    </>
  )
  return (
    <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
      <h3 className="mb-3 text-sm font-semibold text-brand-100">{titulo}</h3>
      {items.length === 0 ? <p className="text-sm text-ink-40">Sin datos.</p> : (
        <ul className="space-y-2">
          {items.map(i => (
            <li key={i.clave ?? 'sin'} className="text-sm">
              {onAbrir
                ? (
                  <button type="button" aria-expanded={abierta?.(i) ?? false} onClick={() => onAbrir(i)}
                          className="block w-full rounded-sm text-left hover:bg-brand-10/50">
                    {fila(i)}
                  </button>
                )
                : fila(i)}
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
  const base = tipo === 'incapacidad' ? 'Incapacidad (días hábiles)' : etiquetaTipo(tipo)
  return `${base}${cuenta ? '' : ' (contexto)'}`
}

type Fila<K extends ListaClave> = DetalleAnalitica[K][number]
type FilaBase = { id: string; nombre: string }
/** La lista abierta: cuál, con qué título y qué filas de ella (sin filtro, todas). */
interface Abierta { lista: ListaClave; titulo: string; filtro?: (f: never) => boolean }

/**
 * El tablero. Cada cifra con personas detrás abre su lista (una sola a la vez) con las columnas de
 * `LISTAS`, que es lo único que se pinta: nada de compensación, salud ni contacto.
 * `detalle` llega ya recortado; `totales` trae el tamaño real de cada lista.
 */
export function AnaliticaView({
  datos, pestanaInicial, aviso, detalle, totales, saldosEnError = false,
}: {
  datos: DatosAnalitica; pestanaInicial: Pestana; aviso: string | null
  /** Los saldos no se pudieron calcular: la pestaña de Vacaciones lo dice en vez de pintar ceros. */
  saldosEnError?: boolean
  detalle: DetalleAnalitica; totales: Record<ListaClave, number>
}) {
  const router = useRouter()
  const [pestana, setPestana] = useState<Pestana>(pestanaInicial)
  const [abierta, setAbierta] = useState<Abierta | null>(null)
  // Al abrir una lista se la trae a la vista: puede quedar bajo el pliegue y el clic parecería inerte.
  const regionLista = useRef<HTMLElement>(null)
  const claveAbierta = abierta ? `${abierta.lista}|${abierta.titulo}` : null
  useEffect(() => {
    if (claveAbierta) regionLista.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [claveAbierta])
  const esAbierta = (lista: ListaClave, titulo: string) => abierta?.lista === lista && abierta.titulo === titulo
  /** Abre la lista; si ya estaba abierta, la cierra. */
  function abrir<K extends ListaClave>(lista: K, titulo: string, filtro?: (f: Fila<K>) => boolean) {
    setAbierta(esAbierta(lista, titulo) ? null : { lista, titulo, filtro: filtro as Abierta['filtro'] })
  }
  /** Las props de una tarjeta clicable. */
  const abre = <K extends ListaClave>(lista: K, titulo: string, filtro?: (f: Fila<K>) => boolean) => ({
    titulo, abierta: esAbierta(lista, titulo), onAbrir: () => abrir(lista, titulo, filtro),
  })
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
    setAbierta(null)
    window.history.replaceState(null, '', `?${construirQuery({
      desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana: id,
    })}`)
  }
  const tabs = usePestanas(PESTANAS, pestana, cambiarPestana)

  const presets: { id: Preset; etiqueta: string }[] = [
    { id: 'mes', etiqueta: 'Mes' }, { id: 'trimestre', etiqueta: 'Trimestre' }, { id: 'anio', etiqueta: 'Año' },
  ]
  const p = datos.plantilla, a = datos.ausentismo, v = datos.vacaciones, c = datos.contratos

  let panelLista: ReactNode = null
  if (abierta) {
    const todas = detalle[abierta.lista] as FilaBase[]
    const filtro = abierta.filtro as ((f: FilaBase) => boolean) | undefined
    const filas = filtro ? todas.filter(filtro) : todas
    // Sin filtro, el total real de la lista. Con filtro, el de las filas filtradas; pero si la lista
    // llegó recortada no se sabe cuántas del filtro quedaron fuera: se dice que es parcial, sin
    // inventar un total del filtro.
    const total = totales[abierta.lista]
    const parcial = !!filtro && total > todas.length
    const def = LISTAS[abierta.lista]
    const columnas = def.columnas(p.porEmpresa !== null) as unknown as ColumnaDeLista<FilaBase>[]
    panelLista = (
      <ListaDetalle key={`${abierta.lista}|${abierta.titulo}`} ref={regionLista} titulo={abierta.titulo} columnas={columnas}
                    filas={filas} total={!filtro || parcial ? total : filas.length} unidad={def.unidad}
                    aviso={parcial ? `Lista parcial: solo se revisaron las primeras ${todas.length} de ${total} filas; el Excel trae todas.` : undefined}
                    onCerrar={() => setAbierta(null)} />
    )
  }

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
        <a href={`/portales/rrhh/analitica/exportar?desde=${datos.rango.desde}&hasta=${datos.rango.hasta}&comparar=${comparar ? 1 : 0}`}
           download className={clasesBoton({ variante: 'secundario', tamano: 'sm', className: 'ml-auto' })}>
          <Download className="w-4 h-4" strokeWidth={2} aria-hidden /> Exportar a Excel
        </a>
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
                {' '}
                <button type="button" className="font-medium underline"
                        aria-expanded={esAbierta('incompletos', LISTAS.incompletos.titulo)}
                        onClick={() => abrir('incompletos', LISTAS.incompletos.titulo)}>
                  Ver quiénes
                </button>
              </p>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta {...abre('plantilla', 'Plantilla al cierre')} valor={String(p.final)} ayuda={`Al inicio: ${p.inicial}`} />
              <Tarjeta {...abre('altas', 'Altas')} valor={num(p.altas.actual)} par={vp(p.altas)} />
              <Tarjeta {...abre('bajas', 'Bajas')} valor={num(p.bajas.actual)} par={vp(p.bajas)} />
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
              <Tarjeta {...abre('ausencias', 'Días de ausencia', f => f.cuenta)} valor={num(a.diasAusencia.actual)} par={vp(a.diasAusencia)} />
              <Tarjeta titulo="Días hábiles del periodo" valor={String(a.diasHabiles)} />
            </div>
            <Barras titulo="Por mes" items={a.serie.map(s => ({ clave: s.mes, etiqueta: s.mes, valor: s.dias }))} />
            <div className="grid gap-3 lg:grid-cols-2">
              <Barras titulo="Por departamento" items={a.porDepartamento} />
              <Barras titulo="Por tipo" items={a.porTipo.map(t => ({ clave: t.tipo, etiqueta: etiquetaTipoAusentismo(t.tipo, t.cuenta), valor: t.dias }))}
                      abierta={i => esAbierta('ausencias', `Ausencias: ${i.etiqueta}`)}
                      onAbrir={i => abrir('ausencias', `Ausencias: ${i.etiqueta}`, f => f.tipo === i.clave)} />
            </div>
            <Barras titulo="Incapacidades registradas (días corridos)" items={a.incapacidades.map(i => ({ clave: i.tipo, etiqueta: `${etiquetaTipo(i.tipo)} · ${i.casos} ${i.casos === 1 ? 'caso' : 'casos'}`, valor: i.dias }))}
                    abierta={i => esAbierta('incapacidades', `Incapacidades registradas: ${etiquetaTipo(i.clave ?? '')}`)}
                    onAbrir={i => abrir('incapacidades', `Incapacidades registradas: ${etiquetaTipo(i.clave ?? '')}`, f => f.tipo === i.clave)} />
            <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
              <h3 className="mb-2 text-sm font-semibold text-brand-100">Fuera hoy</h3>
              {detalle.fueraHoy.length === 0
                ? <EstadoVacio icono={BarChart3} titulo="Nadie está fuera hoy." className="p-6" />
                : (
                  <ul className="space-y-1 text-sm">
                    {detalle.fueraHoy.map(f => (
                      <li key={f.id}>
                        <a href={`/portales/rrhh/colaboradores/${f.id}`} className="text-brand-100 underline decoration-brand-30 hover:text-brand-hover">{f.nombre}</a>
                        {' '}<span className="text-ink-60">· {f.tipos.map(etiquetaTipo).join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          </>
        )}

        {pestana === 'vacaciones' && saldosEnError && (
          <p role="alert" className="rounded-md border border-brand-10 bg-ink-0 p-4 text-sm text-ink-80">
            No se pudieron calcular los saldos de vacaciones. Recargá la página; si sigue igual, avisá a soporte.
            Las demás pestañas no se ven afectadas.
          </p>
        )}
        {pestana === 'vacaciones' && !saldosEnError && (
          <>
            <p className="text-sm text-ink-60">Foto de hoy ({datos.hoy}): los saldos no dependen del periodo seleccionado.</p>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Tarjeta titulo="Días de vacaciones acumulados" valor={String(v.total)} />
              <Tarjeta {...abre('saldos', 'Con más de 30 días', f => f.masDe30)} valor={String(v.sobreUmbral)} ayuda="Personas con más de 30 días de saldo" />
              <Tarjeta {...abre('saldos', 'Por vencer en 90 días', f => f.porVencer)} valor={String(v.porVencer)} />
            </div>
            <Barras titulo="Saldo por departamento" items={v.porDepartamento} />
          </>
        )}

        {pestana === 'contratos' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta {...abre('contratos', 'Contratos que vencen en 30 días', f => f.cubeta === '0-30')} valor={String(c.d30)} />
              <Tarjeta {...abre('contratos', 'En 31 a 60 días', f => f.cubeta === '31-60')} valor={String(c.d60)} />
              <Tarjeta {...abre('contratos', 'En 61 a 90 días', f => f.cubeta === '61-90')} valor={String(c.d90)} />
              <Tarjeta {...abre('contratos', 'Vencidos sin cerrar', f => f.cubeta === 'vencido')} valor={String(c.vencidos)} ayuda="Siguen vigentes con fecha de fin pasada" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Las cifras por estado cuentan solo las creadas en el periodo; la lista, igual. */}
              <Tarjeta {...abre('evaluaciones', 'Evaluaciones en borrador', f => f.enPeriodo && f.estado === 'borrador')} valor={String(c.evaluaciones.borrador)} />
              <Tarjeta {...abre('evaluaciones', 'Evaluaciones enviadas', f => f.enPeriodo && f.estado === 'enviada')} valor={String(c.evaluaciones.enviada)} />
              <Tarjeta {...abre('evaluaciones', 'Evaluaciones firmadas', f => f.enPeriodo && f.estado === 'firmada')} valor={String(c.evaluaciones.firmada)} />
              <Tarjeta {...abre('evaluaciones', 'Sin firmar hace más de 30 días', f => f.sinFirmar30)} valor={String(c.evaluacionesSinFirmar)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Tarjeta {...abre('procesos', 'Altas en curso', f => f.tipo === 'alta')} valor={String(c.procesos.onboarding)} />
              <Tarjeta {...abre('procesos', 'Bajas en curso', f => f.tipo === 'baja')} valor={String(c.procesos.offboarding)} />
            </div>
          </>
        )}

        {panelLista}
      </div>
    </div>
  )
}
