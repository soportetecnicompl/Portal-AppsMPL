import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * Toda tabla creada desde el 2026-09-10 trae sus tres sentencias de seguridad.
 *
 * ── Qué pasó, y por qué un guardián y no una revisión más ──
 *
 * `20260918000000_nomina_catalogo_conceptos.sql` creó cuatro tablas —`rrhh_conceptos`,
 * `rrhh_concepto_bases`, `rrhh_concepto_tramos` y `rrhh_concepto_escalas`— sin RLS, sin `revoke` y
 * sin `grant`. Fueron las únicas cuatro de las 78 del esquema en ese estado, y pasaron dos meses
 * así sin que nadie lo notara.
 *
 * Lo que importa del diagnóstico: NO fue un descuido al teclear SQL. El plan del 2026-09-18 dictó
 * un SQL incompleto en su Task 1 y el merge lo copió tal cual. Una revisión humana más no habría
 * cambiado nada —ya hubo una—, y sin CI tampoco había nada que lo notara. Un guardián textual
 * sobre las migraciones es lo único que corre hoy sin credenciales y atrapa la próxima tabla
 * huérfana el día que se escribe.
 *
 * ── Por qué el corte es el 2026-09-10 y las 50 viejas se declaran una por una ──
 *
 * Las tablas anteriores a esa fecha están cubiertas por el barrido masivo de
 * `20260820000000_seguridad_revocar_anon.sql` (`revoke all on all tables in schema public from
 * anon, authenticated`), así que exigirles las tres sentencias dejaría el guardián en rojo para
 * siempre — y un test que hay que desactivar no protege nada. Pero el corte NO es un `if archivo <
 * fecha` mudo: las 50 se declaran con nombre y con el archivo que las crea, y el conteo se compara
 * con `toBe`. Un umbral silencioso deja agregar una tabla vieja sin que nadie se entere; una lista
 * con número obliga a tocar este archivo.
 *
 * El plan decía «31 tablas viejas». Son 50, y 28 nuevas: lo midió el escéptico y lo volvió a medir
 * este test. El número del plan nunca se había comprobado.
 *
 * ── Las tres sentencias pueden venir en OTRO archivo, y eso es a propósito ──
 *
 * Una migración correctiva es legítima: `20261121000000_nomina_catalogo_rls.sql` repara las cuatro
 * tablas de `20260918000000`, que no se toca porque es historia. Así que lo que se exige es que
 * las tres sentencias para la tabla T aparezcan en ALGÚN archivo con fecha mayor o igual a la del
 * que la crea. La alternativa —exigir el mismo archivo y llevar una lista de excepciones— obliga a
 * tocar el test cada vez que se corrige una tabla vieja, y esa lista es lo que se pudre.
 *
 * ── Los comentarios se quitan ANTES de buscar ──
 *
 * Convención del repositorio, y acá corta en los dos sentidos: un `-- create table rrhh_x`
 * comentado no puede contar como tabla creada, y un `-- revoke all on rrhh_x …` comentado no puede
 * contar como cumplido. Es el error que este repositorio ya cometió tres veces con greps que un
 * comentario satisfacía.
 */

const DIR = join(process.cwd(), 'supabase', 'migrations')

/**
 * La fecha en que el repositorio adoptó el patrón de las tres sentencias por tabla.
 *
 * `20260820000000_seguridad_revocar_anon.sql` barrió todo lo que existía hasta entonces y, con su
 * `alter default privileges … revoke`, cerró el camino para los objetos futuros. Desde el
 * multiempresa (2026-09-10) cada migración declara las tres sentencias tabla por tabla, que es
 * defensa en profundidad: si alguien repone los privilegios por defecto, o una restauración de
 * respaldo trae de vuelta los `grant all` de `20240102000000_grants.sql`, las tablas declaradas
 * siguen protegidas y las no declaradas no.
 */
const CORTE = '20260910'

/**
 * Las 50 tablas creadas ANTES del corte, cubiertas por el revoke masivo.
 *
 * Están acá y no detrás de un umbral mudo por lo que dice la cabecera. Si este test falla diciendo
 * que una tabla vieja no está declarada, la respuesta correcta casi siempre es agregarla acá con
 * su archivo — salvo que de verdad sea nueva, y entonces lo que falta son sus tres sentencias.
 */
const TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO = [
  { tabla: 'activity_log',               creadaEn: '20240101000000_init.sql' },
  { tabla: 'adjuntos_temporales',        creadaEn: '20260707_fase0_reclamos_polizas_ot_portal_cliente.sql' },
  { tabla: 'assets',                     creadaEn: '20240101000000_init.sql' },
  { tabla: 'audit_log',                  creadaEn: '20260707_fase0_reclamos_polizas_ot_portal_cliente.sql' },
  { tabla: 'employees',                  creadaEn: '20240101000000_init.sql' },
  { tabla: 'license_assignments',        creadaEn: '20240101000000_init.sql' },
  { tabla: 'licenses',                   creadaEn: '20240101000000_init.sql' },
  { tabla: 'portal_roles',               creadaEn: '20240115000000_portal_roles.sql' },
  { tabla: 'portal_users',               creadaEn: '20240110000000_portal_users.sql' },
  { tabla: 'reclamo_adjuntos',           creadaEn: '20260729000000_reclamos_incremento2.sql' },
  { tabla: 'reclamo_busquedas',          creadaEn: '20260729000000_reclamos_incremento2.sql' },
  { tabla: 'reclamo_notas',              creadaEn: '20260720000000_reclamos_incremento1.sql' },
  { tabla: 'reclamo_tipos',              creadaEn: '20260720000000_reclamos_incremento1.sql' },
  { tabla: 'reclamos',                   creadaEn: '20260720000000_reclamos_incremento1.sql' },
  { tabla: 'rrhh_amonestaciones',        creadaEn: '20260824000001_rrhh_desempeno.sql' },
  { tabla: 'rrhh_archivos',              creadaEn: '20260905000000_rrhh_archivos_empresa.sql' },
  { tabla: 'rrhh_ausencias',             creadaEn: '20260822000003_rrhh_vacaciones.sql' },
  { tabla: 'rrhh_avisos_enviados',       creadaEn: '20260904000000_rrhh_avisos_enviados.sql' },
  { tabla: 'rrhh_carpetas_archivo',      creadaEn: '20260905000000_rrhh_archivos_empresa.sql' },
  { tabla: 'rrhh_centros_costo',         creadaEn: '20260825000000_rrhh_centros_costo.sql' },
  { tabla: 'rrhh_comentarios',           creadaEn: '20260903000003_rrhh_comentarios.sql' },
  { tabla: 'rrhh_competencias',          creadaEn: '20260824000001_rrhh_desempeno.sql' },
  { tabla: 'rrhh_contratos',             creadaEn: '20260822000000_rrhh_expediente.sql' },
  { tabla: 'rrhh_contratos_documento',   creadaEn: '20260908000000_rrhh_contratos_documento.sql' },
  { tabla: 'rrhh_departamentos',         creadaEn: '20260821000001_rrhh_catalogos.sql' },
  { tabla: 'rrhh_dependientes',          creadaEn: '20260822000002_rrhh_expediente_detalle.sql' },
  { tabla: 'rrhh_documentos',            creadaEn: '20260822000001_rrhh_documentos.sql' },
  { tabla: 'rrhh_educacion',             creadaEn: '20260822000002_rrhh_expediente_detalle.sql' },
  { tabla: 'rrhh_empresas',              creadaEn: '20260821000001_rrhh_catalogos.sql' },
  { tabla: 'rrhh_evaluacion_respuestas', creadaEn: '20260824000001_rrhh_desempeno.sql' },
  { tabla: 'rrhh_evaluaciones',          creadaEn: '20260824000001_rrhh_desempeno.sql' },
  { tabla: 'rrhh_expediente',            creadaEn: '20260822000000_rrhh_expediente.sql' },
  { tabla: 'rrhh_feriados',              creadaEn: '20260822000003_rrhh_vacaciones.sql' },
  { tabla: 'rrhh_historial_laboral',     creadaEn: '20260822000002_rrhh_expediente_detalle.sql' },
  { tabla: 'rrhh_incapacidades',         creadaEn: '20260824000000_rrhh_incapacidades.sql' },
  { tabla: 'rrhh_movimientos',           creadaEn: '20260822000000_rrhh_expediente.sql' },
  { tabla: 'rrhh_parametros_legales',    creadaEn: '20260824000000_rrhh_incapacidades.sql' },
  { tabla: 'rrhh_periodos_vacaciones',   creadaEn: '20260822000003_rrhh_vacaciones.sql' },
  { tabla: 'rrhh_plantilla_tareas',      creadaEn: '20260823000000_rrhh_procesos.sql' },
  { tabla: 'rrhh_plantillas_contrato',   creadaEn: '20260908000000_rrhh_contratos_documento.sql' },
  { tabla: 'rrhh_politicas',             creadaEn: '20260907000000_rrhh_politicas.sql' },
  { tabla: 'rrhh_proceso_tareas',        creadaEn: '20260823000000_rrhh_procesos.sql' },
  { tabla: 'rrhh_procesos',              creadaEn: '20260823000000_rrhh_procesos.sql' },
  { tabla: 'rrhh_puestos',               creadaEn: '20260821000001_rrhh_catalogos.sql' },
  { tabla: 'rrhh_solicitudes',           creadaEn: '20260822000003_rrhh_vacaciones.sql' },
  { tabla: 'ticket_comments',            creadaEn: '20240105000000_tickets.sql' },
  { tabla: 'tickets',                    creadaEn: '20240105000000_tickets.sql' },
  { tabla: 'tipo_endoso',                creadaEn: '20260707_fase0_reclamos_polizas_ot_portal_cliente.sql' },
  { tabla: 'user_portal_access',         creadaEn: '20240110000000_portal_users.sql' },
  { tabla: 'usuarios',                   creadaEn: '20260707_fase0_reclamos_polizas_ot_portal_cliente.sql' },
] as const

