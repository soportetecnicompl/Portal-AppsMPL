import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { menuDeAlcance, alcanceVe, opcionesDeRol, type SeccionMenuRrhh } from './menu'
import { tipoAlcanceDeRol, type TipoAlcance } from './alcance'
import { destinoDePortada } from './portada'
import {
  puedeAdministrarEvaluaciones, puedeGestionarFirmas, puedePedirTramites, puedeResolverTramites, puedeVerResultadosPulse, puedeVerAnalitica,
  type RrhhRole,
} from './permissions'

const TIPOS: TipoAlcance[] = ['todos', 'equipo', 'propio']

const claves = (secciones: SeccionMenuRrhh[]) => secciones.flatMap(s => s.items.map(i => i.clave))
const hrefs = (secciones: SeccionMenuRrhh[]) => secciones.flatMap(s => s.items.map(i => i.href))

describe('menuDeAlcance', () => {
  // ── Lo que el colaborador reportó ver y no debía ──
  it('el alcance propio NO ve los catálogos', () => {
    expect(claves(menuDeAlcance('propio'))).not.toContain('catalogos')
  })

  it('el alcance propio NO ve altas y bajas', () => {
    expect(claves(menuDeAlcance('propio'))).not.toContain('procesos')
  })

  it('el alcance propio NO ve la lista de colaboradores', () => {
    expect(claves(menuDeAlcance('propio'))).not.toContain('colaboradores')
  })

  it('el alcance propio ve su propio expediente en lugar de la lista', () => {
    const items = menuDeAlcance('propio').flatMap(s => s.items)
    const mio = items.find(i => i.clave === 'mi-expediente')
    expect(mio).toBeDefined()
    expect(mio!.label).toBe('Mi expediente')
    expect(mio!.href).toBe('/portales/rrhh/mi-expediente')
  })

  // ── Lo que sí necesita ──
  it('el alcance propio conserva inicio, organigrama, calendario, incapacidades y desempeño', () => {
    const c = claves(menuDeAlcance('propio'))
    for (const clave of ['inicio', 'organigrama', 'mis-vacaciones', 'calendario', 'incapacidades', 'desempeno']) {
      expect(c).toContain(clave)
    }
  })

  it('el alcance propio NO ve una entrada "Solicitudes" en el menú', () => {
    // Era una pantalla entera para responder una pregunta de una línea, y se leía como una sección
    // aparte cuando decía lo mismo que "Mis vacaciones". Lo pendiente vive ahora en el tablero.
    const items = menuDeAlcance('propio').flatMap(s => s.items)
    expect(items.map(i => i.label)).not.toContain('Solicitudes')
    expect(items.map(i => i.href)).not.toContain('/portales/rrhh/vacaciones')
  })

  it('el alcance propio empieza en el tablero', () => {
    const primera = menuDeAlcance('propio')[0]!.items[0]!
    expect(primera.clave).toBe('inicio')
    expect(primera.href).toBe('/portales/rrhh/inicio')
  })

  it('los títulos del autoservicio hablan de una persona, no de un padrón', () => {
    const items = menuDeAlcance('propio').flatMap(s => s.items)
    expect(items.find(i => i.clave === 'incapacidades')!.label).toBe('Mis incapacidades')
    expect(items.find(i => i.clave === 'desempeno')!.label).toBe('Mi desempeño')
  })

  // ── Gestión ──
  it('sólo el alcance "todos" ve los catálogos', () => {
    expect(claves(menuDeAlcance('todos'))).toContain('catalogos')
    expect(claves(menuDeAlcance('equipo'))).not.toContain('catalogos')
  })

  it('la jefatura conserva su equipo: colaboradores, procesos y aprobaciones', () => {
    const c = claves(menuDeAlcance('equipo'))
    expect(c).toContain('colaboradores')
    expect(c).toContain('procesos')
    expect(c).toContain('vacaciones')
  })

  it('el menú de gestión no ofrece "Mi expediente": la lista ya incluye a quien mira', () => {
    expect(claves(menuDeAlcance('todos'))).not.toContain('mi-expediente')
    expect(claves(menuDeAlcance('equipo'))).not.toContain('mi-expediente')
  })

  it('la analítica NO aparece por defecto, en ningún alcance', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('analitica')
  })

  it('con la opción analitica, el menú de gestión la trae como PRIMERA entrada, en "Resumen"', () => {
    const menu = menuDeAlcance('todos', { analitica: true })
    expect(menu[0]!.title).toBe('Resumen')
    expect(menu[0]!.items).toEqual([
      { clave: 'analitica', label: 'Analítica', href: '/portales/rrhh/analitica' },
    ])
  })

  it('el autoservicio ignora la opción analitica: quien se alcanza solo a sí mismo nunca la ve', () => {
    expect(claves(menuDeAlcance('propio', { analitica: true }))).not.toContain('analitica')
  })

  it('los catálogos viven en /portales/rrhh/catalogos', () => {
    const item = menuDeAlcance('todos').flatMap(s => s.items).find(i => i.clave === 'catalogos')
    expect(item?.href).toBe('/portales/rrhh/catalogos')
  })

  it.each(TIPOS)('con la opción analitica, el menú de %s tampoco repite claves ni hrefs', tipo => {
    const m = menuDeAlcance(tipo, { analitica: true })
    expect(new Set(claves(m)).size).toBe(claves(m).length)
    expect(new Set(hrefs(m)).size).toBe(hrefs(m).length)
  })

  it('Pulse NO aparece por defecto, en ningún alcance', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('pulse')
  })

  it('con la opción pulse, el menú de gestión la trae en su sección "Clima"', () => {
    const clima = menuDeAlcance('equipo', { pulse: true }).find(s => s.title === 'Clima')
    expect(clima?.items).toEqual([{ clave: 'pulse', label: 'Pulse', href: '/portales/rrhh/pulse' }])
  })

  it('la opción pulse no se lleva los catálogos a otra sección', () => {
    const menu = menuDeAlcance('todos', { pulse: true })
    const expediente = menu.find(s => s.title === 'Expediente')!
    expect(expediente.items.map(i => i.clave)).toContain('catalogos')
    expect(menu.find(s => s.title === 'Clima')!.items.map(i => i.clave)).toEqual(['pulse'])
  })

  it('el auditor (alcance todos) y el colaborador (propio) no reciben la entrada Pulse', () => {
    expect(claves(menuDeAlcance('todos', { pulse: puedeVerResultadosPulse('auditor') }))).not.toContain('pulse')
    expect(claves(menuDeAlcance('propio', { pulse: puedeVerResultadosPulse('colaborador') }))).not.toContain('pulse')
    expect(claves(menuDeAlcance('equipo', { pulse: puedeVerResultadosPulse('jefatura') }))).toContain('pulse')
  })

  it('Evaluaciones NO aparece por defecto y con la opción sale en gestión, apuntando a su ruta', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('evaluaciones')
    const m = menuDeAlcance('todos', { evaluaciones: true })
    const item = m.flatMap(s => s.items).find(i => i.clave === 'evaluaciones')
    expect(item).toEqual({ clave: 'evaluaciones', label: 'Evaluaciones', href: '/portales/rrhh/evaluaciones' })
    expect(claves(menuDeAlcance('propio', { evaluaciones: true }))).not.toContain('evaluaciones')
  })

  it('con evaluaciones y pulse juntos, ni se repiten claves ni se mueven los catálogos', () => {
    const m = menuDeAlcance('todos', { evaluaciones: true, pulse: true })
    expect(new Set(claves(m)).size).toBe(claves(m).length)
    expect(m.find(s => s.title === 'Clima')!.items.map(i => i.clave)).toEqual(['pulse'])
    expect(claves(m)).toContain('catalogos')
  })

  it('la entrada Evaluaciones es solo de admin_rrhh', () => {
    const roles: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']
    for (const r of roles) {
      const visible = claves(menuDeAlcance(tipoAlcanceDeRol(r), opcionesDeRol(r))).includes('evaluaciones')
      expect(visible).toBe(r === 'admin_rrhh')
    }
  })

  it('Mis evaluaciones sale para los cinco roles con padrón, en Expediente justo después del desempeño', () => {
    const roles: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']
    for (const r of roles) {
      const m = menuDeAlcance(tipoAlcanceDeRol(r), opcionesDeRol(r))
      const item = m.flatMap(s => s.items).find(i => i.clave === 'mis-evaluaciones')
      expect(item, r).toEqual({ clave: 'mis-evaluaciones', label: 'Mis evaluaciones', href: '/portales/rrhh/mis-evaluaciones' })
      const exp = m.find(s => s.title === 'Expediente')!.items.map(i => i.clave)
      expect(exp.indexOf('mis-evaluaciones'), r).toBe(exp.indexOf('desempeno') + 1)
      expect(exp.indexOf('desempeno'), r).toBeGreaterThanOrEqual(0)
    }
  })

  it('Mis evaluaciones no mueve los catálogos ni repite claves o hrefs en ningún alcance', () => {
    for (const tipo of TIPOS) {
      const m = menuDeAlcance(tipo, { analitica: true, pulse: true, tramites: true, misTramites: true, evaluaciones: true })
      expect(new Set(claves(m)).size).toBe(claves(m).length)
      expect(new Set(hrefs(m)).size).toBe(hrefs(m).length)
      if (tipo === 'todos') expect(m.find(s => s.title === 'Expediente')!.items.map(i => i.clave)).toContain('catalogos')
    }
    expect(alcanceVe('propio', 'mis-evaluaciones')).toBe(true)
    expect(alcanceVe('equipo', 'mis-evaluaciones')).toBe(true)
  })

  it('la página de Mis evaluaciones va por requireRrhhPerms y lee solo lo propio', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/mis-evaluaciones/page.tsx', 'utf8'))
    expect(s).toMatch(/requireRrhhPerms\(\)/)
    expect(s).toMatch(/getMisEvaluaciones\(\s*email\s*\)/)
  })

  it('el layout decide Evaluaciones con la misma función que la página', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/layout.tsx', 'utf8'))
    expect(s).toMatch(/puedeEvaluaciones=\{puedeAdministrarEvaluaciones\(perms\.role\)\}/)
  })

  it('el autoservicio ignora la opción pulse: responder se llega desde Inicio', () => {
    expect(claves(menuDeAlcance('propio', { pulse: true }))).not.toContain('pulse')
  })

  it.each(TIPOS)('con las dos opciones, el menú de %s no repite claves ni hrefs', tipo => {
    const m = menuDeAlcance(tipo, { analitica: true, pulse: true })
    expect(new Set(claves(m)).size).toBe(claves(m).length)
    expect(new Set(hrefs(m)).size).toBe(hrefs(m).length)
  })

  // ── Invariantes de los tres menús ──
  it.each(TIPOS)('el menú de %s no repite claves', tipo => {
    const c = claves(menuDeAlcance(tipo))
    expect(new Set(c).size).toBe(c.length)
  })

  it.each(TIPOS)('el menú de %s no repite hrefs', tipo => {
    const h = hrefs(menuDeAlcance(tipo))
    expect(new Set(h).size).toBe(h.length)
  })

  it.each(TIPOS)('todo href del menú de %s cuelga del portal de RRHH', tipo => {
    for (const h of hrefs(menuDeAlcance(tipo))) {
      expect(h === '/portales/rrhh' || h.startsWith('/portales/rrhh/')).toBe(true)
    }
  })

  it.each(TIPOS)('ninguna sección del menú de %s queda vacía', tipo => {
    for (const s of menuDeAlcance(tipo)) expect(s.items.length).toBeGreaterThan(0)
  })

  it('no devuelve el MISMO arreglo dos veces: mutarlo no puede contaminar la próxima llamada', () => {
    // `gestion()` construye el arreglo en cada llamada justo por esto — hace `.push` del ítem de
    // catálogos sobre la última sección, y con una constante compartida ese push se acumularía.
    menuDeAlcance('todos')
    const segunda = claves(menuDeAlcance('todos'))
    expect(segunda.filter(c => c === 'catalogos')).toHaveLength(1)
    expect(claves(menuDeAlcance('equipo'))).not.toContain('catalogos')
  })
})

