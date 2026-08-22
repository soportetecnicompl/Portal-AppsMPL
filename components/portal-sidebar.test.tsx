// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Home, Users } from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from './portal-sidebar'

/**
 * El menú lateral compartido.
 *
 * Se prueba con DOM y no con greps porque lo que importa acá es comportamiento observable: que el
 * enlace de vuelta exista, que contraer deje los enlaces con nombre accesible, que la preferencia
 * se recuerde, y que un `localStorage` que LANZA no tumbe el portal.
 *
 * `usePathname` se simula: es el único hook de Next del que depende el componente, y de él sale
 * cuál enlace queda marcado como activo.
 */
let rutaActual = '/portales/rrhh/colaboradores'
vi.mock('next/navigation', () => ({ usePathname: () => rutaActual }))

/** Lee la cookie como la leería el servidor, para comprobar qué escribió el botón. */
function cookieDelMenu(): string | null {
  const par = document.cookie.split('; ').find(c => c.startsWith('mpl_sidebar='))
  return par ? par.split('=')[1] : null
}

const SECCIONES: SeccionMenu[] = [
  {
    title: 'Personas',
    items: [
      { label: 'Colaboradores', href: '/portales/rrhh/colaboradores', icon: Users },
      { label: 'Catálogos', href: '/portales/rrhh', icon: Home },
    ],
  },
  {
    title: 'Tiempo',
    items: [
      { label: 'Vacaciones', href: '/portales/rrhh/vacaciones', icon: Home },
      { label: 'Calendario', href: '/portales/rrhh/vacaciones/calendario', icon: Home },
    ],
  },
]

function montar(colapsadoInicial = false) {
  return render(
    <PortalSidebar
      titulo="Recursos Humanos"
      secciones={SECCIONES}
      raiz="/portales/rrhh"
      colapsadoInicial={colapsadoInicial}
    />,
  )
}

beforeEach(() => {
  rutaActual = '/portales/rrhh/colaboradores'
  document.cookie = 'mpl_sidebar=; path=/; max-age=0'
  vi.restoreAllMocks()
})

describe('la vuelta al catálogo de portales', () => {
  /**
   * ES el motivo por el que existe este componente. RRHH tenía nueve enlaces en una barra
   * horizontal y ninguna forma de salir: quien entraba se quedaba adentro.
   */
  it('siempre hay un enlace a /portales', () => {
    montar()
    expect(screen.getByRole('link', { name: /volver al portal/i })).toHaveAttribute('href', '/portales')
  })

  it('y sigue estando cuando el menú está contraído', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: /contraer el menú/i }))

    // Contraído el texto no se pinta, así que el nombre accesible tiene que venir de otra parte.
    //
    // Lo que esta prueba NO aísla: el componente pone `aria-label` Y `title`, y cualquiera de los
    // dos alcanza para nombrar el enlace — quitar uno solo no la hace fallar (comprobado). Se dejan
    // los dos a propósito: `title` da además el tooltip del navegador, y el nombre accesible
    // apoyado sólo en `title` es el último recurso de la especificación, no la vía correcta.
    expect(screen.getByRole('link', { name: 'Volver al portal' })).toHaveAttribute('href', '/portales')
  })
})

describe('contraer y expandir', () => {
  it('arranca expandido, con los nombres de las secciones a la vista', () => {
    montar()
    expect(screen.getByRole('button', { name: /contraer el menú/i })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Personas')).toBeInTheDocument()
    expect(screen.getByText('Tiempo')).toBeInTheDocument()
  })

  it('al contraer desaparecen los títulos de sección, no se encogen', () => {
    // Un rótulo de tres letras cortado ocupa el alto de una fila y no dice nada.
    const usuario = userEvent.setup()
    montar()
    return usuario.click(screen.getByRole('button', { name: /contraer el menú/i })).then(() => {
      expect(screen.queryByText('Personas')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /expandir el menú/i })).toHaveAttribute('aria-expanded', 'false')
    })
  })

  it('contraído los enlaces siguen teniendo nombre accesible', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: /contraer el menú/i }))

    for (const label of ['Colaboradores', 'Vacaciones', 'Calendario', 'Catálogos']) {
      expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
    }
  })

  it('expandir vuelve a mostrar el texto', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: /contraer el menú/i }))
    await usuario.click(screen.getByRole('button', { name: /expandir el menú/i }))
    expect(screen.getByText('Personas')).toBeInTheDocument()
  })
})