/**
 * Las tablas NUEVAS declaradas con el archivo que las crea (a diferencia de las 50 viejas, éstas sí
 * traen sus tres sentencias, y el test de más abajo las exige). Hoy: las siete de evaluaciones 360, portal_modulos y los días por compensación.
 */
const TABLAS_NUEVAS_DECLARADAS = [
  { tabla: 'rrhh_eval_secciones',          creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_preguntas',          creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_pregunta_versiones', creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_ciclos',             creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_ciclo_preguntas',    creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_asignaciones',       creadaEn: '20261211000000_evaluaciones360_banco_ciclos.sql' },
  { tabla: 'rrhh_eval_respuestas',         creadaEn: '20261211000001_evaluaciones360_respuestas.sql' },
  { tabla: 'portal_modulos',               creadaEn: '20261215000000_portal_modulos.sql' },
  { tabla: 'rrhh_creditos_vacaciones',     creadaEn: '20261229000001_rrhh_creditos_vacaciones.sql' },
] as const

/** Sin comentarios: lo que un comentario diga no lo ejecuta Postgres. */
function sinComentarios(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*--[^\n]*$/gm, '')
}

/** Los archivos que la CLI aplica como migración: el mismo criterio que usa scripts/pruebas/db.mjs. */
const MIGRACIONES = readdirSync(DIR)
  .filter(f => /^\d+_.+\.sql$/.test(f) && !esCopiaDeConflicto(f))
  .sort()

const TEXTO = new Map(MIGRACIONES.map(f => [f, sinComentarios(readFileSync(join(DIR, f), 'utf8'))]))