describe('Trámites en el menú', () => {
  it('el autoservicio trae Mis trámites justo después de Mis vacaciones', () => {
    const c = menuDeAlcance('propio').find(s => s.title === 'Tiempo')!.items.map(i => i.clave)
    expect(c.indexOf('mis-tramites')).toBe(c.indexOf('mis-vacaciones') + 1)
    expect(hrefs(menuDeAlcance('propio'))).toContain('/portales/rrhh/mis-tramites')
  })

  it('en gestión, Mis trámites lo decide puedePedirTramites: el auditor no lo ve', () => {
    expect(claves(menuDeAlcance('todos'))).not.toContain('mis-tramites')
    expect(claves(menuDeAlcance('todos', { misTramites: puedePedirTramites('auditor') }))).not.toContain('mis-tramites')
    expect(claves(menuDeAlcance('equipo', { misTramites: puedePedirTramites('jefatura') }))).toContain('mis-tramites')
    expect(claves(menuDeAlcance('todos', { misTramites: puedePedirTramites('analista_rrhh') }))).toContain('mis-tramites')
    const tiempo = menuDeAlcance('equipo', { misTramites: true }).find(s => s.title === 'Tiempo')!.items.map(i => i.clave)
    expect(tiempo.indexOf('mis-tramites')).toBe(tiempo.indexOf('mis-vacaciones') + 1)
  })

  it('la bandeja solo con puedeResolverTramites, en su sección, y nunca en el autoservicio', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('tramites')
    expect(claves(menuDeAlcance('equipo', { tramites: puedeResolverTramites('jefatura') }))).not.toContain('tramites')
    expect(claves(menuDeAlcance('todos', { tramites: puedeResolverTramites('auditor') }))).not.toContain('tramites')
    expect(claves(menuDeAlcance('propio', { tramites: puedeResolverTramites('colaborador') }))).not.toContain('tramites')
    expect(menuDeAlcance('todos', { tramites: true }).find(s => s.title === 'Atención')!.items)
      .toEqual([{ clave: 'tramites', label: 'Trámites', href: '/portales/rrhh/tramites' }])
    expect(claves(menuDeAlcance('propio', { tramites: true }))).not.toContain('tramites')
  })

  it.each(TIPOS)('con todas las opciones, el menú de %s no repite claves ni hrefs y conserva los catálogos', tipo => {
    const m = menuDeAlcance(tipo, { analitica: true, pulse: true, tramites: true, misTramites: true, firmas: true })
    expect(new Set(claves(m)).size).toBe(claves(m).length)
    expect(new Set(hrefs(m)).size).toBe(hrefs(m).length)
    if (tipo === 'todos') expect(m.find(s => s.title === 'Expediente')!.items.map(i => i.clave)).toContain('catalogos')
  })

  it('alcanceVe respeta las opciones de Trámites', () => {
    expect(alcanceVe('todos', 'tramites')).toBe(false)
    expect(alcanceVe('todos', 'tramites', { tramites: true })).toBe(true)
    expect(alcanceVe('todos', 'mis-tramites')).toBe(false)
    expect(alcanceVe('todos', 'mis-tramites', { misTramites: true })).toBe(true)
  })
})

