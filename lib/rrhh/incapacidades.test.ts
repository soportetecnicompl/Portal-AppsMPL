import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  ESTADOS_INCAPACIDAD, TIPOS_INCAPACIDAD, TIPOS_INCAPACIDAD_OFRECIDOS,
  claveDelTipo, contrasteBoleta, diasDeIncapacidad, esVigente, parametroVigente, repartir,
  tieneDiasMaterializados, transicionIncapacidadValida, validarReporte,
  type ParametroLegal,
} from './incapacidades'

// ── Feriados de prueba ──────────────────────────────────────────────────────────
// El 14 de abril (Día de las Américas) y el 1 de mayo son fijos y reales. Se usan porque caen en
// días de semana en 2026, así que su efecto sobre el conteo se ve.
const FERIADOS = new Set(['2026-04-14', '2026-05-01'])
const CARGADOS = new Set([2026])

const param = (p: Partial<ParametroLegal> & { clave: string }): ParametroLegal => ({
  valor: null,
  unidad: 'dias_calendario',
  vigente_desde: '2026-01-01',
  vigente_hasta: null,
  fuente: '',
  nota: '',
  ...p,
})

const ENFERMEDAD = 'incapacidad.enfermedad.dias_patrono'
const MATERNIDAD = 'incapacidad.maternidad.dias_patrono'

