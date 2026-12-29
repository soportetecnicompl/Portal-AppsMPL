// El menú de Recursos Humanos, decidido por el ALCANCE de quien mira.
//
// Módulo PURO: sin iconos, sin React, sin 'server-only'. Los iconos viven en
// components/rrhh/sidebar.tsx porque son componentes de cliente; acá está la única decisión que
// importa —qué entradas existen para esta persona— y por eso es lo único que tiene tests.
//
// ── Por qué el criterio es el alcance y no el permiso ──
// El menú estaba escrito como una constante: las nueve entradas, iguales para todos. Un
// colaborador entraba y veía "Altas y bajas" (procesos de gente que no es él), "Catálogos" (la
// administración de departamentos, puestos y centros de costo) y una lista de "Colaboradores" con
// una sola fila: él. Ninguna de las tres le servía, y dos le decían que el portal tiene una parte
// administrativa a la que no llega.
//
// El criterio NO es un permiso de escritura. `colaborador` tiene canCreate en true desde el
// Incremento 2 —pide sus propias vacaciones— así que filtrar por canCreate dejaría el menú igual.
// Lo que distingue a esa persona no es qué puede escribir sino DE CUÁNTA GENTE habla: su alcance
// es 'propio'. Una pantalla que trata de un conjunto de personas (el padrón, los procesos, los
// catálogos) no tiene nada que decirle a quien sólo se alcanza a sí mismo.
//
// Esto NO reemplaza a ningún guard. Esconder un enlace no protege una ruta: las páginas siguen
// llamando a `requireRrhhPerms` y filtrando por alcance, y las que son puramente administrativas
// además redirigen. El menú es lo que la persona ve; el guard es lo que puede leer.

import type { TipoAlcance } from './alcance'
import {
  puedeAdministrarEvaluaciones,
  puedeGestionarFirmas,
  puedePedirTramites,
  puedeResolverTramites,
  puedeVerAnalitica,
  puedeVerResultadosPulse,
  type RrhhRole,
} from './permissions'

/** Una entrada del menú, ya resuelta para quien mira. */
export interface ItemMenuRrhh {
  /** Identidad estable de la entrada. El componente la usa para elegir el icono. */
  clave: string
  label: string
  href: string
}

export interface SeccionMenuRrhh {
  title: string
  items: ItemMenuRrhh[]
}

/** Lo que el llamador sabe de quien mira y que el alcance solo no dice. */
export interface OpcionesMenu {
  /** Incluye la entrada Analítica: solo para quien `puedeVerAnalitica`. */
  analitica?: boolean
  /** Incluye la entrada Pulse: solo para quien `puedeVerResultadosPulse` (RRHH y jefaturas). */
  pulse?: boolean
  /** Incluye la bandeja Trámites: solo para quien `puedeResolverTramites` (RRHH). */
  tramites?: boolean
  /** Incluye Mis trámites en el menú de gestión: quien `puedePedirTramites` (todos menos el auditor). */
  misTramites?: boolean
  /** Incluye la entrada Evaluaciones: solo para quien `puedeAdministrarEvaluaciones` (admin_rrhh). */
  evaluaciones?: boolean
  /** Incluye la bandeja Firmas (en Procesos): solo para quien `puedeGestionarFirmas` (RRHH). */
  firmas?: boolean
  /**
   * Incluye Plantillas (en Procesos, tras Firmas): admin_rrhh siempre, otros roles solo si están
   * habilitados como gestores en la empresa. No sale de `opcionesDeRol` porque depende de una consulta.
   */
  plantillas?: boolean
  /** Incluye Pasos de los procesos (en Procesos, tras Plantillas): solo para quien tiene `canEdit`. */
  pasosProceso?: boolean
}

const RAIZ = '/portales/rrhh'

/**
 * La entrada de los casos confidenciales: la misma, en el mismo lugar (al final), para TODOS los
 * roles y alcances. Estar en el menú no puede decir nada de quien mira —si recibe casos, si lo
 * designaron en uno, si reportó—, así que no depende de ninguna opción. Una función y no una
 * constante: cada menú lleva su propio objeto, y mutar uno no toca los demás.
 */
function confidencial(): SeccionMenuRrhh {
  return {
    title: 'Confidencial',
    items: [{ clave: 'casos', label: 'Casos', href: `${RAIZ}/casos` }],
  }
}

