// El menú de RRHH organizado en DOS ESPACIOS —Mi espacio y Administrar RRHH— con grupos de acordeón.
//
// Módulo PURO (sin React, sin 'server-only'), igual que `menu.ts`.
//
// ── Qué es y qué NO es ──
// Esta capa NO decide quién ve qué. Eso sigue siendo `menuDeAlcance` / `alcanceVe` (por alcance, rol y
// opciones), que además protegen las rutas y tienen sus propios tests. Aquí solo se REAGRUPA y se
// RENOMBRA lo que esas funciones ya devuelven: la misma entrada (misma `clave`, mismo `href`) con el
// nombre del rediseño y dentro de un grupo. Por eso el rediseño no puede dar ni quitar acceso: una
// entrada que `menuDeAlcance` no devuelve para una persona tampoco existe en este menú.
//
// ── Por qué dos espacios ──
// El menú único mezclaba lo propio con lo administrativo y repetía nombres («Vacaciones» y
// «Vacaciones y Permisos», «Trámites» y «Mis trámites»). Cada palabra vive ahora en un solo espacio.
//
// «Administrar» existe para quien hoy tiene menú de gestión (alcance distinto de `propio`): el mismo
// criterio de hoy, así que nadie gana ni pierde acceso.

import { menuDeAlcance, type ItemMenuRrhh, type OpcionesMenu } from './menu'
import type { TipoAlcance } from './alcance'

export type Espacio = 'mi-espacio' | 'administrar'

/** El nombre de la cookie que recuerda el último espacio elegido. La LEE el layout (servidor) y la ESCRIBE el interruptor (cliente). */
export const COOKIE_ESPACIO = 'mpl_rrhh_espacio'

export interface GrupoMenuRrhh {
  id: string
  title: string
  /** Un grupo con `href` es un enlace directo (Inicio, Por atender): no tiene entradas dentro. */
  href?: string
  items: ItemMenuRrhh[]
}

export interface MenuOrganizado {
  /** `null` para quien se alcanza solo a sí mismo: no tiene espacio de administración. */
  administrar: GrupoMenuRrhh[] | null
  miEspacio: GrupoMenuRrhh[]
}

const RAIZ = '/portales/rrhh'

/** Dónde va cada `clave` y cómo se llama allí. */
interface Destino { grupo: string; etiqueta: string }

interface DefGrupo { id: string; title: string; href?: string }

const GRUPOS_MI_ESPACIO: DefGrupo[] = [
  { id: 'inicio', title: 'Inicio', href: `${RAIZ}/inicio` },
  { id: 'ausencias', title: 'Mis ausencias' },
  { id: 'expediente', title: 'Mi expediente' },
  { id: 'empresa', title: 'La empresa' },
  { id: 'ayuda', title: 'Ayuda' },
]

const GRUPOS_ADMINISTRAR: DefGrupo[] = [
  { id: 'por-atender', title: 'Por atender', href: `${RAIZ}/pendientes` },
  { id: 'personas', title: 'Personas' },
  { id: 'a-ausencias', title: 'Ausencias' },
  { id: 'ingresos', title: 'Ingresos y salidas' },
  { id: 'desempeno', title: 'Desempeño y clima' },
  { id: 'documentos', title: 'Documentos' },
  { id: 'a-casos', title: 'Casos' },
  // Corto a propósito: «Configuración y analítica» no cabe en los 220 px del menú y se cortaba con «…».
  { id: 'config', title: 'Ajustes y analítica' },
]

/** El grupo al que cae una clave que nadie mapeó: que una entrada nueva no desaparezca del menú. */
const RESPALDO_ADMINISTRAR = 'config'
const RESPALDO_MI_ESPACIO = 'ayuda'

const MI_ESPACIO: Record<string, Destino> = {
  'mis-vacaciones': { grupo: 'ausencias', etiqueta: 'Vacaciones y permisos' },
  incapacidades: { grupo: 'ausencias', etiqueta: 'Incapacidades' },
  calendario: { grupo: 'ausencias', etiqueta: 'Calendario' },
  'mi-expediente': { grupo: 'expediente', etiqueta: 'Mis datos' },
  desempeno: { grupo: 'expediente', etiqueta: 'Mi desempeño' },
  'mis-evaluaciones': { grupo: 'expediente', etiqueta: 'Mis evaluaciones' },
  directorio: { grupo: 'empresa', etiqueta: 'Directorio' },
  organigrama: { grupo: 'empresa', etiqueta: 'Organigrama' },
  archivos: { grupo: 'empresa', etiqueta: 'Archivos' },
  'mis-tramites': { grupo: 'ayuda', etiqueta: 'Mis trámites' },
  casos: { grupo: 'ayuda', etiqueta: 'Casos confidenciales' },
}