// ════════════════════════════════════════════════════════════════════════════════
describe('claveDelTipo', () => {
  /**
   * La clave se ARMA, no se escribe a mano en cada llamada. Un typo en una clave no da error: da
   * "sin parámetro" para siempre, que se ve igual que un parámetro que de verdad falta.
   */
  it('cada tipo tiene su clave, y son las tres que siembra la migración', () => {
    expect(claveDelTipo('enfermedad')).toBe('incapacidad.enfermedad.dias_patrono')
    expect(claveDelTipo('maternidad')).toBe('incapacidad.maternidad.dias_patrono')
    expect(claveDelTipo('riesgo_profesional')).toBe('incapacidad.riesgo_profesional.dias_patrono')
  })

  it('la maternidad NO comparte clave con la enfermedad: tiene su propio plazo', () => {
    expect(claveDelTipo('maternidad')).not.toBe(claveDelTipo('enfermedad'))
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('diasDeIncapacidad', () => {
  it('un solo día: un día calendario y, si es hábil, un día hábil', () => {
    // 2026-03-02 es lunes.
    const c = diasDeIncapacidad('2026-03-02', '2026-03-02', FERIADOS, CARGADOS)
    expect(c).toEqual({
      calendario: 1, habiles: 1, fechasHabiles: ['2026-03-02'], aniosIncompletos: [],
    })
  })

  /**
   * El caso que separa los dos conteos, y por eso los dos existen. Del viernes al lunes son cuatro
   * días calendario —los que cuenta una boleta médica— y dos hábiles, los que la planilla descuenta.
   */
  it('cruzando el fin de semana los dos conteos se separan', () => {
    // 2026-03-06 viernes → 2026-03-09 lunes.
    const c = diasDeIncapacidad('2026-03-06', '2026-03-09', FERIADOS, CARGADOS)
    expect(c.calendario).toBe(4)
    expect(c.habiles).toBe(2)
    expect(c.fechasHabiles).toEqual(['2026-03-06', '2026-03-09'])
  })

  it('un feriado en medio no cuenta como hábil, pero sí como calendario', () => {
    // 2026-04-13 lunes, 14 feriado, 15 miércoles.
    const c = diasDeIncapacidad('2026-04-13', '2026-04-15', FERIADOS, CARGADOS)
    expect(c.calendario).toBe(3)
    expect(c.habiles).toBe(2)
    expect(c.fechasHabiles).toEqual(['2026-04-13', '2026-04-15'])
  })

  /**
   * Un rango invertido es un error de captura. Devuelve cero y no un negativo: un negativo se
   * propagaría al reparto como si el IHSS tuviera que pagar días que nadie estuvo incapacitado.
   */
  it('un rango invertido da cero en los dos conteos, no un negativo', () => {
    const c = diasDeIncapacidad('2026-03-10', '2026-03-02', FERIADOS, CARGADOS)
    expect(c.calendario).toBe(0)
    expect(c.habiles).toBe(0)
    expect(c.fechasHabiles).toEqual([])
  })

  /**
   * La invariante que sostiene todo lo demás: la longitud de la lista y el número tienen que
   * coincidir siempre, porque la lista es lo que se escribe en `rrhh_ausencias` y el número es lo
   * que se le muestra a la gente. Si discreparan, la pantalla y la planilla dirían cosas distintas.
   */
  it('la lista de fechas hábiles tiene exactamente tantas fechas como días hábiles', () => {
    for (const [desde, hasta] of [
      ['2026-03-02', '2026-03-02'], ['2026-04-10', '2026-04-20'],
      ['2026-04-29', '2026-05-05'], ['2026-12-28', '2027-01-04'],
    ]) {
      const c = diasDeIncapacidad(desde, hasta, FERIADOS, CARGADOS)
      expect(c.fechasHabiles.length).toBe(c.habiles)
    }
  })

  /**
   * Sin esto, una incapacidad de un año sin feriados cargados contaría MÁS días hábiles de los
   * reales, y el número saldría plausible. Es el mismo aviso que ya existe en vacaciones, y hoy hace
   * falta de verdad: los feriados móviles de 2026 y 2027 todavía no están cargados.
   */
  it('avisa de los años sin feriados cargados, y de todos los que cruce el rango', () => {
    const c = diasDeIncapacidad('2026-12-28', '2028-01-04', FERIADOS, CARGADOS)
    expect(c.aniosIncompletos).toEqual([2027, 2028])
  })

  it('con los feriados del año cargados no avisa de nada', () => {
    expect(diasDeIncapacidad('2026-03-02', '2026-03-06', FERIADOS, CARGADOS).aniosIncompletos)
      .toEqual([])
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('parametroVigente', () => {
  it('sin ninguna fila de esa clave: ninguno', () => {
    expect(parametroVigente([], ENFERMEDAD, '2026-03-01')).toEqual({ estado: 'ninguno' })
  })

  it('una vigencia abierta que cubre la fecha: único', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3 })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01')).toEqual({ estado: 'unico', parametro: p })
  })

  it('el día exacto en que empieza la vigencia ya está cubierto', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-03-01' })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01').estado).toBe('unico')
  })

  it('el día exacto en que termina la vigencia todavía está cubierto', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, vigente_hasta: '2026-03-01' })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01').estado).toBe('unico')
  })

  /**
   * El caso de la incapacidad ANTERIOR al parámetro. Es lo que va a pasar de verdad: el contador
   * carga el número con vigencia de hoy, y alguien registra una incapacidad de marzo. Devolver el
   * parámetro de todos modos sería recalcular el pasado con la regla del presente.
   */
  it('un parámetro que empieza después de la fecha no aplica', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-06-01' })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01')).toEqual({ estado: 'ninguno' })
  })

  it('un parámetro ya cerrado antes de la fecha no aplica', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, vigente_hasta: '2026-02-28' })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01')).toEqual({ estado: 'ninguno' })
  })

  it('no confunde una clave con otra', () => {
    const p = param({ clave: MATERNIDAD, valor: 84 })
    expect(parametroVigente([p], ENFERMEDAD, '2026-03-01')).toEqual({ estado: 'ninguno' })
  })

  /**
   * Dos vigencias y la incapacidad en medio: elige la que la cubre, no la última cargada.
   * Es la razón entera de que la tabla esté versionada.
   */
  it('con dos vigencias consecutivas elige la que cubre la fecha', () => {
    const vieja = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2025-01-01', vigente_hasta: '2026-05-31' })
    const nueva = param({ clave: ENFERMEDAD, valor: 5, vigente_desde: '2026-06-01' })

    const enMarzo = parametroVigente([vieja, nueva], ENFERMEDAD, '2026-03-01')
    const enJulio = parametroVigente([vieja, nueva], ENFERMEDAD, '2026-07-01')

    expect(enMarzo.estado === 'unico' && enMarzo.parametro.valor).toBe(3)
    expect(enJulio.estado === 'unico' && enJulio.parametro.valor).toBe(5)
  })

  it('el orden en que llegan las filas no cambia cuál elige', () => {
    const vieja = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2025-01-01', vigente_hasta: '2026-05-31' })
    const nueva = param({ clave: ENFERMEDAD, valor: 5, vigente_desde: '2026-06-01' })

    const a = parametroVigente([vieja, nueva], ENFERMEDAD, '2026-03-01')
    const b = parametroVigente([nueva, vieja], ENFERMEDAD, '2026-03-01')
    expect(a).toEqual(b)
  })

  /**
   * El índice único de la migración impide dos vigencias ABIERTAS de la misma clave, pero no dos
   * cerradas que se solapen. Si pasa, la respuesta correcta NO es elegir: es decir que hay dos.
   * Elegir la más reciente sería defendible y sería un número inventado a partir de datos malos —
   * exactamente lo que este módulo existe para no hacer.
   */
  it('dos vigencias solapadas es AMBIGUO, no "la más reciente gana"', () => {
    const a = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-01-01', vigente_hasta: '2026-12-31' })
    const b = param({ clave: ENFERMEDAD, valor: 5, vigente_desde: '2026-06-01', vigente_hasta: '2026-08-31' })
    expect(parametroVigente([a, b], ENFERMEDAD, '2026-07-01')).toEqual({ estado: 'ambiguo', cuantos: 2 })
  })

  it('un solapamiento que no cubre la fecha consultada no vuelve ambigua esa fecha', () => {
    const a = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-01-01', vigente_hasta: '2026-12-31' })
    const b = param({ clave: ENFERMEDAD, valor: 5, vigente_desde: '2026-06-01', vigente_hasta: '2026-08-31' })
    const enMarzo = parametroVigente([a, b], ENFERMEDAD, '2026-03-01')
    expect(enMarzo.estado === 'unico' && enMarzo.parametro.valor).toBe(3)
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('repartir', () => {
  const conteo = (desde: string, hasta: string, cargados = CARGADOS) =>
    diasDeIncapacidad(desde, hasta, FERIADOS, cargados)

  /**
   * EL CASO DE HOY. Los tres parámetros están sembrados con valor nulo, así que esto es lo que va a
   * devolver el motor hasta que el contador confirme los días.
   */
  it('con la clave sembrada pero SIN valor: sin_parametro', () => {
    const sembrado = param({ clave: ENFERMEDAD, valor: null })
    const r = repartir(conteo('2026-03-02', '2026-03-06'), 'enfermedad', [sembrado], '2026-03-02')
    expect(r).toEqual({ ok: false, motivo: 'sin_parametro', clave: ENFERMEDAD })
  })

  it('sin ninguna fila de esa clave: sin_parametro también', () => {
    const r = repartir(conteo('2026-03-02', '2026-03-06'), 'enfermedad', [], '2026-03-02')
    expect(r).toEqual({ ok: false, motivo: 'sin_parametro', clave: ENFERMEDAD })
  })

  /**
   * La distinción que justifica la unión discriminada entera: "el patrono paga cero días" y "no sé
   * cuántos días paga el patrono" son cosas muy distintas cuando hay un pago de por medio, y sin
   * la unión las dos se verían como `patrono: 0`.
   */
  it('un parámetro de CERO días es un reparto válido, no un parámetro faltante', () => {
    const cero = param({ clave: ENFERMEDAD, valor: 0, fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-02', '2026-03-06'), 'enfermedad', [cero], '2026-03-02')
    expect(r.ok).toBe(true)
    expect(r.ok && r.patrono).toBe(0)
    expect(r.ok && r.ihss).toBe(5)
  })

  it('reparte por días CALENDARIO cuando la unidad lo dice', () => {
    const p = param({ clave: ENFERMEDAD, valor: 2, unidad: 'dias_calendario', fuente: 'Prueba' })
    // Viernes a lunes: 4 calendario, 2 hábiles.
    const r = repartir(conteo('2026-03-06', '2026-03-09'), 'enfermedad', [p], '2026-03-06')
    expect(r.ok && r.base).toBe(4)
    expect(r.ok && r.patrono).toBe(2)
    expect(r.ok && r.ihss).toBe(2)
  })

  it('reparte por días HÁBILES cuando la unidad lo dice, y el resultado cambia', () => {
    const p = param({ clave: ENFERMEDAD, valor: 2, unidad: 'dias_habiles', fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-06', '2026-03-09'), 'enfermedad', [p], '2026-03-06')
    expect(r.ok && r.base).toBe(2)
    expect(r.ok && r.patrono).toBe(2)
    expect(r.ok && r.ihss).toBe(0)
  })

  it('exactamente en el tope: todo al patrono, cero al IHSS', () => {
    const p = param({ clave: ENFERMEDAD, valor: 5, fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-02', '2026-03-06'), 'enfermedad', [p], '2026-03-02')
    expect(r.ok && r.base).toBe(5)
    expect(r.ok && r.patrono).toBe(5)
    expect(r.ok && r.ihss).toBe(0)
  })

  /**
   * Menos días que el tope: el patrono paga los que hubo, no los del tope. Sin el mínimo, una
   * incapacidad de dos días con un tope de cinco diría que el patrono paga cinco y el IHSS menos
   * tres — un negativo que en una planilla es un cobro.
   */
  it('menos días que el tope: el patrono paga los que hubo y el IHSS cero', () => {
    const p = param({ clave: ENFERMEDAD, valor: 5, fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-02', '2026-03-03'), 'enfermedad', [p], '2026-03-02')
    expect(r.ok && r.base).toBe(2)
    expect(r.ok && r.patrono).toBe(2)
    expect(r.ok && r.ihss).toBe(0)
  })

  it('más días que el tope: el resto va al IHSS', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
    expect(r.ok && r.base).toBe(12)
    expect(r.ok && r.patrono).toBe(3)
    expect(r.ok && r.ihss).toBe(9)
  })

  it('las dos partes siempre suman la base y ninguna es negativa', () => {
    for (const valor of [0, 1, 3, 5, 12, 400]) {
      const p = param({ clave: ENFERMEDAD, valor, fuente: 'Prueba' })
      const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
      expect(r.ok).toBe(true)
      if (!r.ok) continue
      expect(r.patrono + r.ihss).toBe(r.base)
      expect(r.patrono).toBeGreaterThanOrEqual(0)
      expect(r.ihss).toBeGreaterThanOrEqual(0)
    }
  })

  it('la maternidad se reparte con SU parámetro, no con el de enfermedad', () => {
    const enfermedad = param({ clave: ENFERMEDAD, valor: 3, fuente: 'Prueba' })
    const maternidad = param({ clave: MATERNIDAD, valor: 84, fuente: 'Prueba' })
    const c = conteo('2026-03-02', '2026-03-13')

    const r = repartir(c, 'maternidad', [enfermedad, maternidad], '2026-03-02')
    expect(r.ok && r.parametro.clave).toBe(MATERNIDAD)
    expect(r.ok && r.patrono).toBe(12) // el tope de 84 no se alcanza: paga los 12 que hubo
  })

  it('sin el parámetro de maternidad no cae al de enfermedad: avisa', () => {
    const enfermedad = param({ clave: ENFERMEDAD, valor: 3, fuente: 'Prueba' })
    const r = repartir(conteo('2026-03-02', '2026-03-13'), 'maternidad', [enfermedad], '2026-03-02')
    expect(r).toEqual({ ok: false, motivo: 'sin_parametro', clave: MATERNIDAD })
  })

  /**
   * El parámetro vigente se busca por la fecha de INICIO de la incapacidad, no por hoy. Una
   * incapacidad de marzo se reparte con la regla de marzo, aunque se registre en agosto.
   */
  it('usa el parámetro vigente a la fecha de inicio, no el último cargado', () => {
    const vieja = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2025-01-01', vigente_hasta: '2026-05-31', fuente: 'Viejo' })
    const nueva = param({ clave: ENFERMEDAD, valor: 8, vigente_desde: '2026-06-01', fuente: 'Nuevo' })

    const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [vieja, nueva], '2026-03-02')
    expect(r.ok && r.patrono).toBe(3)
    expect(r.ok && r.parametro.fuente).toBe('Viejo')
  })

  it('el resultado lleva la fuente y la vigencia: un reparto sin norma a la vista no sirve', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-01-01', fuente: 'Decreto X' })
    const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
    expect(r.ok && r.parametro).toEqual({
      clave: ENFERMEDAD, valor: 3, unidad: 'dias_calendario',
      vigente_desde: '2026-01-01', fuente: 'Decreto X',
    })
  })

  it('dos vigencias solapadas: no elige, avisa', () => {
    const a = param({ clave: ENFERMEDAD, valor: 3, vigente_desde: '2026-01-01', vigente_hasta: '2026-12-31' })
    const b = param({ clave: ENFERMEDAD, valor: 5, vigente_desde: '2026-06-01', vigente_hasta: '2026-08-31' })
    const r = repartir(conteo('2026-07-01', '2026-07-10'), 'enfermedad', [a, b], '2026-07-01')
    expect(r).toEqual({ ok: false, motivo: 'vigencia_ambigua', clave: ENFERMEDAD, cuantos: 2 })
  })

  /**
   * 'porcentaje' y 'lempiras' son unidades LEGÍTIMAS de la tabla —el Incremento 5 las va a usar para
   * el ISR y el IHSS— y no significan nada para un reparto de días. Aplicarlas de todos modos daría
   * un número con forma de días que no lo es.
   */
  it('una unidad que no es de días se rechaza, aunque la tabla la admita', () => {
    for (const unidad of ['porcentaje', 'lempiras']) {
      const p = param({ clave: ENFERMEDAD, valor: 3, unidad })
      const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
      expect(r).toEqual({ ok: false, motivo: 'unidad_desconocida', clave: ENFERMEDAD, unidad })
    }
  })

  it('una unidad que ni la tabla conoce también se rechaza, no se supone', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, unidad: 'quincenas' })
    const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
    expect(r).toEqual({ ok: false, motivo: 'unidad_desconocida', clave: ENFERMEDAD, unidad: 'quincenas' })
  })

  /**
   * Los parámetros se cargan A MANO en el SQL Editor, así que un valor imposible no es hipotético:
   * es un typo a una tecla de distancia. La base admite cualquier `numeric`.
   */
  it('un valor negativo o fraccionario se rechaza en vez de redondearse', () => {
    for (const valor of [-3, 2.5, -0.5]) {
      const p = param({ clave: ENFERMEDAD, valor })
      const r = repartir(conteo('2026-03-02', '2026-03-13'), 'enfermedad', [p], '2026-03-02')
      expect(r).toEqual({ ok: false, motivo: 'valor_invalido', clave: ENFERMEDAD, valor })
    }
  })

  /**
   * El aviso de feriados sólo dispara cuando de verdad cambia el resultado. Con la unidad en días
   * hábiles, un año sin feriados cargados infla la base y con ella el reparto; con la unidad en días
   * calendario, los feriados no entran en la cuenta y bloquear sería un falso positivo.
   */
  it('unidad en días hábiles y un año sin feriados cargados: no reparte', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, unidad: 'dias_habiles' })
    const c = conteo('2027-03-01', '2027-03-12', new Set([2026]))
    const r = repartir(c, 'enfermedad', [p], '2027-03-01')
    expect(r).toEqual({ ok: false, motivo: 'feriados_incompletos', clave: ENFERMEDAD, anios: [2027] })
  })

  it('unidad en días calendario y un año sin feriados cargados: reparte igual', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3, unidad: 'dias_calendario' })
    const c = conteo('2027-03-01', '2027-03-12', new Set([2026]))
    const r = repartir(c, 'enfermedad', [p], '2027-03-01')
    expect(r.ok).toBe(true)
    expect(r.ok && r.base).toBe(12)
  })

  /**
   * Un rango invertido ya devolvió cero en el conteo. El reparto no lo vuelve a validar: reparte
   * cero entre cero, que es la respuesta consistente. La pantalla no deja capturarlo, y el CHECK de
   * la migración tampoco.
   */
  it('un conteo en cero reparte cero, sin negativos', () => {
    const p = param({ clave: ENFERMEDAD, valor: 3 })
    const r = repartir(conteo('2026-03-10', '2026-03-02'), 'enfermedad', [p], '2026-03-10')
    expect(r.ok && r.base).toBe(0)
    expect(r.ok && r.patrono).toBe(0)
    expect(r.ok && r.ihss).toBe(0)
  })
})

