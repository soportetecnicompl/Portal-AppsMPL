import { describe, it, expect } from 'vitest'
import {
  DIAS_RECORDATORIO_FIRMA, UMBRALES_AVISO, clave, claveFirma, correoDeAviso, correoDeEvaluacion,
  correoDeFirmaPendiente, correoDeOnboarding, escapar, evaluacionesPorRecordar, repartirAvisos,
  umbralPara, urgenciaDe, avisosDeProceso, correoDeAvisoProceso, destinatariosDeCarril, claveAvisoProceso,
  type EvaluacionParaAvisar, type PersonaConVencimiento, type UsuarioConAcceso,
} from './avisos'

const HOY = '2026-09-10'
const VACIO = new Set<string>()

const persona = (
  employeeId: string,
  fecha: string | null,
  extra: Partial<PersonaConVencimiento> = {},
): PersonaConVencimiento => ({
  employeeId,
  nombre: `Nombre ${employeeId}`,
  email: `${employeeId}@mpl.hn`,
  vencimiento: fecha === null ? null : { numero: 1, dias: 10, fecha },
  ...extra,
})

// ── umbralPara ─────────────────────────────────────────────────────────────────

describe('umbralPara', () => {
  it('devuelve el umbral MÁS CERCANO de los ya cruzados', () => {
    // A 40 días corresponde el de 60: el de 30 todavía no se alcanzó.
    expect(umbralPara(40)).toBe(60)
    expect(umbralPara(20)).toBe(30)
    expect(umbralPara(5)).toBe(15)
  })

  it('cada umbral se activa exactamente en su día', () => {
    expect(umbralPara(60)).toBe(60)
    expect(umbralPara(30)).toBe(30)
    expect(umbralPara(15)).toBe(15)
  })

  it('un día antes de cada umbral, todavía manda el anterior', () => {
    expect(umbralPara(61)).toBeNull()
    expect(umbralPara(31)).toBe(60)
    expect(umbralPara(16)).toBe(30)
  })

  it('todavía no avisa cuando falta más que el umbral más lejano', () => {
    expect(umbralPara(90)).toBeNull()
  })

  it('el día del vencimiento sí avisa', () => {
    expect(umbralPara(0)).toBe(15)
  })

  it('NO avisa después del vencimiento', () => {
    // Los días ya se perdieron: el correo no devuelve nada y sólo enseña a asociar los avisos del
    // portal con malas noticias inevitables. Eso es información para RRHH, y va por la pantalla.
    expect(umbralPara(-1)).toBeNull()
    expect(umbralPara(-40)).toBeNull()
  })
})

describe('urgenciaDe', () => {
  it('cada umbral tiene su tono', () => {
    expect(urgenciaDe(60)).toBe('lejano')
    expect(urgenciaDe(30)).toBe('proximo')
    expect(urgenciaDe(15)).toBe('inminente')
  })

  it('los tres umbrales declarados producen las tres urgencias, sin repetir', () => {
    const urgencias = UMBRALES_AVISO.map(urgenciaDe)
    expect(new Set(urgencias).size).toBe(UMBRALES_AVISO.length)
  })
})

// ── clave ──────────────────────────────────────────────────────────────────────

describe('clave', () => {
  it('distingue persona, período y umbral', () => {
    const claves = [
      clave('a', 1, 60), clave('b', 1, 60), clave('a', 2, 60), clave('a', 1, 30),
    ]
    expect(new Set(claves).size).toBe(4)
  })

  it('es estable: la misma entrada da la misma clave', () => {
    expect(clave('a', 1, 60)).toBe(clave('a', 1, 60))
  })
})

// ── repartirAvisos ─────────────────────────────────────────────────────────────

