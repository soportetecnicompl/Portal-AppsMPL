import { describe, it, expect } from 'vitest'
import { menuDeAlcance, type OpcionesMenu } from './menu'
import {
  espacioActivo, grupoActivo, hermanasDelGrupo, nombreEspacioAdministrar, organizarMenu, valorDeEspacio,
  type GrupoMenuRrhh, type MenuOrganizado,
} from './menu-espacios'
import type { TipoAlcance } from './alcance'

const COMPLETAS: OpcionesMenu = {
  analitica: true, pulse: true, tramites: true, misTramites: true,
  evaluaciones: true, firmas: true, plantillas: true, pasosProceso: true,
}
const ALCANCES: TipoAlcance[] = ['propio', 'equipo', 'todos']

const entradas = (gs: GrupoMenuRrhh[] | null) => (gs ?? []).flatMap(g => g.items)
const claves = (gs: GrupoMenuRrhh[] | null) => entradas(gs).map(i => i.clave)
const ids = (gs: GrupoMenuRrhh[] | null) => (gs ?? []).map(g => g.id)

describe('organizarMenu', () => {
  it('el alcance propio no recibe Administrar', () => {
    expect(organizarMenu('propio').administrar).toBeNull()
  })

  it('Mi espacio de un colaborador tiene cinco grupos y los nombres nuevos', () => {
    const m = organizarMenu('propio')
    expect(ids(m.miEspacio)).toEqual(['inicio', 'ausencias', 'expediente', 'empresa', 'ayuda'])
    const por = Object.fromEntries(entradas(m.miEspacio).map(i => [i.clave, i.label]))
    expect(por['mis-vacaciones']).toBe('Vacaciones y permisos')
    expect(por['casos']).toBe('Casos confidenciales')
    expect(por['mi-expediente']).toBe('Mis datos')
  })

  it('Inicio y Por atender son enlaces directos, sin entradas dentro', () => {
    const m = organizarMenu('todos', COMPLETAS)
    const inicio = m.miEspacio.find(g => g.id === 'inicio')!
    const porAtender = m.administrar!.find(g => g.id === 'por-atender')!
    expect(inicio.href).toBe('/portales/rrhh/inicio')
    expect(inicio.items).toEqual([])
    expect(porAtender.href).toBe('/portales/rrhh/pendientes')
    expect(porAtender.items).toEqual([])
  })

  it('la jefatura ve Administrar con sus colaboradores y sin catálogos', () => {
    const c = claves(organizarMenu('equipo').administrar)
    expect(c).toContain('colaboradores')
    expect(c).not.toContain('catalogos')
  })

  it('con todas las opciones, cada entrada de gestión cae en su grupo', () => {
    const adm = organizarMenu('todos', COMPLETAS).administrar!
    const grupoDe = (clave: string) => adm.find(g => g.items.some(i => i.clave === clave))?.id
    expect(grupoDe('evaluaciones')).toBe('desempeno')
    expect(grupoDe('pulse')).toBe('desempeno')
    expect(grupoDe('firmas')).toBe('documentos')
    expect(grupoDe('plantillas')).toBe('documentos')
    expect(grupoDe('analitica')).toBe('config')
    expect(grupoDe('pasos-proceso')).toBe('config')
    expect(grupoDe('catalogos')).toBe('config')
    expect(grupoDe('tramites')).toBe('personas')
    expect(adm.flatMap(g => g.items).find(i => i.clave === 'evaluaciones')!.label).toBe('Evaluaciones 360')
    expect(adm.flatMap(g => g.items).find(i => i.clave === 'pulse')!.label).toBe('Clima (Pulse)')
    expect(adm.flatMap(g => g.items).find(i => i.clave === 'vacaciones')!.label).toBe('Solicitudes')
  })

  it('Mis trámites no entra a Mi espacio de quien no puede pedir trámites', () => {
    expect(claves(organizarMenu('todos', { ...COMPLETAS, misTramites: false }).miEspacio)).not.toContain('mis-tramites')
    expect(claves(organizarMenu('todos', COMPLETAS).miEspacio)).toContain('mis-tramites')
  })

  it('un grupo sin entradas no se muestra', () => {
    const adm = organizarMenu('equipo').administrar!
    expect(adm.every(g => g.href !== undefined || g.items.length > 0)).toBe(true)
  })

  it('toda entrada que decide menuDeAlcance aparece en el menú nuevo y ninguna cae en el respaldo', () => {
    for (const alcance of ALCANCES) {
      for (const opciones of [{}, COMPLETAS]) {
        const m = organizarMenu(alcance, opciones)
        const nuevas = new Set([...claves(m.miEspacio), ...claves(m.administrar)])
        const viejas = menuDeAlcance(alcance, opciones).flatMap(s => s.items.map(i => i.clave))
        // `inicio` ya no es una entrada: es el enlace directo del grupo del mismo nombre.
        for (const clave of viejas.filter(c => c !== 'inicio')) expect(nuevas, `${alcance}/${clave}`).toContain(clave)
        if (viejas.includes('inicio')) expect(m.miEspacio.some(g => g.id === 'inicio')).toBe(true)
        const enConfig = (m.administrar ?? []).find(g => g.id === 'config')?.items.map(i => i.clave) ?? []
        for (const clave of enConfig) expect(['catalogos', 'analitica', 'pasos-proceso'], `${alcance}/${clave}`).toContain(clave)
      }
    }
  })

  it('no repite un nombre con distinto destino en el menú de una persona', () => {
    for (const alcance of ALCANCES) {
      const m = organizarMenu(alcance, COMPLETAS)
      const vistos = new Map<string, string>()
      for (const i of [...entradas(m.miEspacio), ...entradas(m.administrar)]) {
        const antes = vistos.get(i.label)
        if (antes !== undefined) expect(i.href, `${alcance}: «${i.label}»`).toBe(antes)
        vistos.set(i.label, i.href)
      }
    }
  })

  it('no devuelve la misma referencia dos veces: mutar no contamina la próxima llamada', () => {
    const a = organizarMenu('todos', COMPLETAS)
    a.miEspacio[0]!.title = 'MUTADO'
    expect(organizarMenu('todos', COMPLETAS).miEspacio[0]!.title).not.toBe('MUTADO')
  })
})