describe('Firmas en el menú', () => {
  it('la bandeja de firmas solo con puedeGestionarFirmas, en Procesos, y nunca en el autoservicio', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('firmas')
    expect(claves(menuDeAlcance('equipo', { firmas: puedeGestionarFirmas('jefatura') }))).not.toContain('firmas')
    expect(claves(menuDeAlcance('todos', { firmas: puedeGestionarFirmas('auditor') }))).not.toContain('firmas')
    expect(claves(menuDeAlcance('propio', { firmas: true }))).not.toContain('firmas')
    const procesos = menuDeAlcance('todos', { firmas: puedeGestionarFirmas('admin_rrhh') }).find(s => s.title === 'Procesos')!
    expect(procesos.items).toEqual([
      { clave: 'procesos', label: 'Altas y bajas', href: '/portales/rrhh/procesos' },
      { clave: 'firmas', label: 'Firmas', href: '/portales/rrhh/firmas' },
    ])
  })

  it('la deciden los mismos roles que pueden escribir en RRHH: administración y analista', () => {
    expect(puedeGestionarFirmas('admin_rrhh')).toBe(true)
    expect(puedeGestionarFirmas('analista_rrhh')).toBe(true)
    for (const r of ['jefatura', 'colaborador', 'auditor'] as RrhhRole[]) expect(puedeGestionarFirmas(r)).toBe(false)
  })

  it('alcanceVe respeta la opción: la página redirige a quien no la ve', () => {
    expect(alcanceVe('todos', 'firmas')).toBe(false)
    expect(alcanceVe('todos', 'firmas', { firmas: true })).toBe(true)
  })
})