/**
 * El menú de quien se alcanza sólo a sí mismo.
 *
 * "Mi expediente" apunta a /mi-expediente y no a /colaboradores: la lista con una sola fila era
 * un rodeo para llegar a la propia ficha. Esa ruta resuelve el id y redirige, así que el href es
 * estable y no depende de saber el id acá.
 *
 * ── Por qué NO hay una entrada "Solicitudes" ──
 * La había, y apuntaba a /vacaciones. Era una pantalla entera para responder una pregunta de una
 * línea —"¿en qué va lo que pedí?"— y se leía como una sección aparte cuando en realidad decía lo
 * mismo que "Vacaciones y Permisos". Ahora lo pendiente sale en el tablero de Inicio, y pedir es un botón
 * ahí y un enlace en "Vacaciones y Permisos". La ruta /vacaciones sigue existiendo y sigue siendo la
 * única que valida una solicitud: lo que desapareció es la entrada de menú, no el formulario.
 */
const AUTOSERVICIO: SeccionMenuRrhh[] = [
  {
    title: 'Yo',
    items: [
      { clave: 'inicio',        label: 'Inicio',        href: `${RAIZ}/inicio` },
      { clave: 'mi-expediente', label: 'Mi expediente', href: `${RAIZ}/mi-expediente` },
      { clave: 'organigrama',   label: 'Organigrama',   href: `${RAIZ}/organigrama` },
    ],
  },
  {
    title: 'Tiempo',
    items: [
      { clave: 'mis-vacaciones', label: 'Vacaciones y Permisos', href: `${RAIZ}/mis-vacaciones` },
      { clave: 'mis-tramites',   label: 'Mis trámites',      href: `${RAIZ}/mis-tramites` },
      { clave: 'incapacidades',  label: 'Mis incapacidades', href: `${RAIZ}/incapacidades` },
      { clave: 'calendario',     label: 'Calendario',        href: `${RAIZ}/vacaciones/calendario` },
    ],
  },
  {
    title: 'La empresa',
    items: [
      { clave: 'directorio', label: 'Directorio', href: `${RAIZ}/directorio` },
      { clave: 'archivos',   label: 'Archivos',   href: `${RAIZ}/archivos` },
    ],
  },
  {
    title: 'Expediente',
    items: [
      { clave: 'desempeno', label: 'Mi desempeño', href: `${RAIZ}/desempeno` },
      { clave: 'mis-evaluaciones', label: 'Mis evaluaciones', href: `${RAIZ}/mis-evaluaciones` },
    ],
  },
  confidencial(),
]

/**
 * El menú de quien habla de un conjunto de personas: jefatura (su equipo) y los roles de alcance
 * 'todos' (admin_rrhh, analista_rrhh, auditor).
 *
 * 'Catálogos' apunta a /catalogos y sólo aparece con alcance 'todos': administra departamentos,
 * puestos, empresas y centros de costo, que no son de nadie en particular. Una jefatura no tiene
 * nada que hacer ahí, y la propia página la redirige.
 *
 * 'Analítica' no depende del alcance sino del rol (`puedeVerAnalitica`): por eso llega por
 * `opciones.analitica` y, si está, abre el menú en su propia sección 'Resumen'.
 */