const ADMINISTRAR: Record<string, Destino> = {
  colaboradores: { grupo: 'personas', etiqueta: 'Colaboradores' },
  directorio: { grupo: 'personas', etiqueta: 'Directorio' },
  organigrama: { grupo: 'personas', etiqueta: 'Organigrama' },
  tramites: { grupo: 'personas', etiqueta: 'Trámites recibidos' },
  vacaciones: { grupo: 'a-ausencias', etiqueta: 'Solicitudes' },
  incapacidades: { grupo: 'a-ausencias', etiqueta: 'Incapacidades' },
  calendario: { grupo: 'a-ausencias', etiqueta: 'Calendario' },
  compensacion: { grupo: 'a-ausencias', etiqueta: 'Días por compensación' },
  procesos: { grupo: 'ingresos', etiqueta: 'Altas y bajas' },
  desempeno: { grupo: 'desempeno', etiqueta: 'Desempeño' },
  evaluaciones: { grupo: 'desempeno', etiqueta: 'Evaluaciones 360' },
  pulse: { grupo: 'desempeno', etiqueta: 'Clima (Pulse)' },
  archivos: { grupo: 'documentos', etiqueta: 'Archivos' },
  firmas: { grupo: 'documentos', etiqueta: 'Firmas' },
  plantillas: { grupo: 'documentos', etiqueta: 'Plantillas' },
  casos: { grupo: 'a-casos', etiqueta: 'Casos' },
  'pasos-proceso': { grupo: 'config', etiqueta: 'Pasos de los procesos' },
  catalogos: { grupo: 'config', etiqueta: 'Catálogos' },
  analitica: { grupo: 'config', etiqueta: 'Analítica' },
}

/**
 * Las entradas de gestión que NO son de Administrar: son personales y viven en Mi espacio. Salen de
 * `menuDeAlcance` del alcance de gestión, pero este menú las muestra solo allí.
 */
const SOLO_MI_ESPACIO = new Set(['mis-vacaciones', 'mis-tramites', 'mis-evaluaciones'])

function repartir(
  defs: DefGrupo[],
  items: ItemMenuRrhh[],
  mapa: Record<string, Destino>,
  respaldo: string,
): GrupoMenuRrhh[] {
  const grupos: GrupoMenuRrhh[] = defs.map(d => ({ id: d.id, title: d.title, ...(d.href ? { href: d.href } : {}), items: [] }))
  const porId = new Map(grupos.map(g => [g.id, g]))
  for (const item of items) {
    const destino = mapa[item.clave]
    const grupo = porId.get(destino?.grupo ?? respaldo)!
    grupo.items.push({ ...item, label: destino?.etiqueta ?? item.label })
  }
  // Un grupo sin entradas solo se muestra si es un enlace directo.
  return grupos.filter(g => g.href !== undefined || g.items.length > 0)
}

export function organizarMenu(alcance: TipoAlcance, opciones: OpcionesMenu = {}): MenuOrganizado {
  const propias = menuDeAlcance('propio', opciones)
    .flatMap(s => s.items)
    // Fuera del autoservicio, Mis trámites lo decide el rol (el auditor no puede pedirlos).
    .filter(i => alcance === 'propio' || i.clave !== 'mis-tramites' || opciones.misTramites === true)
  // `inicio` es el grupo-enlace; no se repite como entrada.
  const miEspacio = repartir(GRUPOS_MI_ESPACIO, propias.filter(i => i.clave !== 'inicio'), MI_ESPACIO, RESPALDO_MI_ESPACIO)

  if (alcance === 'propio') return { administrar: null, miEspacio }

  const gestion = menuDeAlcance(alcance, opciones)
    .flatMap(s => s.items)
    .filter(i => !SOLO_MI_ESPACIO.has(i.clave))
  const administrar = repartir(GRUPOS_ADMINISTRAR, gestion, ADMINISTRAR, RESPALDO_ADMINISTRAR)
  return { administrar, miEspacio }
}