describe('Pasos de los procesos en el menú', () => {
  it('aparece solo con la opción, en Procesos tras Plantillas, y nunca en el autoservicio', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('pasos-proceso')
    expect(claves(menuDeAlcance('todos', { pasosProceso: false }))).not.toContain('pasos-proceso')
    expect(claves(menuDeAlcance('propio', { pasosProceso: true }))).not.toContain('pasos-proceso')
    const procesos = menuDeAlcance('todos', { plantillas: true, pasosProceso: true }).find(s => s.title === 'Procesos')!
    expect(procesos.items.map(i => i.clave)).toEqual(['procesos', 'plantillas', 'pasos-proceso'])
    expect(procesos.items.at(-1)).toEqual(
      { clave: 'pasos-proceso', label: 'Pasos de los procesos', href: '/portales/rrhh/plantillas-proceso' },
    )
  })

  it('alcanceVe respeta la opción', () => {
    expect(alcanceVe('todos', 'pasos-proceso')).toBe(false)
    expect(alcanceVe('todos', 'pasos-proceso', { pasosProceso: true })).toBe(true)
  })
})

describe('Plantillas en el menú', () => {
  it('aparece solo con la opción, en Procesos justo después de Firmas, y nunca en el autoservicio', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('plantillas')
    expect(claves(menuDeAlcance('todos', { plantillas: false }))).not.toContain('plantillas')
    expect(claves(menuDeAlcance('propio', { plantillas: true }))).not.toContain('plantillas')
    const procesos = menuDeAlcance('todos', { firmas: true, plantillas: true }).find(s => s.title === 'Procesos')!
    expect(procesos.items).toEqual([
      { clave: 'procesos', label: 'Altas y bajas', href: '/portales/rrhh/procesos' },
      { clave: 'firmas', label: 'Firmas', href: '/portales/rrhh/firmas' },
      { clave: 'plantillas', label: 'Plantillas', href: '/portales/rrhh/plantillas' },
    ])
  })

  it('un gestor habilitado sin Firmas (jefatura de equipo) también la ve', () => {
    const procesos = menuDeAlcance('equipo', { plantillas: true }).find(s => s.title === 'Procesos')!
    expect(procesos.items.map(i => i.clave)).toEqual(['procesos', 'plantillas'])
  })

  it('alcanceVe respeta la opción', () => {
    expect(alcanceVe('todos', 'plantillas')).toBe(false)
    expect(alcanceVe('todos', 'plantillas', { plantillas: true })).toBe(true)
  })
})