describe('espacioActivo', () => {
  const m: MenuOrganizado = organizarMenu('todos', COMPLETAS)
  const R = '/portales/rrhh'

  it('una ruta que solo está en Administrar manda sobre la preferencia', () => {
    expect(espacioActivo(`${R}/colaboradores`, m, 'mi-espacio')).toBe('administrar')
    expect(espacioActivo(`${R}/colaboradores/abc`, m, 'mi-espacio')).toBe('administrar')
  })

  it('una ruta que solo está en Mi espacio manda sobre la preferencia', () => {
    expect(espacioActivo(`${R}/mis-vacaciones`, m, 'administrar')).toBe('mi-espacio')
  })

  it('una ruta compartida o desconocida respeta la preferencia', () => {
    expect(espacioActivo(`${R}/incapacidades`, m, 'administrar')).toBe('administrar')
    expect(espacioActivo(`${R}/incapacidades`, m, 'mi-espacio')).toBe('mi-espacio')
    expect(espacioActivo(`${R}/algo-que-no-existe`, m, 'administrar')).toBe('administrar')
  })

  it('sin Administrar siempre es Mi espacio', () => {
    expect(espacioActivo(`${R}/colaboradores`, organizarMenu('propio'), 'administrar')).toBe('mi-espacio')
  })
})

describe('grupoActivo', () => {
  const adm = organizarMenu('todos', COMPLETAS).administrar!

  it('gana el href más largo: el calendario no marca «Solicitudes»', () => {
    expect(grupoActivo('/portales/rrhh/vacaciones/calendario', adm)).toBe('a-ausencias')
    expect(grupoActivo('/portales/rrhh/vacaciones', adm)).toBe('a-ausencias')
  })

  it('una subruta cuenta como la entrada', () => {
    expect(grupoActivo('/portales/rrhh/colaboradores/abc', adm)).toBe('personas')
  })

  it('un enlace directo también puede ser el grupo activo', () => {
    expect(grupoActivo('/portales/rrhh/pendientes', adm)).toBe('por-atender')
  })

  it('una ruta sin grupo no marca ninguno', () => {
    expect(grupoActivo('/portales/rrhh/algo-que-no-existe', adm)).toBeNull()
  })
})

