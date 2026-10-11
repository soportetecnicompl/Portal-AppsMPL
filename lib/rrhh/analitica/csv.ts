import { generarCsv, type ColumnaCsv } from '@/lib/csv'
import type { DatosAnalitica, Par } from './analitica'
import type { Pestana } from './parametros'

/**
 * El CSV de cada pestaña, en formato largo (indicador, detalle, periodo, valor): se abre en Excel y
 * se filtra sin reconstruir columnas. Emite lo mismo que muestra la pantalla y nada más: no hay
 * salarios, diagnósticos ni texto libre, porque la analítica nunca los lee (ver columnas.ts).
 * Una razón sin base sale vacía (null), no como 0.
 */
export interface FilaCsv {
  indicador: string
  detalle: string
  periodo: string
  valor: string | number | null
}

const etiquetaRango = (r: { desde: string; hasta: string }) => `${r.desde} a ${r.hasta}`

function filasDePar(d: DatosAnalitica, indicador: string, par: Par, detalle = ''): FilaCsv[] {
  const filas: FilaCsv[] = [{ indicador, detalle, periodo: etiquetaRango(d.rango), valor: par.actual }]
  if (d.anterior) filas.push({ indicador, detalle, periodo: etiquetaRango(d.anterior), valor: par.anterior })
  return filas
}

export function filasDeCsv(d: DatosAnalitica, pestana: Pestana): FilaCsv[] {
  const periodo = etiquetaRango(d.rango)
  const hoy = d.hoy
  switch (pestana) {
    case 'plantilla': {
      const p = d.plantilla
      return [
        { indicador: 'Plantilla al inicio', detalle: '', periodo, valor: p.inicial },
        { indicador: 'Plantilla al cierre', detalle: '', periodo, valor: p.final },
        ...filasDePar(d, 'Altas', p.altas),
        ...filasDePar(d, 'Bajas', p.bajas),
        ...filasDePar(d, 'Rotación', p.rotacion),
        ...filasDePar(d, 'Plantilla promedio', p.promedio),
        ...p.porDepartamento.map(x => ({ indicador: 'Plantilla por departamento', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...p.porSede.map(x => ({ indicador: 'Plantilla por sede', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...(p.porEmpresa ?? []).map(x => ({ indicador: 'Plantilla por empresa', detalle: x.etiqueta, periodo, valor: x.valor })),
        { indicador: 'Personas con fechas incompletas', detalle: '', periodo, valor: p.datosIncompletos },
      ]
    }
    case 'ausentismo': {
      const a = d.ausentismo
      return [
        ...filasDePar(d, 'Tasa de ausentismo', a.tasa),
        ...filasDePar(d, 'Días de ausencia', a.diasAusencia),
        { indicador: 'Días hábiles', detalle: '', periodo, valor: a.diasHabiles },
        ...a.serie.map(s => ({ indicador: 'Ausentismo por mes', detalle: s.mes, periodo, valor: s.dias })),
        ...a.porDepartamento.map(x => ({ indicador: 'Ausentismo por departamento', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...a.porTipo.map(t => ({ indicador: t.cuenta ? 'Ausencias por tipo' : 'Contexto (no cuenta)', detalle: t.tipo, periodo, valor: t.dias })),
        ...a.incapacidades.flatMap(i => [
          { indicador: 'Incapacidades: casos', detalle: i.tipo, periodo, valor: i.casos },
          { indicador: 'Incapacidades: días', detalle: i.tipo, periodo, valor: i.dias },
        ]),
        ...a.fueraHoy.map(f => ({ indicador: 'Fuera hoy', detalle: f.colaborador, periodo: hoy, valor: f.tipos.join(' / ') })),
      ]
    }
    case 'vacaciones': {
      const v = d.vacaciones
      return [
        { indicador: 'Días de vacaciones acumulados', detalle: '', periodo: hoy, valor: v.total },
        ...v.porDepartamento.map(x => ({ indicador: 'Saldo por departamento', detalle: x.etiqueta, periodo: hoy, valor: x.valor })),
        { indicador: 'Personas con más de 30 días', detalle: '', periodo: hoy, valor: v.sobreUmbral },
        { indicador: 'Saldos por vencer en 90 días', detalle: '', periodo: hoy, valor: v.porVencer },
      ]
    }
    case 'contratos': {
      const c = d.contratos
      return [
        { indicador: 'Contratos que vencen en 30 días', detalle: '', periodo: hoy, valor: c.d30 },
        { indicador: 'Contratos que vencen en 31 a 60 días', detalle: '', periodo: hoy, valor: c.d60 },
        { indicador: 'Contratos que vencen en 61 a 90 días', detalle: '', periodo: hoy, valor: c.d90 },
        { indicador: 'Contratos vencidos sin cerrar', detalle: '', periodo: hoy, valor: c.vencidos },
        { indicador: 'Evaluaciones en borrador', detalle: '', periodo, valor: c.evaluaciones.borrador },
        { indicador: 'Evaluaciones enviadas', detalle: '', periodo, valor: c.evaluaciones.enviada },
        { indicador: 'Evaluaciones firmadas', detalle: '', periodo, valor: c.evaluaciones.firmada },
        { indicador: 'Evaluaciones sin firmar hace más de 30 días', detalle: '', periodo: hoy, valor: c.evaluacionesSinFirmar },
        { indicador: 'Altas en curso', detalle: '', periodo: hoy, valor: c.procesos.onboarding },
        { indicador: 'Bajas en curso', detalle: '', periodo: hoy, valor: c.procesos.offboarding },
      ]
    }
  }
}

const COLUMNAS: ColumnaCsv<FilaCsv>[] = [
  { encabezado: 'Indicador', valor: f => f.indicador },
  { encabezado: 'Detalle', valor: f => f.detalle },
  { encabezado: 'Periodo', valor: f => f.periodo },
  { encabezado: 'Valor', valor: f => f.valor },
]

export function csvDeAnalitica(d: DatosAnalitica, pestana: Pestana): string {
  return generarCsv(filasDeCsv(d, pestana), COLUMNAS)
}

export function nombreDeArchivo(d: DatosAnalitica, pestana: Pestana): string {
  return `analitica-${pestana}-${d.rango.desde}-a-${d.rango.hasta}.csv`
}
