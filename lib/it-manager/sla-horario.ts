/**
 * El reloj del SLA: horario laboral, no horas de reloj.
 *
 * Un ticket crítico creado un viernes a las 5pm figuraba vencido el sábado por la mañana, cuando
 * no había nadie que pudiera atenderlo. Acá el plazo sólo corre de lunes a viernes, de 8:30 a
 * 17:30, y se detiene en los feriados (issue #13).
 *
 * ── Módulo PURO ──
 * Los feriados entran como un conjunto de fechas ISO, igual que en `lib/rrhh/habiles.ts`: esta
 * lógica no sabe de dónde salen y se prueba sin base de datos. Es la parte que más se puede
 * equivocar, y un plazo mal calculado se ve como un ticket "vencido" que nadie incumplió.
 *
 * ── Qué se reusa y qué no ──
 * La pregunta "¿es día hábil?" —fin de semana y feriados— ya está resuelta y probada en
 * `esHabil` de `lib/rrhh/habiles.ts`, y se importa de ahí en vez de duplicarla. Lo que ese módulo
 * no tiene es la franja del DÍA, porque las vacaciones se cuentan por días enteros y un SLA de dos
 * horas no. Esa mitad vive acá.
 *
 * ── La hora de pared de Honduras ──
 * Todo entra y sale como instante absoluto (ms desde la época). La hora de pared se resuelve con
 * `Intl` y `timeZone` explícito, nunca con `getHours()`: las funciones de Vercel corren en UTC, no
 * en `America/Tegucigalpa`, y ese error ya se pagó una vez (ver `fechas.ts` y el PR #12).
 */

import { ZONA } from '@/lib/formato'
import { esHabil } from '@/lib/rrhh/habiles'
import { fechaEnHonduras } from '@/lib/fechas'

/** La jornada, en minutos desde la medianoche de Honduras. */
export const APERTURA = 8 * 60 + 30
export const CIERRE = 17 * 60 + 30

/** Minutos hábiles de un día completo: nueve horas. */
export const JORNADA = CIERRE - APERTURA

const MS_MIN = 60_000

/**
 * Techo del recorrido por días, en los tres bucles.
 *
 * Existe para que un dato malo no cuelgue un render: un año entero cargado como feriado, o un
 * ticket abierto desde hace años cuyo atraso se mide día por día. Con 400 días alcanza para
 * cualquier plazo real (el más largo, 72h laborales, son ocho jornadas) y para medir más de un año
 * de atraso.
 */
const GUARDA_DIAS = 400

const FORMATO_OFFSET = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONA, timeZoneName: 'longOffset',
})

/** El desfase de Honduras respecto a UTC, en minutos, en un instante dado (hoy: -360). */
function offsetMinutos(instante: number): number {
  const parte = FORMATO_OFFSET
    .formatToParts(new Date(instante))
    .find(p => p.type === 'timeZoneName')
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(parte?.value ?? '')
  if (!m) return 0
  const minutos = Number(m[2]) * 60 + Number(m[3])
  return m[1] === '-' ? -minutos : minutos
}

/**
 * El instante UTC de una hora de pared de Honduras: `instanteEnHonduras('2026-08-21', 510)` es el
 * viernes 21 a las 8:30 de Tegucigalpa.
 *
 * Se calcula en dos pasadas. Honduras no usa horario de verano, así que hoy las dos dan lo mismo;
 * si volviera a usarlo (lo hizo en 2006), la segunda pasada corrige el desfase del día del cambio
 * en vez de dejar el error escondido.
 */
export function instanteEnHonduras(fecha: string, minutos: number): number {
  const pared = Date.parse(`${fecha}T00:00:00Z`) + minutos * MS_MIN
  const aproximado = pared - offsetMinutos(pared) * MS_MIN
  return pared - offsetMinutos(aproximado) * MS_MIN
}

