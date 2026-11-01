# Paquete A — Acabado de UX/UI: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que toda pantalla del portal tenga estado de carga, de error y de vacío terminados, y que los botones salgan de un solo componente `Button`.

**Architecture:** Tres componentes compartidos en `components/ui/` (`Button`, `EstadoVacio`, `ErrorDeSeccion`) más `EsqueletoPagina`, `loading.tsx` y `error.tsx` en la raíz y por portal. Después se migran las copias de la receta del botón azul, por lotes, en cuatro PRs en capas. Un test guardián impide que la receta reaparezca.

**Tech Stack:** Next.js (App Router), React, Tailwind con tokens propios (`brand-*`, `ink-*`, `error-*`, `coral-*`), `lucide-react`, Vitest 4 + Testing Library + jsdom.

**Spec:** `docs/superpowers/specs/2026-10-10-acabado-ux-paquete-a-design.md` (y su origen, `2026-10-10-rrhh-peopleforce-brainstorm.md`).

## Global Constraints

- Idioma: toda la interfaz, los comentarios y los mensajes de commit van en español.
- Variantes de `Button`: `primario`, `secundario`, `terciario`, `destructivo`. Primario azul (`bg-brand-hover text-ink-0`), destructivo rojo (`bg-error-100`). **No** se usa el CTA "coral" gris de Merlin.
- Tamaños de `Button` (cambian respecto del spec, ver "Desvíos"): `md` = `px-4 py-2 text-sm`; `sm` = `px-3 py-1.5 text-xs`.
- `Button` tiene `type="button"` por defecto. Quien esté dentro de un `<form>` y deba enviar declara `type="submit"`.
- `Tabla`, pasada de móvil, modo oscuro, búsqueda global y notificaciones están **fuera** de A.
- Tests de componente: `// @vitest-environment jsdom` en la primera línea de cada archivo (`node` es el entorno por defecto).
- Los tests no recortan bloques del fuente por línea vacía (`\n\n`): con CRLF en Windows nunca coincide. Se parte por `/\r?\n/`.
- Git: todo con `env -u GITHUB_TOKEN`, y `git -c credential.helper=manager` para operaciones con red. Una sola cuenta de servicios: `soportetecnico@mpl.hn`.
- Antes de cada commit: `git branch --show-current` y `git status --short` (otra sesión puede haber cambiado el checkout).
- Verificar en worktree limpio, **después del último commit** (ver "Procedimiento de verificación"). Un `build` local da falsos verdes y `tsc` solo no sustituye al `build` (TS2589).
- Hay 4 tests de `rrhh/edicion` que fallan en `main` desde antes del 2026-09-07. No cuentan como regresión: se anotan en el PR.

## Desvíos del spec (decididos al medir el código)

1. **El guardián va en el PR 3, no en el PR 1.** Con las copias aún sin migrar fallaría desde el primer commit. Entra al final del PR 3, cuando ya no quedan copias.
2. **Las 28 apariciones son 24 botones y 4 estados activos de pestañas/filtros** (`activity-view.tsx:103`, `costs-view.tsx:256`, `view-toggle.tsx:70`, `tickets-view.tsx:170`). Esos 4 **no** se migran: son un estado condicional, no un botón. `costs-view.tsx:256` es el único que el guardián detecta, y se declara como exención de 1.
3. **Seguros, Soporte y Admin no tienen ninguna copia de la receta.** El PR 3 queda en IT Manager y `portal-admin/users-view.tsx`. Siguen teniendo `loading.tsx`/`error.tsx` por la raíz (PR 1) y los propios (PR 4).
4. **Tamaños**: `sm` pasa de `px-2.5 py-1` a `px-3 py-1.5` y las cuatro copias `px-3 py-2 text-sm` pasan a `md` (`px-4 py-2`). Son normalizaciones de 2–4 px que se comprueban en pantalla. Se corrige el spec en la Task 1.
5. **`clasesBoton`**: se exporta además de `Button` porque hay un `Link` con apariencia de botón (`mis-vacaciones-view.tsx:156`). El spec lo dejaba "si aparece": apareció.

## Review Focus

Entradas o condiciones que el spec implica y ninguna tarea nombraría sola. Cada una tiene su test en la tarea dueña.

1. **Botón dentro de un `<form>` sin `type`** — antes enviaba el formulario; con `Button` no debe enviarlo salvo `type="submit"` (Task 1, test "dentro de un form…"; Tasks 5–6, paso de revisión de formularios).
2. **Clic sobre un botón `cargando`** — no debe disparar `onClick` (Task 1).
3. **`error.digest` ausente** — `ErrorDeSeccion` no muestra "Referencia:" vacía (Task 3).
4. **`EstadoVacio` sin texto ni acción** — solo título, sin huecos ni elementos vacíos (Task 2).
5. **Guardián con finales de línea CRLF** — debe detectar la receta igual con `\r\n` (Task 7).

---

# PR 1 — Base

Rama: se continúa en `docs/acabado-ux-paquete-a` (ya contiene spec y brainstorm). Título del PR: `feat(ui): base del acabado UX — Button, EstadoVacio, error y carga raíz (paquete A, 1/4)`.

### Task 0: Corregir el spec y guardar este plan

**Files:**
- Modify: `docs/superpowers/specs/2026-10-10-acabado-ux-paquete-a-design.md`
- Create: `docs/superpowers/plans/2026-10-10-acabado-ux-paquete-a.md` (este archivo)

- [ ] **Step 1: Verificar rama**

Run: `git branch --show-current && git status --short`
Expected: `docs/acabado-ux-paquete-a`; solo este plan y los archivos sin seguimiento de siempre (`.claude/`, `middleware.ts`, `resumen-patrones-boletos-cine.md`).

- [ ] **Step 2: Corregir tamaños y guardián en el spec**

En el spec, sección 4.1, reemplazar la línea `Tamaños: ... sm = px-2.5 py-1 text-xs.` por:

```
Tamaños: `md` = `px-4 py-2 text-sm`; `sm` = `px-3 py-1.5 text-xs`. Se normalizó `sm` y las copias `px-3 py-2 text-sm` pasan a `md`: la diferencia es de 2–4 px y se comprueba en pantalla.
```

En la sección 5, fila "1. Base", quitar `, test guardián` de la columna Contenido y en la fila "3. Botones del resto" agregar `, test guardián` al final de su Contenido. Agregar al final de la sección 3 este párrafo:

```
Aclaración (2026-10-10, al planificar): las 28 apariciones son 24 botones y 4 estados activos de pestañas o filtros que no se migran. Seguros, Soporte y Admin no tienen copias de la receta.
```

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-10-10-acabado-ux-paquete-a-design.md docs/superpowers/plans/2026-10-10-acabado-ux-paquete-a.md
git commit -m "docs: plan del paquete A y ajustes al spec (tamaños, guardián al PR 3)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 1: `Button` y `clasesBoton`