// ════════════════════════════════════════════════════════════════════════════════
describe('contrasteBoleta', () => {
  const cinco = diasDeIncapacidad('2026-03-02', '2026-03-06', FERIADOS, CARGADOS)

  it('sin boleta no hay nada que contrastar', () => {
    expect(contrasteBoleta(null, cinco)).toEqual({ estado: 'sin_boleta' })
  })

  it('si el médico escribió los mismos días calendario, coincide', () => {
    expect(contrasteBoleta(5, cinco)).toEqual({ estado: 'coincide', dias: 5 })
  })

  /**
   * La discrepancia no se resuelve: se MUESTRA. Los dos números y la diferencia, para que una
   * persona decida. Que el sistema imponga el suyo en silencio es lo que hace que una boleta mal
   * transcrita nunca se descubra.
   */
  it('si difieren, devuelve los dos números y la diferencia con signo', () => {
    expect(contrasteBoleta(7, cinco)).toEqual({
      estado: 'difiere', diasBoleta: 7, calendario: 5, habiles: 5, diferencia: 2,
    })
    expect(contrasteBoleta(3, cinco)).toEqual({
      estado: 'difiere', diasBoleta: 3, calendario: 5, habiles: 5, diferencia: -2,
    })
  })

  it('cuando difiere muestra también los hábiles: puede ser que la boleta los contara así', () => {
    const finDeSemana = diasDeIncapacidad('2026-03-06', '2026-03-09', FERIADOS, CARGADOS)
    expect(contrasteBoleta(2, finDeSemana)).toEqual({
      estado: 'difiere', diasBoleta: 2, calendario: 4, habiles: 2, diferencia: -2,
    })
  })
})