describe('la preferencia se recuerda en una cookie', () => {
  /**
   * La cookie es lo que quita el parpadeo: viaja en la petición, así que el servidor ya sabe si el
   * menú va contraído y lo renderiza así. Con `localStorage` no podía saberlo, y el menú aparecía
   * expandido y se corregía después de montar.
   */
  it('contraer la escribe con path=/ para que valga en los dos portales', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: /contraer el menú/i }))
    expect(cookieDelMenu()).toBe('1')
  })

  it('expandir la escribe también: la preferencia va en las dos direcciones', async () => {
    const usuario = userEvent.setup()
    montar(true)
    await usuario.click(screen.getByRole('button', { name: /expandir el menú/i }))
    expect(cookieDelMenu()).toBe('0')
  })

  /**
   * El primer render obedece a la prop, no a un efecto. Es la propiedad entera del arreglo: si esto
   * dependiera de un `useEffect`, volvería el parpadeo — el servidor renderizaría una cosa y el
   * cliente otra en el frame siguiente.
   */
  it('arranca contraído cuando el servidor lo dice, sin pasar por expandido', () => {
    montar(true)
    expect(screen.getByRole('button', { name: /expandir el menú/i })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Personas')).not.toBeInTheDocument()
  })

  it('y expandido cuando el servidor dice que no', () => {
    montar(false)
    expect(screen.getByRole('button', { name: /contraer el menú/i })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Personas')).toBeInTheDocument()
  })

  /**
   * El componente NO lee `localStorage`. Se comprueba de frente porque el arreglo del parpadeo
   * consiste precisamente en eso: si alguien volviera a leerlo, el parpadeo volvería con él y nada
   * más dejaría de funcionar — o sea, no se notaría en ninguna otra prueba.
   */
  it('no toca localStorage', () => {
    const leer = vi.spyOn(Storage.prototype, 'getItem')
    const escribir = vi.spyOn(Storage.prototype, 'setItem')
    montar(true)
    expect(leer).not.toHaveBeenCalled()
    expect(escribir).not.toHaveBeenCalled()
  })
})

describe('cuál enlace queda marcado como activo', () => {
  it('el de la ruta actual', () => {
    montar()
    expect(screen.getByRole('link', { name: /colaboradores/i })).toHaveAttribute('aria-current', 'page')
  })

  /**
   * 'Catálogos' apunta a la raíz del portal, y una raíz es prefijo de TODAS sus subrutas. Con
   * `startsWith` a secas quedarían dos ítems marcados a la vez en cada pantalla — y el usuario
   * dejaría de creerle al resaltado.
   */
  it('la raíz del portal NO se marca activa en una subruta', () => {
    montar()
    expect(screen.getByRole('link', { name: /catálogos/i })).not.toHaveAttribute('aria-current')
  })

  it('la raíz sí se marca cuando la ruta es exactamente ella', () => {
    rutaActual = '/portales/rrhh'
    montar()
    expect(screen.getByRole('link', { name: /catálogos/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /colaboradores/i })).not.toHaveAttribute('aria-current')
  })

  it('una subruta marca a su sección padre', () => {
    rutaActual = '/portales/rrhh/colaboradores/11111111-1111-1111-1111-111111111111'
    montar()
    expect(screen.getByRole('link', { name: /colaboradores/i })).toHaveAttribute('aria-current', 'page')
  })

  it('no marca una hermana más específica que no corresponde', () => {
    rutaActual = '/portales/rrhh/vacaciones'
    montar()
    expect(screen.getByRole('link', { name: /^vacaciones$/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /calendario/i })).not.toHaveAttribute('aria-current')
  })

  /**
   * El caso al revés, y el que hizo fallar la prueba de abajo cuando el activo se resolvía por
   * prefijo: '/vacaciones' es prefijo de '/vacaciones/calendario', así que en el calendario quedaban
   * marcados los dos. En esta lista son HERMANOS, no padre e hijo, y dos hermanos resaltados se leen
   * como un error de la pantalla. Gana el más específico.
   */
  it('en el calendario gana el calendario, no vacaciones', () => {
    rutaActual = '/portales/rrhh/vacaciones/calendario'
    montar()
    expect(screen.getByRole('link', { name: /calendario/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /^vacaciones$/i })).not.toHaveAttribute('aria-current')
  })

  /**
   * Una ruta del portal que NO tiene ítem propio en el menú: no se marca nada.
   *
   * Esta prueba se agregó porque una mutación deliberada —dejar que la raíz coincida por prefijo—
   * NO hacía fallar ninguna de las de arriba: con "gana el más específico", en cada subruta que sí
   * tiene ítem el ítem le gana a la raíz de todos modos. El caso donde la regla de la raíz de verdad
   * importa es este, y no estaba cubierto. Marcar 'Catálogos' acá diría que estás en una pantalla en
   * la que no estás.
   */
  it('una ruta sin ítem propio no marca la raíz del portal', () => {
    rutaActual = '/portales/rrhh/una-pantalla-que-no-esta-en-el-menu'
    montar()
    const activos = screen.getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page')
    expect(activos).toHaveLength(0)
  })

  it('exactamente un enlace activo por pantalla', () => {
    for (const ruta of [
      '/portales/rrhh',
      '/portales/rrhh/colaboradores',
      '/portales/rrhh/vacaciones',
      '/portales/rrhh/vacaciones/calendario',
    ]) {
      rutaActual = ruta
      const { unmount } = montar()
      const activos = screen.getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page')
      expect(activos.length, `en ${ruta} hay ${activos.length} enlaces activos`).toBe(1)
      unmount()
    }
  })
})