describe('repartirAvisos', () => {
  it('avisa a quien está dentro de un umbral', () => {
    // 2026-10-05 está a 25 días de 2026-09-10 → umbral 30.
    const { avisos } = repartirAvisos([persona('ana', '2026-10-05')], HOY, VACIO)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toMatchObject({ umbral: 30, restantes: 25, urgencia: 'proximo' })
  })

  it('omite a quien no tiene nada por vencer', () => {
    const { avisos, omitidos } = repartirAvisos([persona('ana', null)], HOY, VACIO)
    expect(avisos).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('sin_vencimiento')
  })

  it('omite a quien todavía está lejos', () => {
    const { omitidos } = repartirAvisos([persona('ana', '2027-06-01')], HOY, VACIO)
    expect(omitidos[0]!.motivo).toBe('fuera_de_umbral')
  })

  it('no repite un aviso ya mandado', () => {
    const k = clave('ana', 1, 30)
    const { avisos, omitidos } = repartirAvisos(
      [persona('ana', '2026-10-05')], HOY, new Set([k]))
    expect(avisos).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('ya_avisado')
  })

  it('pero SÍ manda el siguiente umbral de la misma persona', () => {
    // Es lo que hace útil la clave: haber avisado a 60 no calla el aviso de 30.
    const yaAvisado = new Set([clave('ana', 1, 60)])
    const { avisos } = repartirAvisos([persona('ana', '2026-10-05')], HOY, yaAvisado)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]!.umbral).toBe(30)
  })

  it('reporta a quien no tiene correo, en vez de descartarlo en silencio', () => {
    // Es el caso que RRHH tiene que arreglar en el padrón.
    const { avisos, omitidos } = repartirAvisos(
      [persona('ana', '2026-10-05', { email: '   ' })], HOY, VACIO)
    expect(avisos).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('sin_correo')
  })

  it('"sin correo" sólo aparece para quien de verdad necesitaba el aviso', () => {
    // Si se comprobara el correo ANTES del umbral, las 44 personas del padrón sin correo
    // saldrían reportadas todos los días y el reporte dejaría de leerse.
    const { omitidos } = repartirAvisos(
      [persona('lejos', '2027-06-01', { email: '' })], HOY, VACIO)
    expect(omitidos[0]!.motivo).toBe('fuera_de_umbral')
  })

  it('recorta el correo antes de usarlo', () => {
    const { avisos } = repartirAvisos(
      [persona('ana', '2026-10-05', { email: '  ana@mpl.hn  ' })], HOY, VACIO)
    expect(avisos[0]!.email).toBe('ana@mpl.hn')
  })

  it('cada persona cae en avisos o en omitidos, nunca en los dos ni en ninguno', () => {
    const padron = [
      persona('a', '2026-10-05'),
      persona('b', null),
      persona('c', '2027-06-01'),
      persona('d', '2026-09-20', { email: '' }),
    ]
    const { avisos, omitidos } = repartirAvisos(padron, HOY, VACIO)
    expect(avisos.length + omitidos.length).toBe(padron.length)
    const ids = [...avisos.map(a => a.employeeId), ...omitidos.map(o => o.employeeId)]
    expect(new Set(ids).size).toBe(padron.length)
  })

  it('con el padrón vacío no rompe', () => {
    expect(repartirAvisos([], HOY, VACIO)).toEqual({ avisos: [], omitidos: [] })
  })

  it('el aviso lleva la clave con la que se va a registrar', () => {
    const { avisos } = repartirAvisos([persona('ana', '2026-10-05')], HOY, VACIO)
    expect(avisos[0]!.clave).toBe(clave('ana', 1, 30))
  })
})

// ── El contenido ───────────────────────────────────────────────────────────────

describe('correoDeAviso', () => {
  const [uno] = repartirAvisos([persona('ana', '2026-10-05')], HOY, VACIO).avisos
  const base = 'https://portal.mpl.hn'

  it('el asunto dice cuántos días y hasta cuándo', () => {
    const c = correoDeAviso(uno!, base)
    expect(c.asunto).toContain('10 días')
    expect(c.asunto).toContain('2026-10-05')
  })

  it('el enlace apunta a Vacaciones y Permisos', () => {
    const c = correoDeAviso(uno!, base)
    expect(c.html).toContain(`${base}/portales/rrhh/mis-vacaciones`)
    expect(c.texto).toContain(`${base}/portales/rrhh/mis-vacaciones`)
  })

  it('sin dominio configurado sale SIN enlace, no con uno roto', () => {
    const c = correoDeAviso(uno!, null)
    expect(c.html).not.toContain('href="null')
    expect(c.html).not.toContain('href="undefined')
    expect(c.texto).toContain('Recursos Humanos → Vacaciones y Permisos')
    expect(c.html).toContain('Recursos Humanos → Vacaciones y Permisos')
    expect(c.texto).not.toContain('Mis vacaciones')
  })

  it('el HTML y el texto dicen lo mismo: los días y la fecha', () => {
    const c = correoDeAviso(uno!, base)
    for (const cuerpo of [c.html, c.texto]) {
      expect(cuerpo).toContain('10 días')
      expect(cuerpo).toContain('2026-10-05')
      expect(cuerpo).toContain('Nombre ana')
    }
  })

  it('el tono cambia con la urgencia, el hecho no', () => {
    const lejano = repartirAvisos([persona('a', '2026-10-25')], HOY, VACIO).avisos[0]!
    const inminente = repartirAvisos([persona('a', '2026-09-18')], HOY, VACIO).avisos[0]!
    expect(correoDeAviso(lejano, base).asunto)
      .not.toBe(correoDeAviso(inminente, base).asunto)
    for (const a of [lejano, inminente]) {
      expect(correoDeAviso(a, base).texto).toContain('se pierden')
    }
  })

  it('NO le dice a la persona cuándo tomarlas', () => {
    // Aprobar unas vacaciones depende de quién cubre a quién, y eso no está en la base.
    const c = correoDeAviso(uno!, base)
    expect(c.texto).toContain('hablalo con tu jefatura')
  })

  it('un singular no dice "1 días"', () => {
    const unDia = { ...uno!, dias: 1 }
    expect(correoDeAviso(unDia, base).asunto).toContain('1 día ')
    expect(correoDeAviso(unDia, base).asunto).not.toContain('1 días')
  })
})

