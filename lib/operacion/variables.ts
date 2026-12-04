/**
 * Las variables de entorno del portal: cuáles son, quién las lee, y qué se rompe si faltan.
 *
 * ── Por qué existe ──
 *
 * Todas las variables de este portal fallan EN SILENCIO. Sin `RESEND_API_KEY` el correo queda
 * «deshabilitado» y la campana sigue andando, así que nadie se entera de que no sale ni un correo.
 * Sin `NEXTAUTH_URL` los avisos salen sin el enlace al portal. Sin `IT_MANAGER_WEBHOOK_URL` los
 * escalados de tickets dejan de avisar. Sin `CRON_SECRET` los dos cron devuelven 503 todos los días
 * a las 13:00 y 13:30 UTC, y eso solo se ve en los logs de Vercel.
 *
 * Hasta el 2026-11-21, `.env.example` documentaba 2 de las 25, y `.env.local.example` otras 16 —con
 * una, `N8N_API_KEY`, que el código ya no lee—. Quien montara el entorno desde cero no tenía de
 * dónde sacar el resto salvo leyendo el código.
 *
 * ── Las dos que ningún grep encuentra ──
 *
 * `AUTH_GOOGLE_ID` y `AUTH_GOOGLE_SECRET` no aparecen en ningún `process.env` del repositorio: las
 * lee NextAuth por su cuenta, a partir del nombre del proveedor. Sin ellas **no entra nadie**, y
 * precisamente por eso no pueden faltar de este catálogo. Van declaradas a mano, y el guardián de
 * `variables.test.ts` sabe que son la excepción.
 *
 * ── Por qué cada lectura está escrita con su nombre ──
 *
 * `process.env.CRON_SECRET`, nunca `process.env[nombre]`. Next solo reemplaza en el bundle las
 * variables que ve escritas literalmente; un bucle sobre nombres compila, pasa los tests en Node, y
 * en el build de producción reporta que faltan todas. `lib/auth/acceso-pruebas.ts` ya lleva ese
 * mismo comentario por la misma razón.
 */

/** Quién la pone. Las de la plataforma nunca se reportan como faltantes. */
export type OrigenVariable = 'persona' | 'plataforma'

/** Qué pasa si no está. */
export type SiFalta =
  /** El portal no arranca o no entra nadie. */
  | 'fatal'
  /** Una función se apaga y el resto sigue. El modo de fallo peligroso: no se nota. */
  | 'degrada'
  /** Es opcional a propósito. */
  | 'opcional'

export interface Variable {
  nombre: string
  origen: OrigenVariable
  siFalta: SiFalta
  /** Un archivo real que la lee. Si deja de existir, el catálogo está viejo. */
  lee: string
  /** Qué se rompe, en términos de lo que una persona nota (o no nota). */
  rompe: string
}