function gestion(tipo: Exclude<TipoAlcance, 'propio'>, opciones: OpcionesMenu): SeccionMenuRrhh[] {
  const secciones: SeccionMenuRrhh[] = [
    {
      title: 'Personas',
      items: [
        { clave: 'colaboradores', label: 'Colaboradores', href: `${RAIZ}/colaboradores` },
        { clave: 'directorio',    label: 'Directorio',    href: `${RAIZ}/directorio` },
        { clave: 'organigrama',   label: 'Organigrama',   href: `${RAIZ}/organigrama` },
      ],
    },
    {
      title: 'Tiempo',
      items: [
        { clave: 'vacaciones',     label: 'Vacaciones',     href: `${RAIZ}/vacaciones` },
        { clave: 'calendario',     label: 'Calendario',     href: `${RAIZ}/vacaciones/calendario` },
        { clave: 'compensacion',   label: 'Días por compensación', href: `${RAIZ}/vacaciones/compensacion` },
        { clave: 'mis-vacaciones', label: 'Vacaciones y Permisos', href: `${RAIZ}/mis-vacaciones` },
        ...(opciones.misTramites ? [{ clave: 'mis-tramites', label: 'Mis trámites', href: `${RAIZ}/mis-tramites` }] : []),
        { clave: 'incapacidades',  label: 'Incapacidades',  href: `${RAIZ}/incapacidades` },
      ],
    },
    {
      title: 'Procesos',
      items: [
        { clave: 'procesos', label: 'Altas y bajas', href: `${RAIZ}/procesos` },
        ...(opciones.firmas ? [{ clave: 'firmas', label: 'Firmas', href: `${RAIZ}/firmas` }] : []),
        ...(opciones.plantillas ? [{ clave: 'plantillas', label: 'Plantillas', href: `${RAIZ}/plantillas` }] : []),
        ...(opciones.pasosProceso ? [{ clave: 'pasos-proceso', label: 'Pasos de los procesos', href: `${RAIZ}/plantillas-proceso` }] : []),
      ],
    },
    {
      title: 'Expediente',
      items: [
        { clave: 'desempeno', label: 'Desempeño', href: `${RAIZ}/desempeno` },
        // Autoservicio: las evaluaciones 360 que ESTA persona responde. Para todo rol con padrón.
        { clave: 'mis-evaluaciones', label: 'Mis evaluaciones', href: `${RAIZ}/mis-evaluaciones` },
        { clave: 'archivos',  label: 'Archivos',  href: `${RAIZ}/archivos` },
      ],
    },
  ]

  if (tipo === 'todos') {
    secciones[secciones.length - 1]!.items.push(
      { clave: 'catalogos', label: 'Catálogos', href: `${RAIZ}/catalogos` },
    )
  }

  // Como Clima: después de los catálogos, para que no caigan en esta sección.
  if (opciones.tramites) {
    secciones.push({
      title: 'Atención',
      items: [{ clave: 'tramites', label: 'Trámites', href: `${RAIZ}/tramites` }],
    })
  }

  // Después de los catálogos, que se agregan a la ÚLTIMA sección: si Clima fuera antes, caerían en ella.
  if (opciones.pulse) {
    secciones.push({
      title: 'Clima',
      items: [{ clave: 'pulse', label: 'Pulse', href: `${RAIZ}/pulse` }],
    })
  }

  // Evaluaciones 360: su propia sección, después de Clima, para no mover nada de lo anterior.
  if (opciones.evaluaciones) {
    secciones.push({
      title: 'Evaluaciones',
      items: [{ clave: 'evaluaciones', label: 'Evaluaciones', href: `${RAIZ}/evaluaciones` }],
    })
  }

  // Siempre, y siempre la última: después de Clima, igual que en el autoservicio.
  secciones.push(confidencial())

  if (opciones.analitica) {
    secciones.unshift({
      title: 'Resumen',
      items: [{ clave: 'analitica', label: 'Analítica', href: `${RAIZ}/analitica` }],
    })
  }

  return secciones
}

/** El menú que le corresponde a este alcance. */
export function menuDeAlcance(tipo: TipoAlcance, opciones: OpcionesMenu = {}): SeccionMenuRrhh[] {
  return tipo === 'propio' ? AUTOSERVICIO : gestion(tipo, opciones)
}

/**
 * ¿Esta ruta es puramente administrativa? Es el criterio que usan las páginas para redirigir, y
 * está acá —y no en cada página— para que no puedan discrepar del menú: si una ruta no aparece en
 * el menú de alguien, tampoco tiene que poder abrirse escribiéndola a mano.
 */
export function alcanceVe(tipo: TipoAlcance, clave: string, opciones: OpcionesMenu = {}): boolean {
  return menuDeAlcance(tipo, opciones).some(s => s.items.some(i => i.clave === clave))
}

/**
 * Las opciones de menú que le tocan a un rol. El layout pasa estas mismas cinco decisiones como
 * props literales; esta función existe para el servidor del buscador, que no tiene layout, y un
 * test fija que ambas dicen lo mismo.
 */
export function opcionesDeRol(role: RrhhRole): OpcionesMenu {
  return {
    analitica: puedeVerAnalitica(role),
    pulse: puedeVerResultadosPulse(role),
    tramites: puedeResolverTramites(role),
    misTramites: puedePedirTramites(role),
    evaluaciones: puedeAdministrarEvaluaciones(role),
    firmas: puedeGestionarFirmas(role),
  }
}