// ── La máquina de estados y el reporte del colaborador ─────────────────────────

describe('ESTADOS_INCAPACIDAD', () => {
  it('es el espejo exacto del CHECK de la migración', () => {
    const sql = readFileSync(
      'supabase/migrations/20260903000002_rrhh_incapacidades_reportadas.sql', 'utf8')
    const m = sql.match(/check \(estado in \(([^)]*)\)\)/)
    expect(m, 'la migración no declara el CHECK de estado').not.toBeNull()
    const enSql = [...m![1]!.matchAll(/'([a-z_]+)'/g)].map(x => x[1])
    expect([...ESTADOS_INCAPACIDAD].sort()).toEqual(enSql.sort())
  })
})

describe('transicionIncapacidadValida', () => {
  it('una reportada se confirma o se anula', () => {
    expect(transicionIncapacidadValida('reportada', 'registrada')).toBe(true)
    expect(transicionIncapacidadValida('reportada', 'anulada')).toBe(true)
  })

  it('una registrada sólo se anula: NO vuelve a reportada', () => {
    // Sus días ya existen, y desandarlos es exactamente lo que hace `anular`, que además exige un
    // motivo. Una vuelta atrás silenciosa dejaría días huérfanos en rrhh_ausencias.
    expect(transicionIncapacidadValida('registrada', 'anulada')).toBe(true)
    expect(transicionIncapacidadValida('registrada', 'reportada')).toBe(false)
  })

  it('una anulada es terminal', () => {
    for (const hacia of ESTADOS_INCAPACIDAD) {
      expect(transicionIncapacidadValida('anulada', hacia)).toBe(false)
    }
  })

  it('ningún estado transiciona a sí mismo', () => {
    for (const e of ESTADOS_INCAPACIDAD) expect(transicionIncapacidadValida(e, e)).toBe(false)
  })
})