**Files:**
- Create: `components/ui/button.tsx`
- Test: `components/ui/button.test.tsx`

**Interfaces:**
- Produces:
  - `type VarianteBoton = 'primario' | 'secundario' | 'terciario' | 'destructivo'`
  - `type TamanoBoton = 'sm' | 'md'`
  - `clasesBoton(opciones?: { variante?: VarianteBoton; tamano?: TamanoBoton; className?: string }): string`
  - `Button` (`forwardRef<HTMLButtonElement>`), props: `variante?`, `tamano?`, `icono?: ReactNode`, `cargando?: boolean` + todas las de `<button>`.

- [ ] **Step 1: Escribir el test que falla**

Crear `components/ui/button.test.tsx`:

```tsx
// @vitest-environment jsdom
import { createRef } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button, clasesBoton } from './button'

describe('Button', () => {
  it('por defecto es primario, md y type=button', () => {
    render(<Button>Guardar</Button>)
    const b = screen.getByRole('button', { name: 'Guardar' })
    expect(b).toHaveAttribute('type', 'button')
    expect(b).toHaveClass('bg-brand-hover', 'text-ink-0', 'px-4', 'py-2', 'text-sm', 'rounded-sm', 'font-semibold')
  })

  it.each([
    ['secundario', ['bg-ink-0', 'text-brand-100', 'border', 'border-brand-20']],
    ['terciario', ['bg-brand-10', 'text-brand-100']],
    ['destructivo', ['bg-error-100', 'text-ink-0']],
  ] as const)('la variante %s lleva sus clases', (variante, clases) => {
    render(<Button variante={variante}>X</Button>)
    expect(screen.getByRole('button')).toHaveClass(...clases)
  })

  it('el tamaño sm es más chico', () => {
    render(<Button tamano="sm">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('px-3', 'py-1.5', 'text-xs')
  })

  it('agrega el className de quien lo usa sin perder el suyo', () => {
    render(<Button className="ml-auto">X</Button>)
    expect(screen.getByRole('button')).toHaveClass('ml-auto', 'bg-brand-hover')
  })

  it('dispara onClick y se activa con el teclado', async () => {
    const alClic = vi.fn()
    render(<Button onClick={alClic}>Ir</Button>)
    await userEvent.click(screen.getByRole('button', { name: 'Ir' }))
    screen.getByRole('button', { name: 'Ir' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(alClic).toHaveBeenCalledTimes(2)
  })

  it('deshabilitado no dispara onClick y lleva las clases de deshabilitado', async () => {
    const alClic = vi.fn()
    render(<Button disabled onClick={alClic}>Ir</Button>)
    const b = screen.getByRole('button')
    await userEvent.click(b)
    expect(alClic).not.toHaveBeenCalled()
    expect(b).toHaveClass('disabled:bg-coral-60', 'disabled:text-coral-30', 'disabled:cursor-not-allowed')
  })

  it('cargando deshabilita, marca aria-busy, cambia el icono por un spinner y no dispara onClick', async () => {
    const alClic = vi.fn()
    const { container } = render(
      <Button cargando icono={<span data-testid="icono" />} onClick={alClic}>Guardar</Button>,
    )
    const b = screen.getByRole('button', { name: /Guardar/ })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByTestId('icono')).toBeNull()
    expect(container.querySelector('.animate-spin')).not.toBeNull()
    await userEvent.click(b)
    expect(alClic).not.toHaveBeenCalled()
  })

  it('sin cargando muestra el icono y no marca aria-busy', () => {
    render(<Button icono={<span data-testid="icono" />}>Guardar</Button>)
    expect(screen.getByTestId('icono')).toBeInTheDocument()
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-busy')
  })

  it('dentro de un form no envía salvo que se pida type="submit"', async () => {
    const alEnviar = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={alEnviar}>
        <Button>Nada</Button>
        <Button type="submit">Enviar</Button>
      </form>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Nada' }))
    expect(alEnviar).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(alEnviar).toHaveBeenCalledTimes(1)
  })

  it('reenvía la ref al <button>', () => {
    const ref = createRef<HTMLButtonElement>()
    render(<Button ref={ref}>X</Button>)
    expect(ref.current).toBeInstanceOf(HTMLButtonElement)
  })

  it('tiene un anillo de foco visible', () => {
    render(<Button>X</Button>)
    expect(screen.getByRole('button')).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-brand')
  })
})

describe('clasesBoton', () => {
  it('da las mismas clases que el componente, para enlaces con apariencia de botón', () => {
    render(<Button variante="secundario" tamano="sm" className="x">B</Button>)
    const clases = clasesBoton({ variante: 'secundario', tamano: 'sm', className: 'x' })
    expect(screen.getByRole('button').className).toBe(clases)
  })

  it('sin argumentos equivale a primario md', () => {
    expect(clasesBoton()).toContain('bg-brand-hover')
    expect(clasesBoton()).toContain('px-4')
  })
})
```

- [ ] **Step 2: Correr el test y ver que falla**

Run: `npx vitest run components/ui/button.test.tsx`
Expected: FAIL — no se puede resolver `./button`.

- [ ] **Step 3: Implementar**

Crear `components/ui/button.tsx`:

```tsx
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

/**
 * El botón del portal.
 *
 * Reemplaza la receta `px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold …` que
 * estaba copiada a mano en más de veinte vistas, cada una con sus pequeñas diferencias (unas con
 * `disabled:bg-coral-60`, otras con `disabled:opacity-50`, otras sin estado deshabilitado, ninguna
 * con foco visible).
 *
 * Los colores salen de lo que ya se ve en pantalla: primario azul, destructivo rojo de Merlin. El
 * "coral" de Merlin (#919395, un gris) NO se usa para la acción.
 *
 * `type="button"` por defecto: un `<button>` sin tipo dentro de un `<form>` envía el formulario, y
 * eso es un accidente esperando a ocurrir. Quien deba enviar lo pide con `type="submit"`.
 */
export type VarianteBoton = 'primario' | 'secundario' | 'terciario' | 'destructivo'
export type TamanoBoton = 'sm' | 'md'

const BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-sm font-semibold transition-colors ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 ' +
  'disabled:cursor-not-allowed'

const VARIANTES: Record<VarianteBoton, string> = {
  primario: 'bg-brand-hover text-ink-0 hover:bg-brand disabled:bg-coral-60 disabled:text-coral-30',
  secundario:
    'bg-ink-0 text-brand-100 border border-brand-20 hover:bg-brand-10 ' +
    'disabled:bg-coral-10 disabled:text-coral-30 disabled:border-coral-30',
  terciario: 'bg-brand-10 text-brand-100 hover:bg-brand-20 disabled:bg-coral-10 disabled:text-coral-30',
  destructivo: 'bg-error-100 text-ink-0 hover:bg-error-150 disabled:bg-coral-60 disabled:text-coral-30',
}

const TAMANOS: Record<TamanoBoton, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-sm',
}

/** Las clases del botón, para quien necesite un `<Link>` con apariencia de botón. */
export function clasesBoton(
  { variante = 'primario', tamano = 'md', className }: {
    variante?: VarianteBoton
    tamano?: TamanoBoton
    className?: string
  } = {},
): string {
  return [BASE, VARIANTES[variante], TAMANOS[tamano], className].filter(Boolean).join(' ')
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton
  tamano?: TamanoBoton
  /** Icono a la izquierda del texto. Mientras `cargando`, se cambia por un spinner. */
  icono?: ReactNode
  cargando?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variante, tamano, icono, cargando = false, className, children, disabled, type = 'button', ...resto },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando ? true : undefined}
      className={clasesBoton({ variante, tamano, className })}
      {...resto}
    >
      {cargando
        ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" strokeWidth={2} aria-hidden />
        : icono}
      {children}
    </button>
  )
})
```