/** ¿Esta ruta es de esta entrada? La raíz del portal solo coincide exacta; el resto, también por subruta. */
function coincide(pathname: string, href: string): boolean {
  return href === RAIZ ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
}

/** Los destinos de un grupo: su enlace directo o los `href` de sus entradas. */
const destinosDe = (g: GrupoMenuRrhh): string[] => (g.href ? [g.href] : g.items.map(i => i.href))

/** El `href` más específico que cubre la ruta, o `null`. */
function mejorHref(pathname: string, grupos: GrupoMenuRrhh[]): string | null {
  let mejor: string | null = null
  for (const g of grupos) {
    for (const href of destinosDe(g)) {
      if (coincide(pathname, href) && (mejor === null || href.length > mejor.length)) mejor = href
    }
  }
  return mejor
}

/** El `href` de la entrada marcada como actual en estos grupos (la más específica), o `null`. */
export const hrefActivo = mejorHref

/** El grupo de la entrada que corresponde a la ruta (la más específica), o `null` si ninguno. */
export function grupoActivo(pathname: string, grupos: GrupoMenuRrhh[]): string | null {
  const href = mejorHref(pathname, grupos)
  if (href === null) return null
  return grupos.find(g => destinosDe(g).includes(href))?.id ?? null
}

/**
 * En qué espacio está la persona. Si la ruta solo existe en uno, ese manda (así abrir un enlace de
 * Administrar nunca deja el interruptor en Mi espacio); si está en los dos o en ninguno, la última
 * elección. Sin Administrar, siempre Mi espacio.
 */
export function espacioActivo(pathname: string, menu: MenuOrganizado, preferido: Espacio): Espacio {
  if (menu.administrar === null) return 'mi-espacio'
  const enAdministrar = mejorHref(pathname, menu.administrar) !== null
  const enMiEspacio = mejorHref(pathname, menu.miEspacio) !== null
  if (enAdministrar && !enMiEspacio) return 'administrar'
  if (enMiEspacio && !enAdministrar) return 'mi-espacio'
  return preferido
}

/** El espacio guardado en la cookie. Cualquier valor que no sea 'administrar' es Mi espacio. */
export function valorDeEspacio(crudo: string | undefined): Espacio {
  return crudo === 'administrar' ? 'administrar' : 'mi-espacio'
}

/**
 * Cómo se llama el segundo espacio para quien lo mira. Para una jefatura (alcance `equipo`) no es
 * «administrar RRHH» sino SU equipo: lo que tiene delante son las solicitudes, el calendario y el
 * desempeño de su gente. El contenido y los permisos son los mismos; solo cambia el nombre.
 */
export function nombreEspacioAdministrar(alcance: TipoAlcance): string {
  return alcance === 'equipo' ? 'Mi equipo' : 'Administrar'
}

export interface FranjaDeGrupo {
  titulo: string
  items: { label: string; href: string; activo: boolean }[]
}

/**
 * Las pantallas hermanas de la que se está mirando: las entradas de su grupo del menú, para poder
 * saltar de una a otra sin abrir el menú. `null` si la ruta no está en ningún grupo, si el grupo es un
 * enlace directo o si solo tiene una entrada (no hay a dónde saltar).
 *
 * Sale del MISMO menú organizado que dibuja la barra lateral, así que no puede mostrar una pantalla
 * que el menú de esa persona no tenga: el rol y el alcance ya los decidió `menuDeAlcance`.
 */
export function hermanasDelGrupo(
  pathname: string,
  menu: MenuOrganizado,
  preferido: Espacio,
): FranjaDeGrupo | null {
  const espacio = espacioActivo(pathname, menu, preferido)
  const grupos = (espacio === 'administrar' && menu.administrar) ? menu.administrar : menu.miEspacio
  const id = grupoActivo(pathname, grupos)
  const grupo = grupos.find(g => g.id === id)
  if (!grupo || grupo.href !== undefined || grupo.items.length < 2) return null
  const actual = hrefActivo(pathname, grupos)
  return {
    titulo: grupo.title,
    items: grupo.items.map(i => ({ label: i.label, href: i.href, activo: i.href === actual })),
  }
}