describe('correoDeOnboarding', () => {
  const datos = {
    colaborador: 'Ana Pérez',
    fechaObjetivo: '2026-10-01',
    tareas: ['Crear correo institucional', 'Alta en el sistema de pólizas'],
  }

  it('el asunto dice de quién y cuántas gestiones', () => {
    const c = correoDeOnboarding(datos, 'https://portal.mpl.hn')
    expect(c.asunto).toContain('Ana Pérez')
    expect(c.asunto).toContain('2')
  })

  it('lista las tareas en el HTML y en el texto', () => {
    const c = correoDeOnboarding(datos, null)
    for (const cuerpo of [c.html, c.texto]) {
      for (const t of datos.tareas) expect(cuerpo).toContain(t)
    }
  })

  it('dice cuando no hay fecha de ingreso, en vez de omitirla', () => {
    const c = correoDeOnboarding({ ...datos, fechaObjetivo: null }, null)
    expect(c.texto).toContain('Sin fecha de ingreso')
  })

  it('una sola gestión no dice "gestiones"', () => {
    const c = correoDeOnboarding({ ...datos, tareas: ['Crear correo'] }, null)
    expect(c.asunto).toContain('1 gestión abierta')
  })
})

describe('escapar', () => {
  it('escapa lo que rompería el marcado del correo', () => {
    expect(escapar('Ana & <b>Pérez</b>'))
      .toBe('Ana &amp; &lt;b&gt;Pérez&lt;/b&gt;')
  })

  it('escapa comillas', () => {
    expect(escapar(`O"Brien's`)).toBe('O&quot;Brien&#39;s')
  })

  it('deja intacto un nombre normal, con tildes y ñ', () => {
    expect(escapar('Núñez Peña')).toBe('Núñez Peña')
  })

  it('el nombre viaja escapado al HTML del correo', () => {
    const raro = repartirAvisos(
      [persona('x', '2026-10-05', { nombre: '<script>x</script>' })], HOY, VACIO).avisos[0]!
    const c = correoDeAviso(raro, null)
    expect(c.html).not.toContain('<script>')
    expect(c.html).toContain('&lt;script&gt;')
  })
})

// ── Propiedades estructurales del proceso de envío ─────────────────────────────
//
// Lo de abajo son decisiones que un refactor podría invertir sin que ningún test de
// comportamiento se queje, y cada una tiene un costo concreto si se invierte.

import { readFileSync } from 'node:fs'

