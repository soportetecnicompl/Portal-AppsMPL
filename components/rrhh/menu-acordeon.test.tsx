// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Users, type LucideIcon } from 'lucide-react'
import { MenuAcordeonRrhh, InterruptorEspacio } from './menu-acordeon'
import { organizarMenu, type Espacio } from '@/lib/rrhh/menu-espacios'

/**
 * El menú de dos espacios con acordeón. Se prueba con DOM: lo que importa es lo observable (qué
 * grupo está abierto, que el interruptor cambie de espacio y recuerde la elección, que contraído
 * cada enlace conserve su nombre).
 */
let rutaActual = '/portales/rrhh/vacaciones'
vi.mock('next/navigation', () => ({ usePathname: () => rutaActual }))

const COMPLETAS = {
  analitica: true, pulse: true, tramites: true, misTramites: true,
  evaluaciones: true, firmas: true, plantillas: true, pasosProceso: true,
}
const ICONOS: Record<string, LucideIcon> = new Proxy({}, { get: () => Users }) as Record<string, LucideIcon>
const HOME_ADMIN = '/portales/rrhh/analitica'

function cookie(nombre: string): string | null {
  const par = document.cookie.split('; ').find(c => c.startsWith(`${nombre}=`))
  return par ? par.split('=')[1]! : null
}

function montar(opts: { espacio?: Espacio; alcance?: 'propio' | 'equipo' | 'todos'; colapsado?: boolean; onElegir?: (e: Espacio) => void } = {}) {
  const menu = organizarMenu(opts.alcance ?? 'todos', COMPLETAS)
  return render(
    <MenuAcordeonRrhh
      menu={menu}
      iconos={ICONOS}
      espacio={opts.espacio ?? 'administrar'}
      onElegirEspacio={opts.onElegir ?? (() => {})}
      homeAdministrar={HOME_ADMIN}
      colapsadoInicial={opts.colapsado ?? false}
    />,
  )
}

beforeEach(() => {
  rutaActual = '/portales/rrhh/vacaciones'
  document.cookie = 'mpl_rrhh_espacio=; max-age=0; path=/'
  document.cookie = 'mpl_sidebar=; max-age=0; path=/'
})

describe('interruptor de espacio', () => {
  it('no existe para quien no tiene Administrar', () => {
    montar({ alcance: 'propio', espacio: 'mi-espacio' })
    expect(screen.queryByRole('link', { name: 'Administrar' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Mi espacio' })).toBeNull()
  })

  it('marca el espacio actual y enlaza a la portada de cada uno', () => {
    montar({ espacio: 'administrar' })
    expect(screen.getByRole('link', { name: 'Administrar' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('link', { name: 'Administrar' }).getAttribute('href')).toBe(HOME_ADMIN)
    expect(screen.getByRole('link', { name: 'Mi espacio' }).getAttribute('href')).toBe('/portales/rrhh/inicio')
  })

  it('al elegir un espacio lo recuerda en la cookie y avisa', async () => {
    const onElegir = vi.fn()
    montar({ espacio: 'mi-espacio', onElegir })
    await userEvent.click(screen.getByRole('link', { name: 'Administrar' }))
    expect(cookie('mpl_rrhh_espacio')).toBe('administrar')
    expect(onElegir).toHaveBeenCalledWith('administrar')
  })

  it('InterruptorEspacio se puede usar suelto (el panel del celular)', () => {
    render(<InterruptorEspacio espacio="mi-espacio" homeAdministrar={HOME_ADMIN} onElegir={() => {}} />)
    expect(screen.getByRole('link', { name: 'Administrar' })).toBeTruthy()
  })

  it('el segundo espacio puede llamarse distinto (la jefatura ve «Mi equipo»)', () => {
    render(<InterruptorEspacio espacio="administrar" homeAdministrar={HOME_ADMIN} onElegir={() => {}} textoAdministrar="Mi equipo" />)
    expect(screen.getByRole('link', { name: 'Mi equipo' }).getAttribute('href')).toBe(HOME_ADMIN)
    expect(screen.queryByRole('link', { name: 'Administrar' })).toBeNull()
  })
})

describe('acordeón', () => {
  it('abre solo el grupo de la ruta actual', () => {
    montar()
    expect(screen.getByRole('button', { name: 'Ausencias' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Personas' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('link', { name: 'Solicitudes' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Colaboradores' })).toBeNull()
  })

  it('abrir un grupo cierra el que estaba abierto', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Documentos' }))
    expect(screen.getByRole('button', { name: 'Documentos' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Ausencias' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Solicitudes' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Firmas' })).toBeTruthy()
  })

  it('un clic en el grupo abierto lo cierra', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Ausencias' }))
    expect(screen.getByRole('button', { name: 'Ausencias' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('Por atender es un enlace directo, no un botón de acordeón', () => {
    montar()
    const enlace = screen.getByRole('link', { name: 'Por atender' })
    expect(enlace.getAttribute('href')).toBe('/portales/rrhh/pendientes')
    expect(screen.queryByRole('button', { name: 'Por atender' })).toBeNull()
  })

  it('Inicio es un enlace directo en Mi espacio', () => {
    rutaActual = '/portales/rrhh/inicio'
    montar({ espacio: 'mi-espacio' })
    const enlace = screen.getByRole('link', { name: 'Inicio' })
    expect(enlace.getAttribute('href')).toBe('/portales/rrhh/inicio')
    expect(enlace.getAttribute('aria-current')).toBe('page')
  })

  it('marca UNA sola entrada como página actual: el calendario no marca Solicitudes', () => {
    rutaActual = '/portales/rrhh/vacaciones/calendario'
    montar()
    const actuales = screen.getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page')
    expect(actuales.map(a => a.textContent)).toEqual(['Calendario'])
  })

  it('una ruta sin grupo no abre ninguno', () => {
    rutaActual = '/portales/rrhh/algo-que-no-existe'
    montar()
    for (const b of screen.getAllByRole('button').filter(b => b.hasAttribute('aria-expanded'))) {
      if (b.getAttribute('aria-label') === 'Contraer el menú') continue
      expect(b.getAttribute('aria-expanded')).toBe('false')
    }
  })
})

describe('contraído a iconos', () => {
  it('no muestra los títulos y cada enlace conserva su nombre accesible', () => {
    montar({ colapsado: true })
    expect(screen.queryByText('Por atender')).toBeNull()
    const enlace = screen.getByRole('link', { name: 'Solicitudes' })
    expect(enlace.getAttribute('title')).toBe('Solicitudes')
    expect(screen.getByRole('button', { name: 'Expandir el menú' })).toBeTruthy()
  })

  it('expandir y contraer recuerda la preferencia en la cookie del menú', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Contraer el menú' }))
    expect(cookie('mpl_sidebar')).toBe('1')
    expect(within(screen.getByRole('complementary')).getByRole('button', { name: 'Expandir el menú' })).toBeTruthy()
  })
})

describe('pie', () => {
  it('conserva la vuelta al portal', () => {
    montar()
    expect(screen.getByRole('link', { name: 'Volver al portal' }).getAttribute('href')).toBe('/portales')
  })
})
