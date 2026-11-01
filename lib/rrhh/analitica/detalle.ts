import { diasDelRango } from '@/lib/rrhh/calendario'
import { antiguedad } from '@/lib/rrhh/organigrama'
import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import type { TipoAlcance } from '../alcance'
import { cuentaComoAusentismo, type AusenciaAnalitica, type IncapacidadAnalitica } from './ausentismo'
import type { ContratoAnalitico, EvaluacionAnalitica, ProcesoAnalitico } from './contratos'
import { diaEnHonduras } from './dia-en-honduras'
import { altasEn, bajasEn, fechasIncompletas, plantillaA, sinFechaDeBaja } from './plantilla'
import type { PersonaAnalitica, Rango } from './tipos'
import { UMBRAL_SALDO_DIAS, VENTANA_VENCIMIENTO_DIAS, type SaldoAnalitico } from './vacaciones'
import { velarSegunAlcance } from './velo'

/**
 * Las listas por persona detrás de cada cifra del tablero. Todo se calcula con funciones puras a
 * partir de datos YA filtrados por alcance, ámbito y conjunto de ids (ver analitica-server.ts): este
 * módulo no consulta nada, así que no puede traer a alguien que el servidor no trajo.
 *
 * Cada fila lleva el `id` del colaborador (para enlazar a su ficha) y SOLO lo que se muestra: nunca
 * salario, diagnóstico, texto libre ni correo.
 */
export interface FichaPersona {
  id: string
  nombre: string
  departamento: string
  sede: string
  puesto: string
  empresa: string
  tipoContrato: string
  estadoLaboral: string
  inicio: string | null
  fin: string | null
}

interface Base { id: string; nombre: string; departamento: string }
export interface FilaPlantilla extends Base { sede: string; puesto: string; empresa: string; tipoContrato: string; ingreso: string | null; antiguedadMeses: number | null }
export interface FilaAlta extends Base { sede: string; puesto: string; empresa: string; tipoContrato: string; ingreso: string }
export interface FilaBaja extends Base { sede: string; puesto: string; empresa: string; ingreso: string | null; baja: string; antiguedadMeses: number | null }
export interface FilaIncompleta extends Base { sede: string; empresa: string; estadoLaboral: string; ingreso: string | null; baja: string | null; falta: string }
export interface FilaAusencia extends Base { fecha: string; tipo: string; cuenta: boolean }
export interface FilaIncapacidad extends Base { tipo: string; desde: string; hasta: string; dias: number }
export interface FilaFueraHoy extends Base { tipos: string[] }
export interface FilaSaldo extends Base { saldo: number; venceFecha: string | null; venceDias: number | null; masDe30: boolean; porVencer: boolean }
export type CubetaContrato = 'vencido' | '0-30' | '31-60' | '61-90'
export interface FilaContrato extends Base { tipoContrato: string; fin: string; diasRestantes: number; cubeta: CubetaContrato }
/** `enPeriodo`: creada dentro del rango, la misma regla que `evaluacionesDelPeriodo` (contratos.ts). No es columna. */
export interface FilaEvaluacion extends Base { periodo: string; estado: string; creada: string; enviada: string | null; diasDesdeEnvio: number | null; sinFirmar30: boolean; enPeriodo: boolean }
export interface FilaProceso extends Base { tipo: 'alta' | 'baja'; estado: string; fechaObjetivo: string | null }

export interface DetalleAnalitica {
  plantilla: FilaPlantilla[]
  altas: FilaAlta[]
  bajas: FilaBaja[]
  incompletos: FilaIncompleta[]
  ausencias: FilaAusencia[]
  incapacidades: FilaIncapacidad[]
  fueraHoy: FilaFueraHoy[]
  saldos: FilaSaldo[]
  contratos: FilaContrato[]
  evaluaciones: FilaEvaluacion[]
  procesos: FilaProceso[]
}

export interface EntradaDetalle {
  hoy: string
  rango: Rango
  alcanceTipo: TipoAlcance
  miEmployeeId: string | null
  personas: PersonaAnalitica[]
  fichas: ReadonlyMap<string, FichaPersona>
  ausencias: AusenciaAnalitica[]
  incapacidades: IncapacidadAnalitica[]
  saldos: SaldoAnalitico[]
  contratos: ContratoAnalitico[]
  evaluaciones: EvaluacionAnalitica[]
  procesos: ProcesoAnalitico[]
  /** Quién está fuera hoy, con los tipos YA velados por el servidor si corresponde. */
  fueraHoy: { employeeId: string; tipos: string[] }[]
}

const SIN_FICHA = (id: string): FichaPersona => ({
  id, nombre: '(sin nombre)', departamento: '', sede: '', puesto: '', empresa: '',
  tipoContrato: '', estadoLaboral: '', inicio: null, fin: null,
})
const meses = (ingreso: string | null, a: string): number | null => {
  const x = antiguedad(ingreso, a)
  return x ? x.anios * 12 + x.meses : null
}
const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es')
const enRango = (f: string, r: Rango) => f >= r.desde && f <= r.hasta

function queFalta(p: PersonaAnalitica): string {
  if (!p.start_date) return 'Sin fecha de ingreso'
  if (sinFechaDeBaja(p)) return 'Inactivo sin fecha de baja'
  return 'Baja anterior al ingreso'
}