const codigo = (texto: string) => texto.split('\n')
  .filter(l => {
    const t = l.trimStart()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

describe('el proceso de avisos', () => {
  const servidor = codigo(readFileSync('lib/rrhh/avisos-server.ts', 'utf8'))

  it('RESERVA antes de enviar', () => {
    // Al revés, un registro fallido después de un envío exitoso manda el mismo correo todos los
    // días — que es exactamente el daño que la tabla de avisos existe para evitar.
    const bucle = servidor.slice(servidor.indexOf('for (const aviso of avisos)'))
    expect(bucle.indexOf('await reservar(db, aviso, empresaId)')).toBeLessThan(bucle.indexOf('await enviarCorreo('))
  })

  it('LIBERA la reserva cuando el envío falla', () => {
    // Sin esto, un fallo transitorio de Resend quema ese umbral para siempre.
    const bucle = servidor.slice(servidor.indexOf('for (const aviso of avisos)'))
    expect(bucle).toContain('await liberar(db, aviso.clave)')
  })

  it('envía en SERIE, no en paralelo', () => {
    // Un Promise.all de 44 envíos simultáneos se gana un 429 de Resend y falla la mitad por una
    // razón que no tiene nada que ver con el aviso.
    const bucle = servidor.slice(
      servidor.indexOf('for (const aviso of avisos)'),
      servidor.indexOf('return { enviados'),
    )
    expect(bucle).not.toContain('Promise.all')
  })

  it('la decisión de a quién avisar NO vive en el servidor', () => {
    // Vive en `repartirAvisos`, que es puro y tiene tests. Es lo que va a cambiar cuando MPL
    // ajuste la cadencia, y no queremos tocar el envío para eso.
    expect(servidor).toContain('repartirAvisos(padron, hoy, yaAvisados)')
    expect(servidor).not.toMatch(/UMBRALES_AVISO/)
  })

  it('las claves ya usadas incluyen las reservas sin enviar', () => {
    // Una reserva sin envío la libera el propio proceso; si sigue ahí es porque el borrado
    // también falló, y reintentarla sin saberlo es el camino al correo repetido.
    // El corte va hasta la SIGUIENTE función: sin acotarlo, la rebanada se comía a `confirmar`,
    // que sí escribe `enviado_el` con todo derecho, y el test fallaba con el código correcto.
    const desde = servidor.indexOf('async function getClavesEnviadas')
    const lector = servidor.slice(desde, servidor.indexOf('async function reservar'))
    expect(lector).toContain("tabla('rrhh_avisos_enviados', 'clave')")
    expect(lector).not.toContain('enviado_el')
  })

  it('la copia a RRHH sale de los roles del portal, no de una variable de entorno', () => {
    // Una dirección fija en el entorno se queda vieja el día que la persona cambia.
    const destinatarios = servidor.slice(servidor.indexOf('export async function getDestinatariosRrhh'))
    expect(destinatarios).toContain("eq('portal_id', 'rrhh')")
    expect(destinatarios).toContain('u.active')
    expect(destinatarios).not.toMatch(/process\.env\.CORREO_RRHH/)
  })
})

describe('la copia a RRHH del onboarding', () => {
  const procesos = codigo(readFileSync('lib/rrhh/procesos-actions.ts', 'utf8'))

  it('sale sólo en las altas', () => {
    // En una baja la copia no le sirve a nadie: RRHH la inició y ya sabe qué pidió.
    expect(procesos).toContain('if (esAlta) {')
    const i = procesos.indexOf('if (esAlta) {')
    expect(procesos.indexOf('avisarOnboardingARrhh(')).toBeGreaterThan(i)
  })

  it('es UN correo con todas las gestiones, no uno por ticket', () => {
    const bucle = procesos.slice(
      procesos.indexOf('for (const t of pendientes)'),
      procesos.indexOf('avisarOnboardingARrhh('),
    )
    expect(bucle).not.toContain('avisarOnboardingARrhh')
  })

  it('no falla la operación si el correo no sale: lo reporta', () => {
    // Los tickets ya están creados y son lo que importa. Fallar entero por un aviso dejaría a IT
    // sin el trabajo.
    expect(procesos).toContain("if ('error' in aviso) avisoRrhh = aviso.error")
    expect(procesos).toContain('return { ok: true, creados, avisoRrhh }')
  })
})

describe('el endpoint del cron', () => {
  const ruta = codigo(readFileSync('app/api/rrhh/avisos-diarios/route.ts', 'utf8'))

  it('falla CERRADO cuando no hay secreto configurado', () => {
    // Correr abierto sin secreto convierte un despliegue mal configurado en una URL pública que
    // le manda correos a los 44 colaboradores a quien la descubra.
    expect(ruta).toContain('if (!secreto)')
    expect(ruta).toContain('status: 503')
  })

  it('compara el secreto con la primitiva de Node, no a mano', () => {
    // La primera versión era un bucle escrito a mano. Comparar bytes en tiempo constante es
    // exactamente el tipo de código que parece trivial y se escribe mal.
    expect(ruta).toContain('timingSafeEqual(')
    expect(ruta).toContain('createHash(')
  })

  it('nunca compara el secreto con ===', () => {
    expect(ruta).not.toMatch(/authorization[^\n]*===/i)
  })

  it('el cron está declarado y apunta a esta ruta', () => {
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
      crons: { path: string; schedule: string }[]
    }
    const cron = vercel.crons.find(c => c.path === '/api/rrhh/avisos-diarios')
    expect(cron).toBeDefined()
    // Una vez al día, no más: la idempotencia lo hace seguro de repetir, pero repetirlo no
    // agrega nada.
    expect(cron!.schedule.split(' ')).toHaveLength(5)
    expect(cron!.schedule.startsWith('0 ')).toBe(true)
  })
})


// ── Evaluaciones: el aviso y el recordatorio de firma ──────────────────────────

const evaluacion = (
  id: string,
  enviadaEl: string | null,
  extra: Partial<EvaluacionParaAvisar> = {},
): EvaluacionParaAvisar => ({
  id,
  employeeId: `emp-${id}`,
  colaborador: `Colaborador ${id}`,
  email: `${id}@mpl.hn`,
  periodo: '2026',
  enviadaEl,
  ...extra,
})

describe('evaluacionesPorRecordar', () => {
  it('recuerda la que lleva el umbral de días sin firmar', () => {
    const hace8 = '2026-09-02T10:00:00Z'
    const { recordatorios } = evaluacionesPorRecordar([evaluacion('a', hace8)], HOY, VACIO)
    expect(recordatorios).toHaveLength(1)
    expect(recordatorios[0]!.dias).toBe(8)
  })

  it('el umbral se cumple exactamente en su día', () => {
    const justo = '2026-09-03T10:00:00Z' // 7 días antes del 10
    const { recordatorios } = evaluacionesPorRecordar([evaluacion('a', justo)], HOY, VACIO)
    expect(recordatorios).toHaveLength(1)
    expect(recordatorios[0]!.dias).toBe(DIAS_RECORDATORIO_FIRMA)
  })

  it('no recuerda una recién enviada', () => {
    const { recordatorios, omitidos } = evaluacionesPorRecordar(
      [evaluacion('a', '2026-09-08T10:00:00Z')], HOY, VACIO)
    expect(recordatorios).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('fuera_de_umbral')
  })

  it('recuerda UNA sola vez', () => {
    // Insistirle a alguien tres veces para que firme deja de ser un recordatorio y pasa a ser
    // presión, que es lo contrario de lo que una evaluación necesita.
    const ya = new Set([claveFirma('a')])
    const { recordatorios, omitidos } = evaluacionesPorRecordar(
      [evaluacion('a', '2026-08-01T10:00:00Z')], HOY, ya)
    expect(recordatorios).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('ya_avisado')
  })

  it('reporta la que está enviada pero sin fecha de envío', () => {
    // Es un dato incoherente con el estado, y asumirle una fecha lo escondería.
    const { omitidos } = evaluacionesPorRecordar([evaluacion('a', null)], HOY, VACIO)
    expect(omitidos[0]!.motivo).toBe('sin_vencimiento')
  })

  it('reporta a quien no tiene correo', () => {
    const { recordatorios, omitidos } = evaluacionesPorRecordar(
      [evaluacion('a', '2026-08-01T10:00:00Z', { email: '' })], HOY, VACIO)
    expect(recordatorios).toHaveLength(0)
    expect(omitidos[0]!.motivo).toBe('sin_correo')
  })

  it('cada evaluación cae en recordatorios o en omitidos, nunca en las dos', () => {
    const lista = [
      evaluacion('a', '2026-08-01T10:00:00Z'),
      evaluacion('b', '2026-09-09T10:00:00Z'),
      evaluacion('c', null),
    ]
    const { recordatorios, omitidos } = evaluacionesPorRecordar(lista, HOY, VACIO)
    expect(recordatorios.length + omitidos.length).toBe(lista.length)
  })

  it('la clave del recordatorio no choca con la del vencimiento', () => {
    // Comparten la tabla `rrhh_avisos_enviados`: si las claves colisionaran, un aviso callaría al
    // otro y nadie lo notaría.
    expect(claveFirma('x')).not.toBe(clave('x', 1, 60))
  })

  it('con la lista vacía no rompe', () => {
    expect(evaluacionesPorRecordar([], HOY, VACIO)).toEqual({ recordatorios: [], omitidos: [] })
  })
})

describe('los correos de evaluación', () => {
  const base = 'https://portal.mpl.hn'
  const uno = evaluacion('ana', '2026-08-01T10:00:00Z', { colaborador: 'Ana Pérez' })
  const recordatorio = evaluacionesPorRecordar([uno], HOY, VACIO).recordatorios[0]!

  it('el aviso de envío nombra el período y lleva al portal', () => {
    const c = correoDeEvaluacion(uno, base)
    expect(c.asunto).toContain('2026')
    expect(c.html).toContain(`${base}/portales/rrhh/desempeno`)
  })

  it('el recordatorio dice cuántos días lleva sin firmar', () => {
    const c = correoDeFirmaPendiente(recordatorio, base)
    expect(c.texto).toContain('40 días')
  })

  it('NINGUNO de los dos lleva la calificación', () => {
    // Un correo pasa por servidores que no son de MPL, se reenvía sin querer y se lee en la
    // pantalla del teléfono en una sala llena de gente. Que hay algo que revisar sí; el contenido
    // vive detrás de la sesión. Misma línea que el diagnóstico de una incapacidad.
    for (const c of [correoDeEvaluacion(uno, base), correoDeFirmaPendiente(recordatorio, base)]) {
      for (const cuerpo of [c.asunto, c.html, c.texto]) {
        expect(cuerpo).not.toMatch(/calificación|nota|puntaje|promedio|competencia/i)
        expect(cuerpo).not.toMatch(/\b[1-5](\.\d)? de 5\b/)
      }
    }
  })

  it('los dos dicen que firmar no es estar de acuerdo', () => {
    // Firmar es la trazabilidad de que la vio. Que el correo lo aclare evita que alguien no firme
    // porque cree que está aceptando algo.
    expect(correoDeEvaluacion(uno, base).texto).toContain('no de que estés de acuerdo')
    expect(correoDeFirmaPendiente(recordatorio, base).texto).toContain('no estás de acuerdo')
  })

  it('sin dominio salen SIN enlace, no con uno roto', () => {
    for (const c of [correoDeEvaluacion(uno, null), correoDeFirmaPendiente(recordatorio, null)]) {
      expect(c.html).not.toContain('href="null')
      expect(c.html).not.toContain('undefined')
      expect(c.texto).toContain('Desempeño')
    }
  })

  it('escapan el nombre y el período', () => {
    const raro = { colaborador: '<b>Ana</b>', periodo: '2026 & 2027' }
    const c = correoDeEvaluacion(raro, base)
    expect(c.html).not.toContain('<b>Ana</b>')
    expect(c.html).toContain('&amp;')
  })
})

describe('el recordatorio de firma en el servidor', () => {
  const servidor = codigo(readFileSync('lib/rrhh/avisos-server.ts', 'utf8'))
  const cuerpo = servidor.slice(servidor.indexOf('export async function correrRecordatoriosDeFirma'))

  it('sólo mira las evaluaciones ENVIADAS', () => {
    // Un borrador no se firma y una firmada ya está: recordarlas sería ruido.
    expect(cuerpo).toContain("eq('estado', 'enviada')")
  })

  it('reserva antes de enviar y libera si falla, igual que el otro proceso', () => {
    expect(cuerpo.indexOf('await reservarClave(')).toBeLessThan(cuerpo.indexOf('await enviarCorreo('))
    expect(cuerpo).toContain('await liberar(db, r.clave)')
  })

  it('comparte la tabla de reservas con el aviso de vencimiento', () => {
    // Una tabla por proceso sería dos idempotencias que pueden divergir.
    expect(cuerpo).toContain('await getClavesEnviadas(db)')
  })
})

describe('el aviso al enviar una evaluación', () => {
  const acciones = codigo(readFileSync('lib/rrhh/desempeno-actions.ts', 'utf8'))
  const bloque = acciones.slice(
    acciones.indexOf('export async function enviarEvaluacion'),
    acciones.indexOf('export async function firmarEvaluacion'),
  )

  it('sale DESPUÉS de guardar el estado', () => {
    // Al revés, un correo que sale y un update que falla le anuncia a la persona una evaluación
    // que sigue en borrador.
    expect(bloque.indexOf("estado: 'enviada'")).toBeLessThan(bloque.indexOf('avisarEvaluacionEnviada('))
  })

  it('no falla la operación si el correo no sale: lo reporta', () => {
    expect(bloque).toContain("avisoColaborador: 'error' in aviso ? aviso.error : undefined")
  })
})

// ── Avisos de plazo de un proceso de ingreso ────────────────────────────────────

describe('avisosDeProceso', () => {
  const p = (extra: Partial<Parameters<typeof avisosDeProceso>[0]> = {}) => ({
    diasRestantes: 3, faltan: { rrhh: 0, it: 1 }, estadoReal: 'abierto' as const, ...extra,
  })

  it('a 3 días con 1 pendiente de IT avisa solo a IT', () => {
    expect(avisosDeProceso(p())).toEqual([{ tipo: 'proceso_ingreso_pendiente', carril: 'it' }])
  })

  it('a 2 días con todo completo no avisa a nadie', () => {
    expect(avisosDeProceso(p({ diasRestantes: 2, faltan: { rrhh: 0, it: 0 } }))).toEqual([])
  })

  it('el día del ingreso avisa a cada carril que tenga pendientes', () => {
    expect(avisosDeProceso(p({ diasRestantes: 0, faltan: { rrhh: 2, it: 1 } }))).toEqual([
      { tipo: 'proceso_ingresa_hoy_sin_listo', carril: 'rrhh' },
      { tipo: 'proceso_ingresa_hoy_sin_listo', carril: 'it' },
    ])
    expect(avisosDeProceso(p({ diasRestantes: 0, faltan: { rrhh: 2, it: 0 } }))).toEqual([
      { tipo: 'proceso_ingresa_hoy_sin_listo', carril: 'rrhh' },
    ])
  })

  it('a 1 día avisa a los dos carriles si ambos tienen pendientes', () => {
    expect(avisosDeProceso(p({ diasRestantes: 1, faltan: { rrhh: 1, it: 1 } }))).toEqual([
      { tipo: 'proceso_ingreso_pendiente', carril: 'rrhh' },
      { tipo: 'proceso_ingreso_pendiente', carril: 'it' },
    ])
  })

  it('un proceso cerrado no avisa', () => {
    for (const estadoReal of ['completado', 'cancelado'] as const) {
      expect(avisosDeProceso(p({ estadoReal }))).toEqual([])
    }
  })

  it('un proceso bloqueado sigue abierto: avisa', () => {
    expect(avisosDeProceso(p({ estadoReal: 'bloqueado' }))).toHaveLength(1)
  })

  it('sin fecha no avisa', () => {
    expect(avisosDeProceso(p({ diasRestantes: null }))).toEqual([])
  })

  it('lejos (4 días o más) o vencido (negativo) no genera aviso nuevo', () => {
    expect(avisosDeProceso(p({ diasRestantes: 4 }))).toEqual([])
    expect(avisosDeProceso(p({ diasRestantes: 30 }))).toEqual([])
    expect(avisosDeProceso(p({ diasRestantes: -1 }))).toEqual([])
  })
})

describe('el correo de un aviso de proceso', () => {
  const datos = {
    colaborador: 'Ana <Pérez>', fechaObjetivo: '2026-09-12', diasRestantes: 2, faltan: 3,
  }

  it('dice nombre, fecha y cuántas tareas faltan del carril, en tuteo, sin datos sensibles', () => {
    const c = correoDeAvisoProceso({ tipo: 'proceso_ingreso_pendiente', carril: 'it' }, datos, null)
    expect(c.asunto).toContain('Ana <Pérez>')
    expect(c.texto).toContain('2026-09-12')
    expect(c.texto).toContain('faltan 3 tareas de IT')
    expect(c.texto).not.toMatch(/\b(tenés|podés|hablalo)\b/)
    expect(c.html).toContain('Ana &lt;Pérez&gt;')
    expect(c.html).not.toContain('<Pérez>')
  })

  it('singulariza «falta 1 tarea» y distingue el día del ingreso', () => {
    const hoy = correoDeAvisoProceso(
      { tipo: 'proceso_ingresa_hoy_sin_listo', carril: 'rrhh' }, { ...datos, diasRestantes: 0, faltan: 1 }, null,
    )
    expect(hoy.texto).toContain('falta 1 tarea de Recursos Humanos')
    expect(hoy.asunto).toMatch(/hoy/i)
  })

  it('el de fecha cambiada anuncia la fecha nueva', () => {
    const c = correoDeAvisoProceso({ tipo: 'proceso_fecha_cambiada', carril: 'it' }, datos, 'https://portal.mpl.hn')
    expect(c.texto).toContain('2026-09-12')
    expect(c.texto).toContain('https://portal.mpl.hn/portales/it-manager')
  })
})

describe('destinatariosDeCarril', () => {
  const u = (email: string, extra: Partial<UsuarioConAcceso> = {}): UsuarioConAcceso => ({
    email, activo: true, superAdmin: false, rol: 'admin_rrhh', empresas: ['e1'], ...extra,
  })

  it('solo el rol del carril, activo, con correo y de la empresa del proceso', () => {
    const lista = [
      u('a@mpl.hn'),
      u('b@mpl.hn', { rol: 'analista_rrhh' }),
      u('c@mpl.hn', { rol: 'auditor' }),
      u('d@mpl.hn', { activo: false }),
      u('e@mpl.hn', { empresas: ['e2'] }),
      u('  ', {}),
      u('F@mpl.hn', { superAdmin: true, rol: null, empresas: [] }),
    ]
    expect(destinatariosDeCarril(lista, 'rrhh', 'e1')).toEqual(['a@mpl.hn', 'b@mpl.hn', 'f@mpl.hn'])
  })

  it('el carril de IT usa los roles de IT Manager', () => {
    const lista = [u('t@mpl.hn', { rol: 'tecnico' }), u('v@mpl.hn', { rol: 'viewer' }), u('r@mpl.hn')]
    expect(destinatariosDeCarril(lista, 'it', 'e1')).toEqual(['t@mpl.hn'])
  })

  it('sin repetidos', () => {
    expect(destinatariosDeCarril([u('a@mpl.hn'), u('A@mpl.hn')], 'rrhh', 'e1')).toEqual(['a@mpl.hn'])
  })
})

describe('claveAvisoProceso', () => {
  it('es una por proceso, tipo, carril y día', () => {
    const k = claveAvisoProceso('p1', 'proceso_ingreso_pendiente', 'it', '2026-09-10')
    expect(k).toBe('proceso:p1:proceso_ingreso_pendiente:it:2026-09-10')
    expect(claveAvisoProceso('p1', 'proceso_ingreso_pendiente', 'it', '2026-09-11')).not.toBe(k)
    expect(claveAvisoProceso('p1', 'proceso_ingreso_pendiente', 'rrhh', '2026-09-10')).not.toBe(k)
  })
})

describe('los avisos de plazo de los procesos: el cableado', () => {
  const server = codigo(readFileSync('lib/rrhh/avisos-server.ts', 'utf8'))
  const cuerpo = server.slice(server.indexOf('export async function correrAvisosDePlazoDeProcesos'))
  const acciones = codigo(readFileSync('lib/rrhh/procesos-actions.ts', 'utf8'))

  it('reserva antes de enviar y libera si el envío falla (idempotente por día)', () => {
    expect(cuerpo.indexOf('await reservarClave(')).toBeLessThan(cuerpo.indexOf('await enviarCorreo('))
    expect(cuerpo).toContain('await liberar(db, clave)')
    expect(cuerpo).toContain('claveAvisoProceso(p.id, aviso.tipo, aviso.carril, hoy)')
  })

  it('solo mira onboardings abiertos', () => {
    expect(cuerpo).toContain("abiertos: true")
    expect(cuerpo).toContain("p.tipo === 'onboarding'")
  })

  it('los destinatarios se acotan a la empresa del proceso', () => {
    expect(cuerpo).toContain('correosDelCarril(aviso.carril, p.empresa_id)')
  })

  it('iniciarProceso avisa a IT de la fecha DESPUÉS de crear todo y sin atar el resultado', () => {
    const inicio = acciones.slice(
      acciones.indexOf('export async function iniciarProceso'), acciones.indexOf('export async function materializarTickets'),
    )
    expect(inicio.lastIndexOf('await avisarFechaAIt(')).toBeGreaterThan(inicio.lastIndexOf('await ticketsDelOnboarding('))
    expect(inicio.slice(inicio.lastIndexOf('await avisarFechaAIt('))).toContain('revalidar()')
  })

  it('cambiarFechaProceso guarda primero y avisa después', () => {
    const f = acciones.slice(acciones.indexOf('export async function cambiarFechaProceso'))
    expect(f.indexOf('fecha_objetivo: fecha')).toBeLessThan(f.indexOf('await avisarFechaAIt('))
    expect(f).toContain('perms.canEdit')
  })

  it('avisarFechaAIt nunca lanza', () => {
    const f = acciones.slice(acciones.indexOf('async function avisarFechaAIt'), acciones.indexOf('export async function cambiarFechaProceso'))
    expect(f).toContain('try {')
    expect(f).toContain('} catch {')
  })
})