/** Minutos transcurridos desde la medianoche de Honduras. */
function minutosDelDia(instante: number): number {
  const fecha = fechaEnHonduras(new Date(instante))
  return Math.round((instante - instanteEnHonduras(fecha, 0)) / MS_MIN)
}

function siguienteDia(fecha: string): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

/**
 * El momento en que el reloj empieza a correr: el mismo instante si la oficina está abierta, y la
 * siguiente apertura si no.
 *
 * Un ticket que entra el sábado a las 10 de la mañana arranca el lunes a las 8:30. Es lo que hace
 * que el plazo signifique lo mismo para todos: un crítico siempre tiene dos horas de atención real,
 * no dos horas de calendario que pueden caer completas en un domingo.
 *
 * El cierre es excluyente: a las 17:30 en punto ya no hay nadie, así que un ticket de esa hora
 * arranca al día siguiente.
 */
export function inicioEfectivo(instante: number, feriados: ReadonlySet<string>): number {
  let fecha = fechaEnHonduras(new Date(instante))
  let minutos = minutosDelDia(instante)

  for (let dia = 0; dia < GUARDA_DIAS; dia++) {
    if (esHabil(fecha, feriados)) {
      if (minutos < APERTURA) return instanteEnHonduras(fecha, APERTURA)
      if (minutos < CIERRE) return instante
    }
    // Cualquier día posterior se evalúa desde su medianoche: lo que importa de él es su apertura.
    fecha = siguienteDia(fecha)
    minutos = 0
  }
  return instanteEnHonduras(fecha, APERTURA)
}

/**
 * El vencimiento: avanza `minutos` de tiempo hábil desde `instante`.
 *
 * Consume lo que queda de la jornada del arranque y sigue en las siguientes, saltando fines de
 * semana y feriados. `sumarMinutosHabiles(viernes 17:00, 120)` cae el lunes a las 10:00.
 */
export function sumarMinutosHabiles(
  instante: number,
  minutos: number,
  feriados: ReadonlySet<string>,
): number {
  let restante = Math.max(0, Math.round(minutos))
  let cursor = inicioEfectivo(instante, feriados)

  for (let dia = 0; dia < GUARDA_DIAS; dia++) {
    // `cursor` siempre está dentro de la ventana, así que `disponible` va de 1 a 540.
    const disponible = CIERRE - minutosDelDia(cursor)
    if (restante <= disponible) return cursor + restante * MS_MIN

    restante -= disponible
    const siguiente = siguienteDia(fechaEnHonduras(new Date(cursor)))
    cursor = inicioEfectivo(instanteEnHonduras(siguiente, 0), feriados)
  }
  return cursor
}

/**
 * Minutos hábiles entre dos instantes. Es la inversa de `sumarMinutosHabiles`, y hay un test que
 * lo comprueba: si discreparan, la etiqueta de "restantes" y la insignia de vencido dirían cosas
 * distintas sobre el mismo ticket.
 *
 * Un rango invertido devuelve 0 y no un negativo: el signo lo pone quien llama, según si está
 * midiendo lo que queda o lo que se pasó.
 */
export function minutosHabilesEntre(
  a: number,
  b: number,
  feriados: ReadonlySet<string>,
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0

  let total = 0
  let fecha = fechaEnHonduras(new Date(a))
  const ultima = fechaEnHonduras(new Date(b))

  // El orden alfabético de 'YYYY-MM-DD' es el cronológico, así que la comparación de texto alcanza.
  for (let dia = 0; dia < GUARDA_DIAS && fecha <= ultima; dia++) {
    if (esHabil(fecha, feriados)) {
      const desde = Math.max(a, instanteEnHonduras(fecha, APERTURA))
      const hasta = Math.min(b, instanteEnHonduras(fecha, CIERRE))
      if (hasta > desde) total += (hasta - desde) / MS_MIN
    }
    fecha = siguienteDia(fecha)
  }
  return Math.round(total)
}