- [ ] **Step 4: Correr el test y ver que pasa**

Run: `npx vitest run components/ui/button.test.tsx`
Expected: PASS (13 tests).

- [ ] **Step 5: Commit**

```bash
git add components/ui/button.tsx components/ui/button.test.tsx
git commit -m "feat(ui): Button compartido con cuatro variantes, foco visible y estado cargando

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 2: `EstadoVacio`

**Files:**
- Create: `components/ui/estado-vacio.tsx`
- Test: `components/ui/estado-vacio.test.tsx`

**Interfaces:**
- Consumes: nada de otras tareas.
- Produces: `EstadoVacio({ icono: LucideIcon; titulo: string; texto?: string; accion?: ReactNode; className?: string })`.

- [ ] **Step 1: Test que falla**

```tsx
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { UserX } from 'lucide-react'
import { EstadoVacio } from './estado-vacio'

describe('EstadoVacio', () => {
  it('muestra título, texto y acción', () => {
    render(
      <EstadoVacio icono={UserX} titulo="No hay colaboradores" texto="Prueba con otro filtro."
                   accion={<button>Limpiar</button>} />,
    )
    expect(screen.getByText('No hay colaboradores')).toBeInTheDocument()
    expect(screen.getByText('Prueba con otro filtro.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Limpiar' })).toBeInTheDocument()
  })

  it('con solo el título no deja párrafos ni contenedores de acción vacíos', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="Nada por aquí" />)
    expect(screen.getByText('Nada por aquí')).toBeInTheDocument()
    expect(container.querySelectorAll('p')).toHaveLength(1)
    expect(container.querySelector('[data-accion]')).toBeNull()
  })

  it('el icono es decorativo (aria-hidden)', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="X" />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('acepta un className extra sin perder el estilo base', () => {
    const { container } = render(<EstadoVacio icono={UserX} titulo="X" className="mt-4" />)
    expect(container.firstElementChild).toHaveClass('mt-4', 'bg-ink-0', 'rounded-md')
  })
})
```

- [ ] **Step 2: Correr y ver que falla**

Run: `npx vitest run components/ui/estado-vacio.test.tsx`
Expected: FAIL — no se puede resolver `./estado-vacio`.

- [ ] **Step 3: Implementar**

```tsx
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * El bloque "no hay nada que mostrar". Mismo molde que el aviso de `inicio/page.tsx`: tarjeta con
 * borde `brand-10`, icono gris, título y texto de apoyo. Solo presentación: no consulta nada ni
 * decide cuándo mostrarse, eso lo decide cada vista.
 */