export const VARIABLES: readonly Variable[] = [
  // ── Entrar al portal ──────────────────────────────────────────────────────
  {
    nombre: 'AUTH_GOOGLE_ID',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'lib/auth/proveedores.ts (vía NextAuth, no con process.env)',
    rompe: 'No entra nadie: el proveedor de Google no se puede construir.',
  },
  {
    nombre: 'AUTH_GOOGLE_SECRET',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'lib/auth/proveedores.ts (vía NextAuth, no con process.env)',
    rompe: 'No entra nadie: el proveedor de Google no se puede construir.',
  },
  {
    nombre: 'AUTH_SECRET',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'auth.ts (vía NextAuth) y lib/rrhh/casos/casos-actions.ts:241',
    rompe:
      'NextAuth no puede firmar la sesión. Y el seguimiento anónimo de casos deja de poder ' +
      'comprobar un código: devuelve «no se pudo comprobar» a todo el mundo.',
  },
  {
    nombre: 'AUTH_DOMINIOS_PERMITIDOS',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'auth.ts:29',
    rompe:
      'Se cae a la lista por defecto de dominios. Mal puesta, deja entrar a quien no debe o ' +
      'deja afuera a quien sí: ver docs sobre usuarios de otros dominios.',
  },

  // ── La base ───────────────────────────────────────────────────────────────
  {
    nombre: 'NEXT_PUBLIC_SUPABASE_URL',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'lib/supabase/client.ts',
    rompe: 'El navegador no sabe contra qué proyecto hablar.',
  },
  {
    nombre: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'lib/supabase/client.ts',
    rompe: 'Lo mismo. Ojo: esta llave viaja al navegador, por diseño.',
  },
  {
    nombre: 'SUPABASE_SERVICE_ROLE_KEY',
    origen: 'persona',
    siFalta: 'fatal',
    lee: 'lib/supabase/server.ts',
    rompe:
      'El servidor no puede leer ni escribir nada: el portal consulta con la service role key, ' +
      'sin RLS. Es la llave más sensible del sistema.',
  },
  {
    nombre: 'SUPABASE_URL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/auth/acceso-pruebas.ts:86',
    rompe:
      'Solo se usa para decidir si la base es local, que es una de las condiciones que habilitan ' +
      'el acceso de pruebas. En producción no hace falta.',
  },

  // ── Correo ────────────────────────────────────────────────────────────────
  {
    nombre: 'RESEND_API_KEY',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/correo.ts',
    rompe:
      'No sale NI UN correo, y nada falla a la vista: la fila de la campana se crea igual y queda ' +
      'marcada «deshabilitado». Solo se ve mirando ese campo en el resultado del cron.',
  },
  {
    nombre: 'CORREO_REMITENTE',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/correo.ts',
    rompe: 'Igual que la anterior: el correo queda deshabilitado, en silencio.',
  },
  {
    nombre: 'NEXTAUTH_URL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/portal-admin/actions.ts, lib/rrhh/avisos-server.ts:213',
    rompe:
      'Si faltan ésta Y VERCEL_PROJECT_PRODUCTION_URL, los correos salen sin el botón al portal. ' +
      'No hay error ni registro: el correo llega, sin enlace.',
  },
  {
    nombre: 'FIRMA_URL_BASE',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/firma/server.ts',
    rompe:
      'Sin ella RRHH no puede pedir firmas: crear o reenviar una solicitud falla con el nombre de ' +
      'la variable (a propósito no hay suplente: el enlace es una credencial). Va la URL del portal ' +
      'completa, con https://.',
  },
  {
    nombre: 'ACCESOS_INCLUIR_ENLACE_PORTAL',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/it-manager/correo-accesos.ts',
    rompe:
      'Apagada por defecto: el correo con los accesos de Google al correo personal sale SIN enlace ' +
      'al portal. Con el valor exacto «true» lo incluye, tomando la raíz de FIRMA_URL_BASE (si esa ' +
      'falta o es inválida, el correo sale sin enlace igual).',
  },
  {
    nombre: 'VERCEL_PROJECT_PRODUCTION_URL',
    origen: 'plataforma',
    siFalta: 'degrada',
    lee: 'lib/rrhh/avisos-server.ts:213, lib/rrhh/casos/avisos-casos-server.ts:47',
    rompe: 'La pone Vercel. Es el suplente de NEXTAUTH_URL para armar el enlace del correo.',
  },

  // ── Los dos cron ──────────────────────────────────────────────────────────
  {
    nombre: 'CRON_SECRET',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'app/api/rrhh/avisos-diarios/route.ts, app/api/rrhh/eventos-calendario/route.ts',
    rompe:
      'Los dos cron devuelven 503 TODOS LOS DÍAS y no corre ninguno de los seis trabajos: avisos ' +
      'de vencimiento, recordatorios de firma, mezcla de rondas del Pulse, purga de ' +
      'notificaciones, avisos de casos y reintento de eventos de Calendar. Falla cerrado, que es ' +
      'lo correcto, pero la falla vive solo en los logs de Vercel.',
  },

  // ── IT Manager y Google Workspace ─────────────────────────────────────────
  {
    nombre: 'IT_MANAGER_WEBHOOK_URL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/it-manager/notificaciones.ts',
    rompe: 'Los escalados y los tickets críticos o altos dejan de avisar, sin que nadie se entere.',
  },
  {
    nombre: 'IT_MANAGER_WEBHOOK_TOKEN',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/it-manager/notificaciones.ts',
    rompe:
      'Si está la URL pero falta el token, el POST sale SIN cabecera de autorización. Si el ' +
      'receptor lo rechaza, el error solo va a la consola.',
  },
  {
    nombre: 'GOOGLE_SA_EMAIL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/google/cliente.ts',
    rompe:
      'Toda la integración con Workspace queda muda. La pantalla dice «esta empresa no tiene ' +
      'Google Workspace conectado», que es indistinguible de «esta empresa no usa Workspace».',
  },
  {
    nombre: 'GOOGLE_SA_PRIVATE_KEY',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/google/cliente.ts',
    rompe: 'Igual que la anterior. Va con los \\n literales, tal cual salen del JSON de la llave.',
  },

  // ── Reclamos, n8n y Salesforce ────────────────────────────────────────────
  {
    nombre: 'RECLAMO_GM_WEBHOOK_URL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/reclamos/sync-sf.ts',
    rompe: 'No se puede mandar ningún reclamo a Salesforce. El reclamo se crea y queda sin sincronizar.',
  },
  {
    nombre: 'N8N_WEBHOOK_SECRET',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/reclamos/webhook-auth.ts:15',
    rompe: 'Lo mismo: sin el secreto no se arma la cabecera y el envío a Salesforce no sale.',
  },
  {
    nombre: 'CONSULTAR_POLIZAS_URL',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/reclamos/polizas.ts',
    rompe: 'No se pueden buscar pólizas, que es el primer paso para crear un reclamo.',
  },
  {
    nombre: 'NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/reclamos/copiar-datos.ts:64',
    rompe:
      'No se muestra el enlace al Case de Salesforce. Es lo único del portal que avisa de su ' +
      'propia falta de configuración, con un aviso en la consola.',
  },

  // ── Dashboard de desarrollo ───────────────────────────────────────────────
  {
    nombre: 'GITHUB_TOKEN',
    origen: 'persona',
    siFalta: 'degrada',
    lee: 'lib/dashboard-dev/servicio.ts',
    rompe:
      'El dashboard de desarrollo (/portales/admin/dashboard) consulta GitHub sin autenticar: con el ' +
      'límite de 60 peticiones por hora se queda sin datos a la segunda carga, y no puede leer ' +
      'repositorios privados ni buscar TODO/FIXME por API.',
  },
  {
    nombre: 'REPO_OWNER',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/dashboard-dev/servicio.ts',
    rompe: 'El dashboard de desarrollo analiza soportetecnicompl/Portal-AppsMPL, que es el valor por defecto.',
  },
  {
    nombre: 'REPO_NAME',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/dashboard-dev/servicio.ts',
    rompe: 'Igual que REPO_OWNER: se usa el repositorio por defecto.',
  },
  {
    nombre: 'AI_API_KEY',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/dashboard-dev/report/llm.ts',
    rompe:
      'El reporte ejecutivo del dashboard se arma con reglas locales en lugar de un modelo de IA. ' +
      'La pantalla lo avisa, así que no falla en silencio.',
  },
  {
    nombre: 'AI_MODEL',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/dashboard-dev/report/llm.ts',
    rompe: 'Se usa el modelo por defecto del reporte ejecutivo (claude-sonnet-5-5).',
  },

  // ── Acceso de pruebas ─────────────────────────────────────────────────────
  {
    nombre: 'ACCESO_PRUEBAS',
    origen: 'persona',
    siFalta: 'opcional',
    lee: 'lib/auth/acceso-pruebas.ts:81',
    rompe:
      'NO va en producción. Enciende el ingreso con usuarios de prueba, y solo surte efecto si se ' +
      'cumplen además las otras condiciones de acceso-pruebas.ts (entre ellas, que la base sea local).',
  },

  // ── Las que pone la plataforma ────────────────────────────────────────────
  {
    nombre: 'NODE_ENV',
    origen: 'plataforma',
    siFalta: 'opcional',
    lee: 'lib/auth/acceso-pruebas.ts:82',
    rompe:
      'La fija Next, y avisa si se la pone a mano en un archivo .env. Por eso NO va en .env.example.',
  },
  {
    nombre: 'VERCEL',
    origen: 'plataforma',
    siFalta: 'opcional',
    lee: 'lib/auth/acceso-pruebas.ts:83',
    rompe: 'La pone Vercel. Su presencia es una de las condiciones que APAGAN el acceso de pruebas.',
  },
  {
    nombre: 'VERCEL_ENV',
    origen: 'plataforma',
    siFalta: 'opcional',
    lee: 'lib/auth/acceso-pruebas.ts:84',
    rompe: 'La pone Vercel. Dice si el despliegue es production, preview o development.',
  },
] as const