describe('esVigente y tieneDiasMaterializados', () => {
  it('vigentes son reportada y registrada; anulada no', () => {
    expect(ESTADOS_INCAPACIDAD.filter(esVigente)).toEqual(['reportada', 'registrada'])
  })

  it('sólo la registrada tiene días: es lo que separa un aviso de un hecho de planilla', () => {
    expect(ESTADOS_INCAPACIDAD.filter(tieneDiasMaterializados)).toEqual(['registrada'])
  })

  it('una reportada está vigente pero NO tiene días', () => {
    // Las dos cosas a la vez son la razón de ser del estado: se ve en la lista y no cobra.
    expect(esVigente('reportada')).toBe(true)
    expect(tieneDiasMaterializados('reportada')).toBe(false)
  })
})

describe('validarReporte', () => {
  const HOY = '2026-09-15'
  const base = {
    tipo: 'enfermedad' as const, desde: '2026-09-10', hasta: '2026-09-12',
    diasBoleta: 3, medico: 'Dra. Paz', centroMedico: 'IHSS', notas: '',
  }

  it('acepta un reporte del pasado, que es el caso normal', () => {
    expect(validarReporte(base, HOY)).toEqual({ ok: true })
  })

  it('acepta uno que empieza HOY', () => {
    expect(validarReporte({ ...base, desde: HOY, hasta: HOY }, HOY).ok).toBe(true)
  })

  it('rechaza uno que todavía no empezó', () => {
    // Una incapacidad es un hecho médico ya ocurrido: la boleta la extiende un médico después de
    // ver a la persona. Una futura dejaría días de ausencia que nadie puede contrastar con un papel.
    const r = validarReporte({ ...base, desde: '2026-09-16', hasta: '2026-09-20' }, HOY)
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.campo).toBe('futuro')
  })

  it('rechaza el rango invertido', () => {
    const r = validarReporte({ ...base, desde: '2026-09-12', hasta: '2026-09-10' }, HOY)
    expect(r.ok === false && r.campo).toBe('fechas')
  })

  it('rechaza fechas vacías', () => {
    expect(validarReporte({ ...base, desde: '' }, HOY).ok).toBe(false)
    expect(validarReporte({ ...base, hasta: '' }, HOY).ok).toBe(false)
  })

  it('rechaza un tipo que no existe', () => {
    const r = validarReporte({ ...base, tipo: 'accidente' as never }, HOY)
    expect(r.ok === false && r.campo).toBe('tipo')
  })

  it('acepta los tipos que se ofrecen, y maternidad ya no en un caso nuevo', () => {
    expect(TIPOS_INCAPACIDAD_OFRECIDOS).toEqual(['enfermedad', 'prenatal', 'postnatal', 'riesgo_profesional'])
    for (const tipo of TIPOS_INCAPACIDAD_OFRECIDOS) {
      expect(validarReporte({ ...base, tipo }, HOY).ok).toBe(true)
    }
    expect(TIPOS_INCAPACIDAD).toContain('maternidad')
    expect(validarReporte({ ...base, tipo: 'maternidad' }, HOY).ok).toBe(false)
  })

  it('null en días de boleta es válido: no toda boleta los dice', () => {
    expect(validarReporte({ ...base, diasBoleta: null }, HOY).ok).toBe(true)
  })

  it.each([0, -1, 2.5, NaN])('rechaza %s días de boleta', n => {
    const r = validarReporte({ ...base, diasBoleta: n }, HOY)
    expect(r.ok === false && r.campo).toBe('dias_boleta')
  })

  it('el "hoy" es un parámetro: la misma entrada da distinto según el día', () => {
    const futuro = { ...base, desde: '2026-09-20', hasta: '2026-09-22' }
    expect(validarReporte(futuro, '2026-09-15').ok).toBe(false)
    expect(validarReporte(futuro, '2026-09-25').ok).toBe(true)
  })
})