export function EstadoVacio({
  icono: Icono, titulo, texto, accion, className,
}: {
  icono: LucideIcon
  titulo: string
  texto?: string
  accion?: ReactNode
  className?: string
}) {
  return (
    <div className={['bg-ink-0 border border-brand-10 rounded-md p-10 text-center', className].filter(Boolean).join(' ')}>
      <Icono className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
      <p className="text-sm text-ink-100 font-medium">{titulo}</p>
      {texto && <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">{texto}</p>}
      {accion && <div data-accion className="mt-4 flex justify-center">{accion}</div>}
    </div>
  )
}
```

Nota: en el test "con solo el título", `querySelectorAll('p')` debe dar 1 (el del título); con `texto` serían 2.

- [ ] **Step 4: Correr y ver que pasa**

Run: `npx vitest run components/ui/estado-vacio.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add components/ui/estado-vacio.tsx components/ui/estado-vacio.test.tsx
git commit -m "feat(ui): EstadoVacio compartido

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 3: `ErrorDeSeccion`, `EsqueletoPagina` y los archivos raíz

**Files:**
- Create: `components/ui/error-de-seccion.tsx`, `components/ui/esqueleto-pagina.tsx`, `app/error.tsx`, `app/loading.tsx`
- Test: `components/ui/error-de-seccion.test.tsx`, `components/ui/esqueleto-pagina.test.tsx`

**Interfaces:**
- Consumes: `Button` (Task 1) con `icono`.
- Produces:
  - `ErrorDeSeccion({ onReintentar: () => void; contacto?: string; referencia?: string })`
  - `EsqueletoPagina({ variante?: 'lista' | 'tablero' | 'ficha' })` (por defecto `lista`)

- [ ] **Step 1: Tests que fallan**

`components/ui/error-de-seccion.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ErrorDeSeccion } from './error-de-seccion'

describe('ErrorDeSeccion', () => {
  it('llama a onReintentar al pulsar Reintentar', async () => {
    const reintentar = vi.fn()
    render(<ErrorDeSeccion onReintentar={reintentar} />)
    await userEvent.click(screen.getByRole('button', { name: /Reintentar/ }))
    expect(reintentar).toHaveBeenCalledTimes(1)
  })

  it('muestra la referencia solo si existe', () => {
    const { rerender } = render(<ErrorDeSeccion onReintentar={() => {}} referencia="abc123" />)
    expect(screen.getByText('Referencia: abc123')).toBeInTheDocument()
    rerender(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.queryByText(/Referencia:/)).toBeNull()
  })

  it('usa el contacto por defecto y acepta otro', () => {
    const { rerender } = render(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.getByText(/avisa al equipo de IT/)).toBeInTheDocument()
    rerender(<ErrorDeSeccion onReintentar={() => {}} contacto="avisa a Recursos Humanos" />)
    expect(screen.getByText(/avisa a Recursos Humanos/)).toBeInTheDocument()
  })

  it('anuncia el error a lectores de pantalla', () => {
    render(<ErrorDeSeccion onReintentar={() => {}} />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
})
```

`components/ui/esqueleto-pagina.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { EsqueletoPagina } from './esqueleto-pagina'

describe('EsqueletoPagina', () => {
  it.each(['lista', 'tablero', 'ficha'] as const)('la variante %s marca la región como ocupada y dice qué pasa', variante => {
    const { container } = render(<EsqueletoPagina variante={variante} />)
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Cargando información del portal…')).toHaveClass('sr-only')
  })

  it('sin variante usa la lista', () => {
    const { container } = render(<EsqueletoPagina />)
    expect(container.querySelectorAll('[data-fila]').length).toBeGreaterThan(0)
  })

  it('el tablero tiene tarjetas y la ficha tiene bloques, no filas', () => {
    const tablero = render(<EsqueletoPagina variante="tablero" />)
    expect(tablero.container.querySelectorAll('[data-tarjeta]').length).toBeGreaterThan(0)
    tablero.unmount()
    const ficha = render(<EsqueletoPagina variante="ficha" />)
    expect(ficha.container.querySelectorAll('[data-bloque]').length).toBeGreaterThan(0)
    expect(ficha.container.querySelectorAll('[data-fila]')).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run components/ui/error-de-seccion.test.tsx components/ui/esqueleto-pagina.test.tsx`
Expected: FAIL — módulos no encontrados.

- [ ] **Step 3: Implementar los dos componentes**

`components/ui/error-de-seccion.tsx` (el contenido visual de `app/portales/it-manager/error.tsx`, con `Button`):

```tsx
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Lo que se ve cuando una pantalla falla al renderizar. Es el contenido de
 * `app/portales/it-manager/error.tsx` hecho compartido: cada `error.tsx` es un envoltorio fino que
 * registra el error y pinta esto.
 */
export function ErrorDeSeccion({
  onReintentar, contacto = 'avisa al equipo de IT', referencia,
}: {
  onReintentar: () => void
  contacto?: string
  referencia?: string
}) {
  return (
    <div className="max-w-md mx-auto mt-16 text-center bg-ink-0 border border-brand-10 rounded-md shadow-2 px-6 py-10" role="alert">
      <AlertTriangle className="w-10 h-10 mx-auto mb-4 text-warning-150" strokeWidth={1.75} aria-hidden />
      <h1 className="text-lg font-bold text-brand-100 mb-2">No se pudo cargar esta sección</h1>
      <p className="text-sm text-ink-60 mb-6">
        Hubo un problema al consultar la información. Vuelve a intentarlo; si sigue igual, {contacto}.
      </p>
      <Button onClick={onReintentar} icono={<RotateCcw className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />}>
        Reintentar
      </Button>
      {referencia && <p className="mt-4 text-[10px] text-ink-40 font-mono">Referencia: {referencia}</p>}
    </div>
  )
}
```

`components/ui/esqueleto-pagina.tsx`:

```tsx
/**
 * El esqueleto de carga. Tres formas, para que lo que se ve mientras carga se parezca a lo que va a
 * aparecer: una lista (la mayoría de las pantallas), un tablero de tarjetas y una ficha de bloques.
 * Sigue la convención de `app/portales/it-manager/loading.tsx`: región `aria-busy`, `aria-live` y un
 * texto solo para lectores de pantalla.
 */
export type VarianteEsqueleto = 'lista' | 'tablero' | 'ficha'

const PULSO = 'rounded-sm bg-ink-10 animate-pulse'

function Cabecera() {
  return (
    <div className="mb-6 space-y-2">
      <div className={`h-6 w-52 ${PULSO}`} />
      <div className={`h-4 w-72 ${PULSO}`} />
    </div>
  )
}

export function EsqueletoPagina({ variante = 'lista' }: { variante?: VarianteEsqueleto }) {
  return (
    <div className="p-6" aria-busy="true" aria-live="polite">
      <Cabecera />
      {variante === 'lista' && (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} data-fila className="h-16 rounded-md border border-brand-10 bg-ink-0 animate-pulse" />
          ))}
        </div>
      )}
      {variante === 'tablero' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} data-tarjeta className="rounded-md border border-brand-10 bg-ink-0 p-4">
              <div className={`h-3 w-24 mb-3 ${PULSO}`} />
              <div className={`h-8 w-16 mb-2 ${PULSO}`} />
              <div className={`h-3 w-32 ${PULSO}`} />
            </div>
          ))}
        </div>
      )}
      {variante === 'ficha' && (
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <div key={i} data-bloque className="rounded-md border border-brand-10 bg-ink-0 p-4 space-y-2">
              <div className={`h-4 w-40 ${PULSO}`} />
              <div className={`h-3 w-full ${PULSO}`} />
              <div className={`h-3 w-5/6 ${PULSO}`} />
            </div>
          ))}
        </div>
      )}
      <span className="sr-only">Cargando información del portal…</span>
    </div>
  )
}
```

- [ ] **Step 4: Archivos raíz**

`app/error.tsx`:

```tsx
'use client'

import { useEffect } from 'react'
import { ErrorDeSeccion } from '@/components/ui/error-de-seccion'

/** Red de seguridad de toda la app: cubre cualquier ruta que no tenga su propio `error.tsx`. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[portal] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <ErrorDeSeccion onReintentar={reset} referencia={error.digest} />
    </div>
  )
}
```

`app/loading.tsx`:

```tsx
import { EsqueletoPagina } from '@/components/ui/esqueleto-pagina'

/** Esqueleto de toda la app: cubre cualquier ruta que no tenga su propio `loading.tsx`. */
export default function Loading() {
  return <EsqueletoPagina />
}
```

- [ ] **Step 5: Correr los tests y ver que pasan**

Run: `npx vitest run components/ui`
Expected: PASS (button, estado-vacio, error-de-seccion, esqueleto-pagina).

- [ ] **Step 6: Commit**

```bash
git add components/ui app/error.tsx app/loading.tsx
git commit -m "feat(ui): ErrorDeSeccion, EsqueletoPagina y error/loading raíz

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 4: Verificar y abrir el PR 1

**Files:** ninguno.

- [ ] **Step 1: Verificar en worktree limpio** (ver "Procedimiento de verificación", con `N=1`).

Expected: lint en cero, vitest solo con los 4 fallos preexistentes de `rrhh/edicion`, `build` verde.

- [ ] **Step 2: Comprobar a ojo la raíz**

Run: `npm run dev` y abrir `http://localhost:3000/portales/rrhh/colaboradores` con la red del navegador en "Slow 3G": se ve el esqueleto raíz mientras carga. Forzar un error temporal (lanzar un `throw` en una página) y ver `ErrorDeSeccion` con "Reintentar". **Revertir el `throw`** y comprobar con `git status` que no quedó.

- [ ] **Step 3: Push y PR**

```bash
env -u GITHUB_TOKEN git -c credential.helper=manager push -u origin docs/acabado-ux-paquete-a
env -u GITHUB_TOKEN gh pr create --base main --title "feat(ui): base del acabado UX — Button, EstadoVacio, error y carga raíz (paquete A, 1/4)" --body "$(cat <<'EOF'
PR 1 de 4 del paquete A (spec y plan incluidos en `docs/superpowers/`).

- `Button` (4 variantes, 2 tamaños, foco visible, `cargando`) y `clasesBoton` para enlaces.
- `EstadoVacio`, `ErrorDeSeccion`, `EsqueletoPagina` en `components/ui/`.
- `app/error.tsx` y `app/loading.tsx` raíz: cubren todo lo que no tenga uno propio.
- Solo agrega; ninguna pantalla existente cambia todavía.

Verificado en worktree limpio: lint, vitest (solo los 4 fallos preexistentes de rrhh/edicion) y build.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

(Si `gh` pide cuenta, ver la memoria `gh-como-appsjeffhn-push-si-pr-no`.) Esperar el merge antes del PR 2.

---

# PR 2 — Botones y estados vacíos de RRHH

Rama: `feat/acabado-ux-rrhh` desde `origin/main` actualizado (con el PR 1 mergeado). Título: `refactor(rrhh): Button y EstadoVacio en el módulo (paquete A, 2/4)`.

**Reglas de migración (valen para todo el PR 2 y el PR 3):**

1. Reemplazar `<button className="…receta…">…</button>` por `<Button …>…</Button>` e importar `import { Button } from '@/components/ui/button'`. Los hijos (iconos con `aria-hidden`, texto) no cambian.
2. **Formularios:** antes de migrar cada archivo, `grep -n "<form\|action=\|onSubmit" <archivo>`. Todo `<button>` sin `type` que esté dentro de un `<form>` (o cuyo `formAction` envíe) debe quedar con `type="submit"`. Un botón sin `type` que no esté en un form queda sin `type` (el `Button` ya pone `button`).
3. Clases de la receta que se pierden por ser del componente: `px-* py-* rounded-sm bg-brand-hover text-ink-0 text-xs|text-sm font-semibold disabled:* flex|inline-flex items-center gap-1.5`. Clases que **no** son de la receta y se conservan en `className`: `ml-auto`, `w-full`, `mt-*`, `shrink-0`.
4. `flex … justify-center` pasa a `inline-flex … justify-center` (lo trae `Button`). En un contenedor que no sea flex/grid, el botón dejaría de ocupar la línea entera: comprobarlo en pantalla y, si pasa, añadir `className="w-full"`.
5. `disabled:opacity-50` se sustituye por el deshabilitado estándar del componente (gris `coral-60`).
6. Un botón que muestra un spinner propio mientras guarda usa `cargando={…}` en lugar del spinner hecho a mano.
7. **Accesibilidad de lo tocado:** todo botón solo-icono lleva `aria-label`; todo icono decorativo lleva `aria-hidden`. Comprobar con `grep -n "strokeWidth" <archivo> | grep -v "aria-hidden"` (no debe listar iconos decorativos).
8. **Estados vacíos:** reemplazar por `EstadoVacio` solo los bloques donde un contenedor propio tiene como único contenido un mensaje "No hay…" / "Sin …" / "Aún no …" (con o sin icono). Los mensajes dentro de una celda de tabla o de una línea de texto corrido se dejan como están.

### Task 5: Migrar los 20 botones de RRHH (en 4 lotes)

**Files:** los de la tabla; sin archivos nuevos.

**Interfaces:**
- Consumes: `Button`, `clasesBoton` (Task 1).
- Produces: `components/rrhh` sin ninguna aparición de `bg-brand-hover text-ink-0` en un botón.

Tabla de apariciones (línea medida el 2026-10-10; pueden haberse movido unas líneas):

| Archivo:línea | Elemento | Tamaño | Notas |
|---|---|---|---|
| `alta-colaborador.tsx:150` | `button` que abre el alta | `md` | — |
| `alta-colaborador.tsx:290` | `button` de guardar | `md` | `disabled` ya usa coral; revisar `type` (form) |
| `bloque-editable-ficha.tsx:135` | `button` de guardar bloque | `sm` | tenía `disabled:opacity-50` |
| `boton-imprimir.tsx:12` | `button` imprimir | `md` | ya lleva `type="button"` |
| `carga-saldos-view.tsx:175` | `button` por fila | `sm` | antes `px-2.5 py-1` |
| `catalogos-view.tsx:208, 323, 437` | `button` de añadir en 3 catálogos | `md` | antes `px-3 py-2`; revisar `type` (form) |
| `contrato-documento-panel.tsx:161, 188` | `button` | `md` | — |
| `detalle-view.tsx:15` | constante `BTN` (se usa en 152, 203, 243) | `md` | borrar `BTN`; en 152 queda `className="ml-auto"` |
| `documentos-drop.tsx:137` | `button` subir | `md` | — |
| `mi-autoevaluacion-view.tsx:153` | `button` enviar | `md` | revisar `type` (form) |
| `mis-vacaciones-view.tsx:156` | **`<Link>`** | `md` | usar `className={clasesBoton()}`, no `Button` |
| `parametros-legales-view.tsx:218` | `button` | `md` | — |
| `plantilla-contrato-view.tsx:142` | `button` | `md` | — |
| `politicas-view.tsx:166` | `button` | `sm` | — |
| `proceso-detalle-view.tsx:197` | `button` | `sm` | — |
| `procesos-de-la-ficha.tsx:106` | `button` | `md` | antes `px-3 py-2` |
| `solicitudes-view.tsx:296` | `button` | `md` | revisar `type` (form) |

Ejemplo completo (`boton-imprimir.tsx`), antes:

```tsx
<button type="button" onClick={() => window.print()}
        className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold inline-flex items-center gap-1.5">
  <Printer className="w-4 h-4" strokeWidth={2} aria-hidden /> Imprimir o guardar PDF
</button>
```

Después:

```tsx
<Button onClick={() => window.print()}>
  <Printer className="w-4 h-4" strokeWidth={2} aria-hidden /> Imprimir o guardar PDF
</Button>
```

Ejemplo del `Link` (`mis-vacaciones-view.tsx:156`):

```tsx
import { clasesBoton } from '@/components/ui/button'
// …
<Link href="/portales/rrhh/vacaciones" className={clasesBoton()}>
  <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden /> Pedir vacaciones o un permiso
</Link>
```

Lotes (un commit por lote):

- **Lote A** — `alta-colaborador`, `bloque-editable-ficha`, `boton-imprimir`, `carga-saldos-view`.
- **Lote B** — `catalogos-view` (3), `contrato-documento-panel` (2), `detalle-view`, `documentos-drop`.
- **Lote C** — `mi-autoevaluacion-view`, `mis-vacaciones-view`, `parametros-legales-view`, `plantilla-contrato-view`.
- **Lote D** — `politicas-view`, `proceso-detalle-view`, `procesos-de-la-ficha`, `solicitudes-view`.

Para cada lote:

- [ ] **Step 1: Migrar los archivos del lote** siguiendo las reglas 1–7.
- [ ] **Step 2: Revisar formularios**

Run: `grep -n "<form\|action=\|onSubmit" <archivos del lote>`
Expected: por cada `<form>` listado, revisar a mano que sus `<Button>` que envían tengan `type="submit"` y que los demás no.

- [ ] **Step 3: Comprobar que no quedan copias en el lote**

Run: `grep -n "bg-brand-hover text-ink-0" <archivos del lote>`
Expected: sin salida (en `detalle-view.tsx`, tampoco debe quedar `BTN`).

- [ ] **Step 4: Tests del módulo**

Run: `npx vitest run components/rrhh lib/rrhh`
Expected: PASS, salvo los 4 fallos preexistentes de `rrhh/edicion`. Cualquier otro fallo es del lote: arreglarlo antes de seguir.

- [ ] **Step 5: Commit**

```bash
git add components/rrhh
git commit -m "refactor(rrhh): Button en <nombres de los archivos del lote>

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

Al terminar los cuatro lotes:

- [ ] **Step 6: Comprobación global de RRHH**

Run: `grep -rn "bg-brand-hover text-ink-0" components/rrhh app/portales/rrhh`
Expected: sin salida.

### Task 6: `EstadoVacio` en RRHH

**Files (candidatos, ya detectados con "No hay / Sin resultados / Aún no"):** `components/rrhh/amonestaciones-view.tsx`, `archivos-view.tsx`, `calendario-view.tsx`, `colaboradores-view.tsx`, `evaluaciones-view.tsx`, `incapacidades-view.tsx`, `libro-mayor-saldo.tsx`, `mis-vacaciones-view.tsx`, `modal-editar-incapacidad.tsx`, `organigrama-view.tsx`, `procesos-view.tsx`, `solicitudes-view.tsx`, `app/portales/rrhh/contratos/[id]/imprimir/page.tsx`.

**Interfaces:** Consumes `EstadoVacio` (Task 2).

- [ ] **Step 1: Para cada archivo, localizar los mensajes**

Run: `grep -n "No hay \|Sin resultados\|Aún no" <archivo>`

- [ ] **Step 2: Aplicar la regla 8** a cada coincidencia. Ejemplo, antes:

```tsx
<div className="bg-ink-0 border border-brand-10 rounded-md p-8 text-center text-sm text-ink-60">
  No hay colaboradores con esos filtros.
</div>
```

Después:

```tsx
import { Users } from 'lucide-react'
import { EstadoVacio } from '@/components/ui/estado-vacio'
// …
<EstadoVacio icono={Users} titulo="No hay colaboradores con esos filtros." texto="Prueba quitando algún filtro." />
```

El `texto` se agrega solo si ayuda a decidir qué hacer; no se inventa. Las coincidencias dentro de celdas de tabla, tooltips o frases largas se dejan.

- [ ] **Step 3: Tests**

Run: `npx vitest run components/rrhh`
Expected: igual que antes (solo los 4 preexistentes). Si un test buscaba el texto antiguo, el texto sigue estando en `titulo`, así que no debería romperse.

- [ ] **Step 4: Commit**

```bash
git add components/rrhh app/portales/rrhh
git commit -m "refactor(rrhh): EstadoVacio en las vistas con bloque 'no hay…'

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 7: Verificar y abrir el PR 2

- [ ] **Step 1:** Verificación en worktree limpio (`N=2`).
- [ ] **Step 2: Recorrido visual de RRHH.** Con `npm run dev`, abrir: `inicio`, `colaboradores` y una ficha, `catalogos` (si existe como ruta), `vacaciones`, `mis-vacaciones`, `procesos`, `desempeno`, `politicas`/`archivos`. En cada una comprobar que el botón azul se ve igual que antes (mismo azul, esquinas, peso) y que las diferencias de tamaño (Desvío 4) no rompen ninguna fila.
- [ ] **Step 3:** Push y `gh pr create` con título `refactor(rrhh): Button y EstadoVacio en el módulo (paquete A, 2/4)`. Cuerpo: qué se migró (20 botones, N estados vacíos), la nota de normalización de tamaños, los 4 tests preexistentes. Esperar merge.

---

# PR 3 — IT Manager, Admin y guardián

Rama: `feat/acabado-ux-resto` desde `origin/main` actualizado. Título: `refactor(ui): Button en IT Manager y Admin, y guardián de la receta (paquete A, 3/4)`.

### Task 8: Migrar IT Manager y Admin

**Files:**
- Modify: `components/it-manager/offboarding-wizard.tsx` (línea ~490, `md`), `components/it-manager/onboarding-wizard.tsx` (~443 `md`, ~451 `md` con `disabled:opacity-50`), `components/portal-admin/users-view.tsx` (~220, `sm`, **botón solo-icono**).
- **No tocar:** `activity-view.tsx:103`, `view-toggle.tsx:70`, `tickets-view.tsx:170`, `costs-view.tsx:256` (estados activos de pestañas/filtros; ver Desvío 2).

**Interfaces:** Consumes `Button` (Task 1).

- [ ] **Step 1: Migrar los tres archivos** con las reglas 1–7 del PR 2. En `users-view.tsx:220` el botón es solo-icono (`<Check …/>`): añadir `aria-label="Guardar nombre"` (o el que corresponda al contexto leyendo la línea) y conservar `disabled={isPending}`; mejor aún, `cargando={isPending}`.
- [ ] **Step 2: Revisar formularios**

Run: `grep -n "<form\|action=\|onSubmit" components/it-manager/offboarding-wizard.tsx components/it-manager/onboarding-wizard.tsx components/portal-admin/users-view.tsx`
Expected: revisar `type="submit"` donde corresponda.

- [ ] **Step 3: Tests**

Run: `npx vitest run components/it-manager components/portal-admin`
Expected: PASS (la suite de IT Manager es la que más tests de componente tiene: `employees-view`, `view-toggle`, `ui`…).

- [ ] **Step 4: Commit**

```bash
git add components/it-manager components/portal-admin
git commit -m "refactor(ui): Button en onboarding, offboarding y usuarios del portal

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 9: `EstadoVacio` en IT Manager y Admin

**Files (candidatos):** `components/it-manager/assets-view.tsx`, `employees-view.tsx`, `onboarding-wizard.tsx`, `components/portal-admin/roles-view.tsx`.

- [ ] **Step 1–3:** Igual que la Task 6 (regla 8): `grep -n "No hay \|Sin resultados\|Aún no" <archivo>`, reemplazar solo los bloques que sean un contenedor propio con un único mensaje, y correr `npx vitest run components/it-manager components/portal-admin` (los tests de `employees-view` pueden buscar el texto: sigue en `titulo`).
- [ ] **Step 4: Commit**

```bash
git add components/it-manager components/portal-admin
git commit -m "refactor(ui): EstadoVacio en IT Manager y roles del portal

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 10: Guardián de la receta

**Files:**
- Create: `lib/ui/receta-boton.ts`, `lib/ui/receta-boton.test.ts`, `lib/ui/sin-botones-copiados.test.ts`

**Interfaces:**
- Produces: `lineaTieneRecetaDeBoton(linea: string): boolean` y `buscarRecetas(contenido: string): number[]` (números de línea, base 1).
- `vitest.config.ts` ya incluye `lib/**/*.test.ts`; no hay que tocar la configuración.

- [ ] **Step 1: Test del detector (comportamiento, con CRLF)**

`lib/ui/receta-boton.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { buscarRecetas, lineaTieneRecetaDeBoton } from './receta-boton'

const RECETA = '<button className="px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold flex items-center gap-1.5">'

describe('lineaTieneRecetaDeBoton', () => {
  it('detecta la receta completa en una línea', () => {
    expect(lineaTieneRecetaDeBoton(RECETA)).toBe(true)
  })
  it('detecta las variantes con las clases en otro orden', () => {
    expect(lineaTieneRecetaDeBoton('className="bg-brand-hover text-ink-0 px-4 py-2 rounded-sm text-sm font-semibold hover:bg-brand"')).toBe(true)
  })
  it('no confunde un estado activo de pestaña (sin rounded-sm ni font-semibold)', () => {
    expect(lineaTieneRecetaDeBoton("filter === f ? 'bg-brand-hover text-ink-0' : 'text-ink-60'")).toBe(false)
  })
  it('no confunde una insignia redonda', () => {
    expect(lineaTieneRecetaDeBoton('className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${a ? \'bg-brand-hover text-ink-0\' : \'bg-ink-10\'}`}')).toBe(false)
  })
})

describe('buscarRecetas', () => {
  it('devuelve las líneas (base 1) con finales LF', () => {
    expect(buscarRecetas(`a\n${RECETA}\nb\n${RECETA}`)).toEqual([2, 4])
  })
  it('devuelve las mismas líneas con finales CRLF', () => {
    expect(buscarRecetas(`a\r\n${RECETA}\r\nb\r\n${RECETA}`)).toEqual([2, 4])
  })
  it('un archivo limpio no devuelve nada', () => {
    expect(buscarRecetas('<Button>Guardar</Button>\n')).toEqual([])
  })
})
```

- [ ] **Step 2: Correr y ver que falla**

Run: `npx vitest run lib/ui/receta-boton.test.ts`
Expected: FAIL — `./receta-boton` no existe.

- [ ] **Step 3: Implementar el detector**

`lib/ui/receta-boton.ts`:

```ts
/**
 * Detecta la receta del botón azul copiada a mano: una misma línea con `bg-brand-hover`,
 * `text-ink-0`, `rounded-sm` y `font-semibold`. Los estados activos de pestañas y filtros llevan
 * `bg-brand-hover text-ink-0` pero no `rounded-sm` ni `font-semibold` en esa línea, y las insignias
 * son `rounded-full`: no coinciden.
 *
 * Se parte por `/\r?\n/` y no por línea vacía: con CRLF (Windows) un corte por `\n\n` nunca coincide
 * y el test pasaría en verde sin mirar nada.
 */
const PIEZAS = ['bg-brand-hover', 'text-ink-0', 'rounded-sm', 'font-semibold']

export function lineaTieneRecetaDeBoton(linea: string): boolean {
  return PIEZAS.every(p => linea.includes(p))
}

export function buscarRecetas(contenido: string): number[] {
  const lineas = contenido.split(/\r?\n/)
  const halladas: number[] = []
  lineas.forEach((l, i) => { if (lineaTieneRecetaDeBoton(l)) halladas.push(i + 1) })
  return halladas
}
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `npx vitest run lib/ui/receta-boton.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: El guardián sobre el repo**

`lib/ui/sin-botones-copiados.test.ts`:

```ts
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { buscarRecetas } from './receta-boton'

/**
 * Nadie vuelve a copiar la receta del botón azul: se usa `Button` (o `clasesBoton` para un enlace).
 *
 * Las exenciones declaran CUÁNTAS apariciones tapan y el guardián cuenta: una exención que tapa
 * más de lo declarado, o que ya no tapa nada, hace fallar el test.
 */
const EXENCIONES: Record<string, { cuantas: number; motivo: string }> = {
  'components/it-manager/costs-view.tsx': {
    cuantas: 1,
    motivo: 'selector de agrupación: estado activo condicional de una pestaña, no un botón',
  },
}

const RAIZ = process.cwd()
const CARPETAS = ['app', 'components']

function archivosTsx(dir: string): string[] {
  return readdirSync(dir).flatMap(nombre => {
    const ruta = path.join(dir, nombre)
    if (statSync(ruta).isDirectory()) return archivosTsx(ruta)
    return ruta.endsWith('.tsx') && !ruta.endsWith('.test.tsx') ? [ruta] : []
  })
}

describe('la receta del botón azul', () => {
  const hallazgos = new Map<string, number[]>()
  for (const carpeta of CARPETAS) {
    for (const ruta of archivosTsx(path.join(RAIZ, carpeta))) {
      const rel = path.relative(RAIZ, ruta).split(path.sep).join('/')
      if (rel === 'components/ui/button.tsx') continue
      const lineas = buscarRecetas(readFileSync(ruta, 'utf8'))
      if (lineas.length) hallazgos.set(rel, lineas)
    }
  }

  it('no está copiada a mano fuera de las exenciones', () => {
    const sobrantes = [...hallazgos].filter(([rel]) => !(rel in EXENCIONES))
    expect(sobrantes.map(([rel, l]) => `${rel}:${l.join(',')}`)).toEqual([])
  })

  it('cada exención tapa exactamente las apariciones que declara', () => {
    for (const [rel, { cuantas }] of Object.entries(EXENCIONES)) {
      expect({ rel, halladas: hallazgos.get(rel)?.length ?? 0 }).toEqual({ rel, halladas: cuantas })
    }
  })
})
```

- [ ] **Step 6: Correr el guardián**

Run: `npx vitest run lib/ui`
Expected: PASS. Si el primer test falla, la lista que imprime son copias que faltan por migrar (volver a la Task 5/8); si el segundo falla, el conteo de la exención cambió y hay que mirar por qué antes de tocar el número.

- [ ] **Step 7: Comprobar que el guardián muerde**

Temporalmente, pegar `className="rounded-sm bg-brand-hover text-ink-0 font-semibold"` en cualquier `.tsx` de `components/`, correr `npx vitest run lib/ui/sin-botones-copiados.test.ts` y ver que **falla** nombrando ese archivo. Deshacer el cambio y comprobar con `git status` que no quedó.

- [ ] **Step 8: Commit**

```bash
git add lib/ui
git commit -m "test(ui): guardián que impide copiar la receta del botón azul

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 11: Verificar y abrir el PR 3

- [ ] **Step 1:** Verificación en worktree limpio (`N=3`).
- [ ] **Step 2: Recorrido visual:** IT Manager (empleados, onboarding, offboarding, tickets, costos) y Admin (usuarios, roles). Comprobar que los selectores de pestañas de `activity-view`, `costs-view`, `view-toggle` y `tickets-view` siguen igual (no se tocaron) y que el botón de guardar nombre en usuarios tiene nombre accesible.
- [ ] **Step 3:** Push y `gh pr create` con título `refactor(ui): Button en IT Manager y Admin, y guardián de la receta (paquete A, 3/4)`. Cuerpo: qué se migró (3 botones + 1 solo-icono), la exención declarada y por qué, Seguros/Soporte/Admin sin copias. Esperar merge.

---

# PR 4 — Afinado por portal

Rama: `feat/acabado-ux-afinado` desde `origin/main` actualizado. Título: `feat(ui): loading y error propios por portal (paquete A, 4/4)`.

### Task 12: `loading.tsx` y `error.tsx` por portal

**Files:**
- Create: `app/portales/rrhh/loading.tsx`, `app/portales/rrhh/inicio/loading.tsx`, `app/portales/rrhh/colaboradores/[id]/loading.tsx`, `app/portales/rrhh/error.tsx`, `app/portales/seguros/loading.tsx`, `app/portales/seguros/error.tsx`
- Modify: `app/portales/it-manager/error.tsx` (pasar a `ErrorDeSeccion`)

**Interfaces:** Consumes `EsqueletoPagina` y `ErrorDeSeccion` (Task 3).

- [ ] **Step 1: Loading de RRHH**

`app/portales/rrhh/loading.tsx`:

```tsx
import { EsqueletoPagina } from '@/components/ui/esqueleto-pagina'

export default function Loading() {
  return <EsqueletoPagina variante="lista" />
}
```

`app/portales/rrhh/inicio/loading.tsx` — mismo archivo con `variante="tablero"`.
`app/portales/rrhh/colaboradores/[id]/loading.tsx` — mismo archivo con `variante="ficha"`.
`app/portales/seguros/loading.tsx` — mismo archivo con `variante="lista"`.

- [ ] **Step 2: Error de RRHH y de Seguros**

`app/portales/rrhh/error.tsx`:

```tsx
'use client'

import { useEffect } from 'react'
import { ErrorDeSeccion } from '@/components/ui/error-de-seccion'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[rrhh] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <ErrorDeSeccion onReintentar={reset} referencia={error.digest} contacto="avisa a Recursos Humanos o al equipo de IT" />
    </div>
  )
}
```

`app/portales/seguros/error.tsx` — igual, con `'[seguros] error de renderizado'` y `contacto="avisa al equipo de IT"`.

- [ ] **Step 3: IT Manager usa el componente compartido**

Reemplazar el cuerpo de `app/portales/it-manager/error.tsx` por:

```tsx
'use client'

import { useEffect } from 'react'
import { ErrorDeSeccion } from '@/components/ui/error-de-seccion'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[it-manager] error de renderizado', error)
  }, [error])

  return (
    <div className="p-6">
      <ErrorDeSeccion onReintentar={reset} referencia={error.digest} />
    </div>
  )
}
```

(El texto y el aspecto son los mismos que tenía; solo deja de duplicarse.)

- [ ] **Step 4: Build y tests**

Run: `npm run build && npx vitest run`
Expected: build verde y tests como antes (solo los 4 preexistentes).

- [ ] **Step 5: Commit**

```bash
git add app/portales
git commit -m "feat(ui): loading y error propios en RRHH y Seguros; IT Manager usa ErrorDeSeccion

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 13: Pasada de accesibilidad y cierre

**Files:** los que se hayan tocado en los PR 2 y 3 si algo quedó pendiente.

- [ ] **Step 1: Botones solo-icono sin nombre en lo tocado**

Run: `grep -rn "<Button[^>]*>\s*<[A-Z][A-Za-z]*\s[^>]*/>\s*</Button>" components app`
Expected: cada resultado lleva `aria-label`. Si falta, añadirlo.

- [ ] **Step 2: Iconos decorativos sin `aria-hidden` en los archivos migrados**

Run: `git diff origin/main~3 --name-only -- components app | xargs grep -n "strokeWidth" | grep -v "aria-hidden"`
Expected: sin iconos decorativos en la lista (los que tengan semántica propia se justifican en el PR).

- [ ] **Step 3: Recorrido con teclado**

En `inicio`, `mis-vacaciones` y `colaboradores/[id]`: recorrer con Tab y comprobar que cada botón muestra el anillo de foco azul y que Enter/Espacio lo activan. Anotar en el PR lo que no cumpla en vez de arreglarlo fuera de alcance.

- [ ] **Step 4: Verificar y abrir el PR 4** — verificación en worktree limpio (`N=4`), recorrido forzando un error y una carga lenta en RRHH y Seguros, push y `gh pr create` con título `feat(ui): loading y error propios por portal (paquete A, 4/4)`. Al mergear, actualizar la memoria del proyecto con el estado del paquete A y dejar abiertas las preguntas del spec (coral gris de Merlin, auditoría de contraste).

---

## Procedimiento de verificación (para las Tasks 4, 7, 11 y 13)

Después del **último commit** de la rama, con `N` el número de PR:

```bash
git status --short            # sin cambios sin commitear en lo que se verifica
git worktree add --detach "C:/Users/IT/wt-acabado-N" HEAD
cd "C:/Users/IT/wt-acabado-N"
npm ci
npm run lint
npx vitest run
npm run build
cd -
git worktree remove --force "C:/Users/IT/wt-acabado-N"
```

El worktree va **fuera de OneDrive** a propósito: OneDrive sincroniza `.git` con retraso y ha dejado worktrees viejos imposibles de borrar. Resultado esperado: lint en cero; vitest verde salvo los 4 tests de `rrhh/edicion` que ya fallan en `main`; build verde. Si el `build` falla con TS2589 donde `tsc` salía limpio, es el caso conocido: arreglar el tipo, no saltarse el build.

## Self-review

- **Cobertura del spec**: §4.1 `Button` → Task 1; §4.2 `EstadoVacio` → Task 2; §4.3 raíz y componente de error → Task 3, por portal → Task 12; §4.4 accesibilidad → regla 7, Tasks 8 y 13; §5 cuatro PRs → secciones PR 1–4; §6 pruebas → tests de las Tasks 1, 2, 3 y 10 y recorridos visuales; guardián → Task 10; §7 fuera de alcance → Global Constraints.
- **Desvíos** documentados arriba y reflejados en el spec (Task 0).
- **Tipos consistentes**: `Button`, `clasesBoton`, `ErrorDeSeccion({ onReintentar, contacto, referencia })`, `EsqueletoPagina({ variante })`, `EstadoVacio({ icono, titulo, texto, accion, className })`, `buscarRecetas`, `lineaTieneRecetaDeBoton` se usan con las mismas firmas en todas las tareas.
- **Lo que depende del terreno y queda para el ejecutor**, sin inventar: la línea exacta de cada botón puede haberse movido; los candidatos a `EstadoVacio` se juzgan archivo por archivo con la regla 8; el `aria-label` del botón de `users-view.tsx:220` se redacta leyendo su contexto.