describe('Casos en el menú', () => {
  it.each(TIPOS)('el menú de %s trae Casos en Confidencial, al final', tipo => {
    const m = menuDeAlcance(tipo, { analitica: true, pulse: true, tramites: true, misTramites: true })
    expect(m.at(-1)).toEqual({ title: 'Confidencial', items: [{ clave: 'casos', label: 'Casos', href: '/portales/rrhh/casos' }] })
  })

  it('la entrada Casos es la misma sin importar el rol: estar en el menú no dice nada', () => {
    for (const r of ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor'] as RrhhRole[]) expect(menuDeAlcance(tipoAlcanceDeRol(r), opcionesDeRol(r)).at(-1)).toEqual(menuDeAlcance('propio').at(-1))
  })
})

describe('alcanceVe', () => {
  it('coincide exactamente con el menú, para los tres alcances', () => {
    for (const tipo of TIPOS) {
      for (const clave of claves(menuDeAlcance(tipo))) expect(alcanceVe(tipo, clave)).toBe(true)
    }
    expect(alcanceVe('propio', 'catalogos')).toBe(false)
    expect(alcanceVe('propio', 'procesos')).toBe(false)
    expect(alcanceVe('equipo', 'catalogos')).toBe(false)
  })

  it('alcanceVe respeta la opción analitica', () => {
    expect(alcanceVe('todos', 'analitica')).toBe(false)
    expect(alcanceVe('todos', 'analitica', { analitica: true })).toBe(true)
    expect(alcanceVe('propio', 'analitica', { analitica: true })).toBe(false)
  })

  it('alcanceVe respeta la opción pulse', () => {
    expect(alcanceVe('equipo', 'pulse')).toBe(false)
    expect(alcanceVe('equipo', 'pulse', { pulse: true })).toBe(true)
    expect(alcanceVe('propio', 'pulse', { pulse: true })).toBe(false)
  })

  it('una clave que no existe es false, no undefined', () => {
    expect(alcanceVe('todos', 'planilla')).toBe(false)
  })
})

// ── Tests estructurales: el menú esconde, el guard protege ─────────────────────
//
// Esconder un enlace no es una barrera. Estas pruebas fijan que las dos pantallas administrativas
// además RECHACEN al alcance que no las ve, para que escribir la URL a mano no alcance.

const sinComentarios = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('el colaborador sigue teniendo por dónde pedir vacaciones', () => {
  // /vacaciones salió del menú, y el formulario para solicitar vive SÓLO ahí. Sin un camino, el
  // colaborador se quedaría sin poder pedir — que es peor que el menú de más que se quitó. Las dos
  // pantallas que se lo dan quedan fijadas acá.
  it('el Inicio enlaza al formulario guiado, no a la bandeja de la jefatura', () => {
    const s = sinComentarios(readFileSync('components/rrhh/acciones-inicio.tsx', 'utf8'))
    expect(s).toContain('/portales/rrhh/mis-vacaciones/nueva"')
    expect(s).not.toContain('/portales/rrhh/vacaciones"')
  })

  it('la entrada de autoservicio se llama "Vacaciones y Permisos" con la misma ruta', () => {
    const items = menuDeAlcance('propio').flatMap(s => s.items)
    const e = items.find(i => i.clave === 'mis-vacaciones')
    expect(e).toMatchObject({ label: 'Vacaciones y Permisos', href: '/portales/rrhh/mis-vacaciones' })
  })

  it('la entrada del menú de gestión también se llama "Vacaciones y Permisos"', () => {
    const items = menuDeAlcance('todos').flatMap(s => s.items)
    const e = items.find(i => i.clave === 'mis-vacaciones')
    expect(e).toMatchObject({ label: 'Vacaciones y Permisos', href: '/portales/rrhh/mis-vacaciones' })
  })

  it('la pantalla titula "Vacaciones y Permisos" en sus dos encabezados', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/mis-vacaciones/page.tsx', 'utf8'))
    expect(s.split('>Vacaciones y Permisos</h1>').length - 1).toBe(2)
    expect(s).not.toContain('>Mis vacaciones</h1>')
  })

  it('"Mis vacaciones" enlaza al formulario guiado', () => {
    const s = sinComentarios(readFileSync('components/rrhh/mis-vacaciones-view.tsx', 'utf8'))
    expect(s).toContain('/portales/rrhh/mis-vacaciones/nueva"')
  })

  it('la raíz del portal manda a cada rol a su primera pantalla con destinoDePortada', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/page.tsx', 'utf8'))
    expect(s).toContain('redirect(')
    expect(s).toMatch(/redirect\(\s*destinoDePortada\(\s*perms\.role\s*,\s*alcance\.tipo\s*\)\s*\)/)
  })
})

