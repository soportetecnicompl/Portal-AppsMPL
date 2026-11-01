import {
  ausentismoPorDepartamento, desgloseAusenciasPorTipo, diasDeAusentismo, incapacidadesPorTipo,
  serieMensual, tasaDeAusentismo, type AusenciaAnalitica, type IncapacidadAnalitica,
} from './ausentismo'
import {
  cubetasDeVencimiento, evaluacionesDelPeriodo, evaluacionesSinFirmar, procesosEnCurso,
  type ContratoAnalitico, type EvaluacionAnalitica, type ProcesoAnalitico,
} from './contratos'
import { diasHabiles, periodoAnterior } from './periodos'
import {
  altasEn, antiguedadPromedioMeses, bajasEn, datosIncompletos, desglosarPlantilla, plantillaFinal,
  plantillaInicial, plantillaPromedio, rotacion, type Desglose,
} from './plantilla'
import type { PersonaAnalitica, Rango } from './tipos'
import {
  porVencer, saldoPorDepartamento, saldoTotal, sobreUmbral, type SaldoAnalitico,
} from './vacaciones'

/**
 * El agregador: recibe datos YA filtrados por el conjunto de personas del usuario y devuelve todo
 * lo que la pantalla (y el CSV) necesitan. Es puro: no consulta nada, así que cada número se puede
 * probar sin base de datos. El alcance se aplica ANTES, en `analitica-server.ts`.
 */
export interface Par {
  actual: number | null
  anterior: number | null
}

export interface Etiquetado {
  clave: string | null
  etiqueta: string
  valor: number
}

export interface FueraHoy {
  colaborador: string
  tipos: string[]
}

export interface EntradaAnalitica {
  hoy: string
  rango: Rango
  comparar: boolean
  personas: PersonaAnalitica[]
  ausencias: AusenciaAnalitica[]
  incapacidades: IncapacidadAnalitica[]
  saldos: SaldoAnalitico[]
  contratos: ContratoAnalitico[]
  evaluaciones: EvaluacionAnalitica[]
  procesos: ProcesoAnalitico[]
  feriados: ReadonlySet<string>
  fueraHoy: FueraHoy[]
  nombresDepartamento: ReadonlyMap<string, string>
  nombresEmpresa: ReadonlyMap<string, string>
  consolidado: boolean
}

export interface DatosAnalitica {
  hoy: string
  rango: Rango
  anterior: Rango | null
  plantilla: {
    inicial: number
    final: number
    altas: Par
    bajas: Par
    rotacion: Par
    promedio: Par
    antiguedadMeses: number | null
    porDepartamento: Etiquetado[]
    porSede: Etiquetado[]
    porEmpresa: Etiquetado[] | null
    datosIncompletos: number
  }
  ausentismo: {
    tasa: Par
    diasAusencia: Par
    diasHabiles: number
    serie: { mes: string; dias: number }[]
    porDepartamento: Etiquetado[]
    porTipo: { tipo: string; dias: number; cuenta: boolean }[]
    incapacidades: { tipo: string; casos: number; dias: number }[]
    fueraHoy: FueraHoy[]
  }
  vacaciones: {
    total: number
    porDepartamento: Etiquetado[]
    sobreUmbral: number
    porVencer: number
    listaSobreUmbral: { employee_id: string; disponible: number }[]
    listaPorVencer: { employee_id: string; dias: number; fecha: string }[]
  }
  contratos: {
    vencidos: number
    d30: number
    d60: number
    d90: number
    evaluaciones: { borrador: number; enviada: number; firmada: number }
    evaluacionesSinFirmar: number
    procesos: { onboarding: number; offboarding: number }
  }
}

function etiquetar(
  desglose: readonly Desglose[], nombres: ReadonlyMap<string, string> | null, sinClave: string,
): Etiquetado[] {
  return desglose.map(d => ({
    clave: d.clave,
    etiqueta: d.clave === null ? sinClave : (nombres?.get(d.clave) ?? d.clave),
    valor: d.valor,
  }))
}

export function armarAnalitica(e: EntradaAnalitica): DatosAnalitica {
  const anterior = e.comparar ? periodoAnterior(e.rango) : null
  const par = (f: (r: Rango) => number | null): Par => ({
    actual: f(e.rango),
    anterior: anterior ? f(anterior) : null,
  })

  const promedio = (r: Rango) => plantillaPromedio(e.personas, r)
  const dias = (r: Rango) => diasDeAusentismo(e.ausencias, r)

  return {
    hoy: e.hoy,
    rango: e.rango,
    anterior,
    plantilla: {
      inicial: plantillaInicial(e.personas, e.rango),
      final: plantillaFinal(e.personas, e.rango),
      altas: par(r => altasEn(e.personas, r).length),
      bajas: par(r => bajasEn(e.personas, r).length),
      rotacion: par(r => rotacion(bajasEn(e.personas, r).length, promedio(r))),
      promedio: par(promedio),
      antiguedadMeses: antiguedadPromedioMeses(e.personas, e.rango.hasta),
      porDepartamento: etiquetar(
        desglosarPlantilla(e.personas, e.rango.hasta, 'departamento_id'), e.nombresDepartamento, 'Sin departamento',
      ),
      porSede: etiquetar(desglosarPlantilla(e.personas, e.rango.hasta, 'sede'), null, 'Sin sede'),
      porEmpresa: e.consolidado
        ? etiquetar(desglosarPlantilla(e.personas, e.rango.hasta, 'empresa_id'), e.nombresEmpresa, 'Sin empresa')
        : null,
      datosIncompletos: datosIncompletos(e.personas),
    },
    ausentismo: {
      tasa: par(r => tasaDeAusentismo(dias(r), promedio(r), diasHabiles(r, e.feriados))),
      diasAusencia: par(dias),
      diasHabiles: diasHabiles(e.rango, e.feriados),
      serie: serieMensual(e.ausencias, e.rango),
      porDepartamento: etiquetar(
        ausentismoPorDepartamento(e.ausencias, e.rango), e.nombresDepartamento, 'Sin departamento',
      ),
      porTipo: desgloseAusenciasPorTipo(e.ausencias, e.rango),
      incapacidades: incapacidadesPorTipo(e.incapacidades, e.rango),
      fueraHoy: e.fueraHoy,
    },
    vacaciones: {
      total: saldoTotal(e.saldos),
      porDepartamento: etiquetar(saldoPorDepartamento(e.saldos), e.nombresDepartamento, 'Sin departamento'),
      sobreUmbral: sobreUmbral(e.saldos).length,
      porVencer: porVencer(e.saldos, e.hoy).length,
      listaSobreUmbral: sobreUmbral(e.saldos).map(s => ({ employee_id: s.employee_id, disponible: s.disponible })),
      listaPorVencer: porVencer(e.saldos, e.hoy).map(s => ({
        employee_id: s.employee_id, dias: s.vencimiento!.dias, fecha: s.vencimiento!.fecha,
      })),
    },
    contratos: (() => {
      const c = cubetasDeVencimiento(e.contratos, e.hoy)
      return {
        vencidos: c.vencidos, d30: c.d30, d60: c.d60, d90: c.d90,
        evaluaciones: evaluacionesDelPeriodo(e.evaluaciones, e.rango),
        evaluacionesSinFirmar: evaluacionesSinFirmar(e.evaluaciones, e.hoy),
        procesos: procesosEnCurso(e.procesos),
      }
    })(),
  }
}