export function armarDetalle(e: EntradaDetalle): DetalleAnalitica {
  const f = (id: string) => e.fichas.get(id) ?? SIN_FICHA(id)
  const base = (id: string): Base => ({ id, nombre: f(id).nombre, departamento: f(id).departamento })

  const plantilla: FilaPlantilla[] = plantillaA(e.personas, e.rango.hasta).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    tipoContrato: f(p.id).tipoContrato, ingreso: p.start_date, antiguedadMeses: meses(p.start_date, e.rango.hasta),
  })).sort(porNombre)

  const altas: FilaAlta[] = altasEn(e.personas, e.rango).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    tipoContrato: f(p.id).tipoContrato, ingreso: p.start_date!,
  })).sort((a, b) => a.ingreso.localeCompare(b.ingreso) || porNombre(a, b))

  const bajas: FilaBaja[] = bajasEn(e.personas, e.rango).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    ingreso: p.start_date, baja: p.end_date!, antiguedadMeses: meses(p.start_date, p.end_date!),
  })).sort((a, b) => a.baja.localeCompare(b.baja) || porNombre(a, b))

  const incompletos: FilaIncompleta[] = e.personas.filter(fechasIncompletas).map(p => ({
    ...base(p.id), sede: f(p.id).sede, empresa: f(p.id).empresa, estadoLaboral: p.estado_laboral,
    ingreso: p.start_date, baja: p.end_date, falta: queFalta(p),
  })).sort(porNombre)

  // `cuenta` se calcula con el tipo REAL y recién después se vela: velar antes lo daría por falso.
  const ausenciasDelPeriodo = e.ausencias.filter(a => enRango(a.fecha, e.rango))
    .map(a => ({ employee_id: a.employee_id, fecha: a.fecha, tipo: a.tipo, cuenta: cuentaComoAusentismo(a.tipo) }))
  const ausencias: FilaAusencia[] = velarSegunAlcance(ausenciasDelPeriodo, e.alcanceTipo, e.miEmployeeId)
    .map(a => ({ ...base(a.employee_id), fecha: a.fecha, tipo: a.tipo, cuenta: a.cuenta }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || porNombre(a, b))

  // Salud: solo para quien tiene alcance `todos` (roles de RRHH). Sin diagnóstico ni médico.
  const incapacidades: FilaIncapacidad[] = e.alcanceTipo !== 'todos' ? [] : e.incapacidades
    .filter(i => i.estado === 'registrada' && i.hasta >= e.rango.desde && i.desde <= e.rango.hasta)
    .map(i => ({
      ...base(i.employee_id), tipo: i.tipo, desde: i.desde, hasta: i.hasta,
      dias: diasDelRango(i.desde > e.rango.desde ? i.desde : e.rango.desde, i.hasta < e.rango.hasta ? i.hasta : e.rango.hasta).length,
    })).sort((a, b) => a.desde.localeCompare(b.desde) || porNombre(a, b))

  const fueraHoy: FilaFueraHoy[] = e.fueraHoy.map(x => ({ ...base(x.employeeId), tipos: x.tipos })).sort(porNombre)

  const saldos: FilaSaldo[] = e.saldos.map(s => {
    const dias = s.vencimiento ? diferenciaEnDias(e.hoy, s.vencimiento.fecha) : null
    return {
      ...base(s.employee_id), saldo: s.disponible,
      venceFecha: s.vencimiento?.fecha ?? null, venceDias: dias,
      masDe30: s.disponible > UMBRAL_SALDO_DIAS,
      porVencer: dias !== null && dias >= 0 && dias <= VENTANA_VENCIMIENTO_DIAS,
    }
  }).sort((a, b) => b.saldo - a.saldo || porNombre(a, b))

  const contratos: FilaContrato[] = []
  for (const c of e.contratos) {
    if (!c.vigente || !c.fecha_fin) continue
    const dias = diferenciaEnDias(e.hoy, c.fecha_fin)
    if (dias > 90) continue
    const cubeta: CubetaContrato = dias < 0 ? 'vencido' : dias <= 30 ? '0-30' : dias <= 60 ? '31-60' : '61-90'
    contratos.push({ ...base(c.employee_id), tipoContrato: c.tipo, fin: c.fecha_fin, diasRestantes: dias, cubeta })
  }
  contratos.sort((a, b) => a.diasRestantes - b.diasRestantes || porNombre(a, b))

  const evaluaciones: FilaEvaluacion[] = []
  for (const v of e.evaluaciones) {
    const creada = diaEnHonduras(v.created_at)
    const enviada = v.enviada_el ? diaEnHonduras(v.enviada_el) : null
    const dias = enviada ? diferenciaEnDias(enviada, e.hoy) : null
    const sinFirmar30 = v.estado === 'enviada' && dias !== null && dias > 30
    const enPeriodo = enRango(creada, e.rango)
    if (!enPeriodo && !sinFirmar30) continue
    evaluaciones.push({
      ...base(v.employee_id), periodo: v.periodo ?? '', estado: v.estado, creada, enviada,
      diasDesdeEnvio: dias, sinFirmar30, enPeriodo,
    })
  }
  evaluaciones.sort((a, b) => Number(b.sinFirmar30) - Number(a.sinFirmar30) || (b.diasDesdeEnvio ?? -1) - (a.diasDesdeEnvio ?? -1) || porNombre(a, b))

  const procesos: FilaProceso[] = e.procesos
    .filter(p => p.estado === 'abierto' || p.estado === 'bloqueado')
    .map(p => ({
      ...base(p.employee_id), tipo: p.tipo === 'onboarding' ? 'alta' as const : 'baja' as const,
      estado: p.estado, fechaObjetivo: p.fecha_objetivo ?? null,
    }))
    .sort((a, b) => (a.fechaObjetivo ?? '9999-99-99').localeCompare(b.fechaObjetivo ?? '9999-99-99') || porNombre(a, b))

  return { plantilla, altas, bajas, incompletos, ausencias, incapacidades, fueraHoy, saldos, contratos, evaluaciones, procesos }
}