describe('valorDeEspacio', () => {
  it('solo "administrar" es administrar; cualquier otra cosa es Mi espacio', () => {
    expect(valorDeEspacio('administrar')).toBe('administrar')
    expect(valorDeEspacio('mi-espacio')).toBe('mi-espacio')
    expect(valorDeEspacio(undefined)).toBe('mi-espacio')
    expect(valorDeEspacio('<script>')).toBe('mi-espacio')
  })
})

describe('nombreEspacioAdministrar', () => {
  it('la jefatura ve «Mi equipo»; quien administra todo, «Administrar»', () => {
    expect(nombreEspacioAdministrar('equipo')).toBe('Mi equipo')
    expect(nombreEspacioAdministrar('todos')).toBe('Administrar')
    expect(nombreEspacioAdministrar('propio')).toBe('Administrar')
  })
})

describe('hermanasDelGrupo', () => {
  const admin = organizarMenu('todos', COMPLETAS)
  const R = '/portales/rrhh'

  it('en una pantalla de «Desempeño y clima» ofrece las tres hermanas y marca la actual', () => {
    const f = hermanasDelGrupo(`${R}/evaluaciones`, admin, 'administrar')
    expect(f?.titulo).toBe('Desempeño y clima')
    // El orden es el del menú: la franja no inventa uno.
    expect(f?.items.map(i => i.label).sort()).toEqual(['Clima (Pulse)', 'Desempeño', 'Evaluaciones 360'])
    expect(f?.items.filter(i => i.activo).map(i => i.label)).toEqual(['Evaluaciones 360'])
  })

  it('una subruta marca la entrada de su pantalla (la ficha, en Colaboradores)', () => {
    const f = hermanasDelGrupo(`${R}/colaboradores/abc`, admin, 'administrar')
    expect(f?.titulo).toBe('Personas')
    expect(f?.items.find(i => i.activo)?.label).toBe('Colaboradores')
  })

  it('un grupo de una sola entrada no tiene franja', () => {
    expect(hermanasDelGrupo(`${R}/procesos`, admin, 'administrar')).toBeNull()
  })

  it('los enlaces directos y las rutas ajenas al menú no tienen franja', () => {
    expect(hermanasDelGrupo(`${R}/pendientes`, admin, 'administrar')).toBeNull()
    expect(hermanasDelGrupo(`${R}/inicio`, admin, 'administrar')).toBeNull()
    expect(hermanasDelGrupo('/otra/ruta', admin, 'administrar')).toBeNull()
  })

  it('solo ofrece lo que el menú de esa persona tiene: sin permiso de Pulse no hay Clima', () => {
    const sinPulse = organizarMenu('todos', { ...COMPLETAS, pulse: false })
    const f = hermanasDelGrupo(`${R}/desempeno`, sinPulse, 'administrar')
    expect(f?.items.map(i => i.label)).not.toContain('Clima (Pulse)')
  })

  it('una ruta que está en los dos espacios usa el espacio preferido', () => {
    expect(hermanasDelGrupo(`${R}/desempeno`, admin, 'administrar')?.titulo).toBe('Desempeño y clima')
    expect(hermanasDelGrupo(`${R}/desempeno`, admin, 'mi-espacio')?.titulo).toBe('Mi expediente')
  })

  it('un colaborador ve las hermanas de Mi espacio', () => {
    const f = hermanasDelGrupo(`${R}/mis-vacaciones`, organizarMenu('propio', COMPLETAS), 'mi-espacio')
    expect(f?.titulo).toBe('Mis ausencias')
    expect(f?.items.length).toBeGreaterThanOrEqual(2)
  })
})