/** Las que tiene que poner una persona. Son las que van en `.env.example`. */
export const DE_PERSONA = VARIABLES.filter(v => v.origen === 'persona')

/**
 * Las que hay que reclamar si no están.
 *
 * NO es lo mismo que `DE_PERSONA`. Dos de las que pone una persona son `opcional` a propósito y
 * reclamarlas sería al revés:
 *
 *  - `ACCESO_PRUEBAS` **no debe** estar en producción. Si la pantalla la pidiera, estaría pidiendo
 *    que enciendan el ingreso con usuarios de prueba.
 *  - `NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL` solo agrega un enlace, y ya avisa sola por consola.
 *
 * Van igual en `.env.example`, porque quien monta el entorno tiene que saber que existen.
 */
export const RECLAMABLES = DE_PERSONA.filter(v => v.siFalta !== 'opcional')

/**
 * Las dos que NextAuth lee por su cuenta, así que no aparecen en ningún `process.env` del
 * repositorio. El guardián de `variables.test.ts` las conoce para no reclamarlas.
 */
export const SIN_LECTOR_EN_EL_CODIGO = ['AUTH_GOOGLE_ID', 'AUTH_GOOGLE_SECRET'] as const

/**
 * Qué valor tiene cada variable que pone una persona, en ESTE proceso.
 *
 * Cada lectura va con su nombre literal: ver el comentario de la cabecera. Un bucle sobre
 * `VARIABLES` leyendo `process.env[v.nombre]` compilaría, pasaría los tests en Node, y en el build
 * de producción diría que faltan todas.
 *
 * Es privada a propósito: nada fuera de este archivo tiene por qué ver un valor.
 */