/** Tabla → el PRIMER archivo que la crea. El primero, porque `create table if not exists` se repite. */
const CREADA_EN = new Map<string, string>()
for (const f of MIGRACIONES) {
  for (const m of TEXTO.get(f)!.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_0-9."]+)/gi)) {
    const tabla = m[1]!.replace(/"/g, '').split('.').pop()!
    if (!CREADA_EN.has(tabla)) CREADA_EN.set(tabla, f)
  }
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * El nombre, con o sin el esquema delante, y cerrado con `\b`.
 *
 * El `\b` no es decorativo: hay DOS pares reales donde una tabla es prefijo exacto de otra
 * (`rrhh_contratos` / `rrhh_contratos_documento`, y `rrhh_caso_receptores` / el mismo con
 * `_cambios`). Sin el cierre, las sentencias de la larga satisfarían a la corta y la corta podría
 * quedar descubierta sin que el guardián dijera nada.
 */
const nombre = (t: string) => `(?:public\\.)?${escapar(t)}\\b`

/**
 * Las tres sentencias, como regex atadas AL NOMBRE DE LA TABLA.
 *
 * Ninguna cruza un `;`, y eso es lo que las hace servir: un `revoke all` suelto en cualquier parte
 * del archivo pasaría en verde con una tabla descubierta, que es peor que no tener guardián porque
 * da confianza falsa. Las tres admiten que la sentencia nombre VARIAS tablas a la vez
 * (`revoke all on a, b from anon`), que es como las escriben varias migraciones.
 */
function sentencias(t: string) {
  return {
    'enable row level security': new RegExp(
      `alter\\s+table\\s+(?:only\\s+)?${nombre(t)}[^;]*?enable\\s+row\\s+level\\s+security`, 'i'),
    'revoke … from anon': new RegExp(
      `revoke\\s+[^;]*?\\bon\\s+[^;]*${nombre(t)}[^;]*from[^;]*\\banon\\b`, 'i'),
    'grant … to service_role': new RegExp(
      `grant\\s+[^;]*?\\bon\\s+[^;]*${nombre(t)}[^;]*to[^;]*\\bservice_role\\b`, 'i'),
  }
}

const viejas = [...CREADA_EN].filter(([, f]) => f.slice(0, 8) < CORTE)
const nuevas = [...CREADA_EN].filter(([, f]) => f.slice(0, 8) >= CORTE)

describe('toda tabla nueva trae RLS, revoke y grant', () => {
  it('el detector encuentra migraciones y tablas de verdad', () => {
    // Sin esto, todo lo de abajo pasaría por vacío el día que cambie el nombre del directorio o la
    // forma de escribir un `create table`. Es el molde de no-vacuidad de motor/pureza.test.ts.
    expect(MIGRACIONES.length).toBeGreaterThan(50)
    expect(CREADA_EN.size).toBe(94)
  })

  it('las tablas nuevas declaradas son las que existen desde el corte, con su archivo', () => {
    // Las anteriores a evaluaciones 360 no se enumeran (las cubre el test de las tres sentencias);
    // las declaradas acá tienen que existir y venir del archivo que dicen.
    for (const { tabla, creadaEn } of TABLAS_NUEVAS_DECLARADAS) {
      expect(CREADA_EN.get(tabla), `${tabla} no se crea en ${creadaEn}`).toBe(creadaEn)
    }
  })

  it('el corte parte las tablas en 50 viejas y 44 nuevas', () => {
    // Conteos EXACTOS y no `>=`: una tabla nueva sin declarar tiene que romper este test. El plan
    // decía 31 viejas; eran 50, y ese número nunca se había comprobado contra las migraciones.
    expect(viejas.length, 'cambió el conteo de tablas anteriores al corte').toBe(50)
    expect(nuevas.length, 'se creó (o se borró) una tabla desde el corte').toBe(44)
  })

  it('las 50 viejas declaradas son exactamente las 50 que existen, con su archivo', () => {
    const declarado = TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO
      .map(x => `${x.tabla} ← ${x.creadaEn}`).sort()
    const medido = viejas.map(([t, f]) => `${t} ← ${f}`).sort()
    expect(
      medido,
      'la lista de tablas cubiertas por el revoke masivo se desfasó de las migraciones. Si una ' +
        'tabla vieja falta acá, agregala con el archivo que la crea; si una sobra, se borró.',
    ).toEqual(declarado)
  })

  it('cada tabla creada desde el corte tiene sus tres sentencias', () => {
    const faltan: string[] = []
    for (const [tabla, creadaEn] of nuevas) {
      // Pueden venir en una migración CORRECTIVA posterior: `20261121000000_nomina_catalogo_rls.sql`
      // repara las cuatro de `20260918000000`, que no se toca porque es historia.
      const posteriores = MIGRACIONES.filter(f => f >= creadaEn)
      for (const [queFalta, re] of Object.entries(sentencias(tabla))) {
        if (!posteriores.some(f => re.test(TEXTO.get(f)!))) {
          faltan.push(`${creadaEn} crea ${tabla} y no hay '${queFalta}' en ese archivo ni en ninguno posterior`)
        }
      }
    }
    expect(
      faltan,
      `Una tabla sin estas tres sentencias nace legible con la llave que viaja al navegador el día ` +
        `que alguien reponga los privilegios por defecto o una restauración traiga de vuelta los ` +
        `grants de 20240102000000_grants.sql. El patrón vigente está en ` +
        `20261023000000_rrhh_permisos_guiado.sql:172-176.\n\n${faltan.join('\n')}`,
    ).toEqual([])
  })

  it('las cuatro de nómina las repara 20261121000000, y por eso ya no faltan', () => {
    // El caso concreto que originó este guardián: se deja fijado para que, si alguien borra la
    // migración correctiva creyendo que no hace nada, el test diga exactamente qué se perdió.
    const correctiva = TEXTO.get('20261121000000_nomina_catalogo_rls.sql')
    expect(correctiva, 'falta la migración correctiva del catálogo de nómina').toBeDefined()
    for (const t of ['rrhh_conceptos', 'rrhh_concepto_bases', 'rrhh_concepto_tramos', 'rrhh_concepto_escalas']) {
      expect(CREADA_EN.get(t), `${t} ya no se crea en 20260918000000`).toBe('20260918000000_nomina_catalogo_conceptos.sql')
      for (const [queFalta, re] of Object.entries(sentencias(t))) {
        expect(re.test(correctiva!), `${t}: la correctiva perdió '${queFalta}'`).toBe(true)
      }
    }
  })

  it('un comentario no cumple ninguna de las tres', () => {
    // La regla del repositorio, comprobada y no prometida: estos dos textos tienen las sentencias
    // escritas, pero comentadas. Si `sinComentarios` dejara de funcionar, el guardián entero pasa
    // a poder satisfacerse con prosa.
    const comentado = sinComentarios([
      '-- alter table rrhh_fantasma enable row level security;',
      '-- revoke all on rrhh_fantasma from anon, authenticated;',
      '-- grant select on rrhh_fantasma to service_role;',
    ].join('\n'))
    for (const re of Object.values(sentencias('rrhh_fantasma'))) {
      expect(re.test(comentado)).toBe(false)
    }
    // Y el positivo, para que el negativo de arriba no pase por un regex roto.
    const real = [
      'alter table rrhh_fantasma enable row level security;',
      'revoke all on rrhh_fantasma from anon, authenticated;',
      'grant select, insert on rrhh_fantasma to service_role;',
    ].join('\n')
    for (const re of Object.values(sentencias('rrhh_fantasma'))) {
      expect(re.test(real)).toBe(true)
    }
  })

  it('una sentencia de OTRA tabla no cuenta como cumplida', () => {
    // El guardián laxo del que advierte el plan: buscar `revoke all` en cualquier parte del
    // archivo pasa en verde con una tabla descubierta. Acá las tres van atadas al nombre y no
    // cruzan un `;`.
    const ajeno = [
      'alter table rrhh_otra enable row level security;',
      'revoke all on rrhh_otra from anon, authenticated;',
      'grant select on rrhh_otra to service_role;',
      'create table rrhh_fantasma (id uuid primary key);',
    ].join('\n')
    for (const re of Object.values(sentencias('rrhh_fantasma'))) {
      expect(re.test(ajeno)).toBe(false)
    }
  })

  it('un prefijo no cuenta: rrhh_contratos no se satisface con rrhh_contratos_documento', () => {
    // El par es REAL, no inventado: son dos tablas distintas de este esquema, y una es prefijo
    // exacto de la otra. Si el regex no cerrara el nombre, la tabla corta pasaría en verde con las
    // sentencias de la larga — descubierta y sin que nadie se entere.
    const soloLaLarga = 'alter table rrhh_contratos_documento enable row level security;'
    expect(sentencias('rrhh_contratos')['enable row level security'].test(soloLaLarga)).toBe(false)
    expect(sentencias('rrhh_contratos_documento')['enable row level security'].test(soloLaLarga)).toBe(true)
  })
})