describe('las rutas administrativas se defienden solas', () => {
  it('la página de Catálogos redirige a quien no tiene alcance "todos"', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/catalogos/page.tsx', 'utf8'))
    expect(s).toContain('redirect')
    expect(s).toMatch(/alcanceVe\(\s*alcance\.tipo\s*,\s*'catalogos'\s*\)/)
  })

  it('la página de analítica redirige a quien no puede verla, con puedeVerAnalitica', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/analitica/page.tsx', 'utf8'))
    expect(s).toContain('redirect(')
    expect(s).toMatch(/if\s*\(\s*!puedeVerAnalitica\(\s*perms\.role\s*\)\s*\)\s*redirect\(\s*destinoDePortada\(\s*perms\.role\s*,\s*alcance\.tipo\s*\)\s*\)/)
  })

  it('la página del Pulse redirige a quien no ve resultados, con puedeVerResultadosPulse', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/pulse/page.tsx', 'utf8'))
    expect(s).toContain('redirect(')
    expect(s).toMatch(/if\s*\(\s*!puedeVerResultadosPulse\(\s*perms\.role\s*\)\s*\)\s*redirect\(\s*destinoDePortada\(\s*perms\.role\s*,\s*alcance\.tipo\s*\)\s*\)/)
  })

  it('la página del Pulse no lee nada antes del guard: colaborador y auditor no reciben datos', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/pulse/page.tsx', 'utf8'))
    const guard = s.search(/if\s*\(\s*!puedeVerResultadosPulse/)
    expect(guard).toBeGreaterThan(-1)
    for (const lectura of [/getRondas\(/, /getContactos\(/, /getRondasPendientes\(/, /getDepartamentos\(/, /getPreguntasCatalogo\(/, /miColaboradorId\(/]) {
      const i = s.search(lectura)
      expect(i, String(lectura)).toBeGreaterThan(guard)
    }
  })

  it('Mis trámites redirige a quien no pide trámites, con puedePedirTramites, antes de leer nada', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/mis-tramites/page.tsx', 'utf8'))
    expect(s).toMatch(/if\s*\(\s*!puedePedirTramites\(\s*perms\.role\s*\)\s*\)\s*redirect\(\s*destinoDePortada\(\s*perms\.role\s*,\s*alcance\.tipo\s*\)\s*\)/)
    const guard = s.search(/if\s*\(\s*!puedePedirTramites/)
    for (const lectura of [/miColaboradorId\(/, /getMisTramitesParaPantalla\(/, /fechaEnHonduras\(/]) {
      expect(s.search(lectura), String(lectura)).toBeGreaterThan(guard)
    }
  })

  it('el destino del auditor sin Mis trámites no es Mis trámites: no hay bucle de redirecciones', () => {
    for (const role of ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor'] as const) {
      if (puedePedirTramites(role)) continue
      const destino = destinoDePortada(role, tipoAlcanceDeRol(role))
      expect(destino).not.toBe('/portales/rrhh/mis-tramites')
      expect(destino.startsWith('/portales/rrhh/')).toBe(true)
    }
    expect(puedePedirTramites('auditor')).toBe(false)
  })

  it('el layout decide la entrada Pulse con la misma función que la página', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/layout.tsx', 'utf8'))
    expect(s).toMatch(/puedePulse=\{puedeVerResultadosPulse\(perms\.role\)\}/)
    const barra = sinComentarios(readFileSync('components/rrhh/sidebar.tsx', 'utf8'))
    expect(barra).toMatch(/(?:menuDeAlcance|organizarMenu)\(alcance,\s*\{\s*analitica:\s*puedeAnalitica,\s*pulse:\s*puedePulse,\s*tramites:\s*puedeTramites,\s*misTramites:\s*puedeMisTramites,\s*evaluaciones:\s*puedeEvaluaciones,\s*firmas:\s*puedeFirmas,\s*plantillas:\s*puedePlantillas,\s*pasosProceso:\s*puedePasosProceso\s*\}\)/)
    expect(s).toMatch(/puedeFirmas=\{puedeGestionarFirmas\(perms\.role\)\}/)
    expect(s).toMatch(/puedePlantillas=\{puedePlantillas\}/)
    expect(s).toMatch(/puedePasosProceso=\{perms\.canEdit\}/)
    expect(s).toMatch(/puedeTramites=\{puedeResolverTramites\(perms\.role\)\}/)
    expect(s).toMatch(/puedeMisTramites=\{puedePedirTramites\(perms\.role\)\}/)
  })

  it('la ruta de Catálogos existe y la raíz ya no es el catálogo', () => {
    const raiz = sinComentarios(readFileSync('app/portales/rrhh/page.tsx', 'utf8'))
    expect(raiz).not.toContain('CatalogosView')
    const cat = sinComentarios(readFileSync('app/portales/rrhh/catalogos/page.tsx', 'utf8'))
    expect(cat).toContain('CatalogosView')
  })

  it('altas y bajas redirige a quien no las ve en su menú', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/procesos/page.tsx', 'utf8'))
    expect(s).toContain('redirect')
    expect(s).toMatch(/alcanceVe\(\s*alcance\.tipo\s*,\s*'procesos'\s*\)/)
  })
})

describe('opcionesDeRol', () => {
  it('opcionesDeRol dice lo mismo que el layout para cada rol', () => {
    const roles: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']
    for (const r of roles) {
      expect(opcionesDeRol(r)).toEqual({
        analitica: puedeVerAnalitica(r),
        pulse: puedeVerResultadosPulse(r),
        tramites: puedeResolverTramites(r),
        misTramites: puedePedirTramites(r),
        evaluaciones: puedeAdministrarEvaluaciones(r),
        firmas: puedeGestionarFirmas(r),
      })
    }
  })
})