function leerDelProceso(): Record<string, string | undefined> {
  return {
    AUTH_GOOGLE_ID: process.env.AUTH_GOOGLE_ID,
    AUTH_GOOGLE_SECRET: process.env.AUTH_GOOGLE_SECRET,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_DOMINIOS_PERMITIDOS: process.env.AUTH_DOMINIOS_PERMITIDOS,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_URL: process.env.SUPABASE_URL,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    CORREO_REMITENTE: process.env.CORREO_REMITENTE,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    FIRMA_URL_BASE: process.env.FIRMA_URL_BASE,
    ACCESOS_INCLUIR_ENLACE_PORTAL: process.env.ACCESOS_INCLUIR_ENLACE_PORTAL,
    CRON_SECRET: process.env.CRON_SECRET,
    IT_MANAGER_WEBHOOK_URL: process.env.IT_MANAGER_WEBHOOK_URL,
    IT_MANAGER_WEBHOOK_TOKEN: process.env.IT_MANAGER_WEBHOOK_TOKEN,
    GOOGLE_SA_EMAIL: process.env.GOOGLE_SA_EMAIL,
    GOOGLE_SA_PRIVATE_KEY: process.env.GOOGLE_SA_PRIVATE_KEY,
    RECLAMO_GM_WEBHOOK_URL: process.env.RECLAMO_GM_WEBHOOK_URL,
    N8N_WEBHOOK_SECRET: process.env.N8N_WEBHOOK_SECRET,
    CONSULTAR_POLIZAS_URL: process.env.CONSULTAR_POLIZAS_URL,
    NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL: process.env.NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL,
    ACCESO_PRUEBAS: process.env.ACCESO_PRUEBAS,
  }
}

/**
 * Las que hacen falta y no están.
 *
 * Solo devuelve NOMBRES. Nunca un valor: esta lista es, literalmente, dónde están las llaves del
 * sistema.
 */
export function faltantes(): string[] {
  const puesta = leerDelProceso()
  return RECLAMABLES.filter(v => !puesta[v.nombre]?.trim()).map(v => v.nombre)
}

/**
 * El estado de cada variable que pone una persona, para pintarlo. **Sin valores, nunca.**
 *
 * `reclamable` dice si su ausencia es un problema. Las `opcional` se listan igual —quien monta el
 * entorno tiene que saber que existen— pero faltar no las pone en rojo.
 */
export function estadoDeVariables(): { variable: Variable; puesta: boolean; reclamable: boolean }[] {
  const valores = leerDelProceso()
  const reclamables = new Set(RECLAMABLES.map(v => v.nombre))
  return DE_PERSONA.map(variable => ({
    variable,
    puesta: Boolean(valores[variable.nombre]?.trim()),
    reclamable: reclamables.has(variable.nombre),
  }))
}
