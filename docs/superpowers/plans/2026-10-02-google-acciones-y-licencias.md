# Acciones de cuenta y licencias de Google — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el operador decida en el portal lo mismo que decide en la consola de Google — cómo es la contraseña, si se fuerza el cambio, por qué se suspende una cuenta — y que pueda asignar y quitar licencias de Google sin salir de IT Manager.

**Architecture:** Se extienden las Server Actions que ya existen en `lib/it-manager/google-actions.ts` con parámetros nuevos de valor por defecto seguro, y el componente `acciones-cuenta.tsx` gana formularios con el mismo patrón que ya usa el alta. Para licencias, Google sigue siendo la verdad de quién tiene qué y el portal guarda lo que Google no expone (puestos comprados y costo) en su tabla `licenses`, enlazada por una columna nueva al SKU.

**Tech Stack:** Next.js 16 (App Router, Server Actions), TypeScript, zod 4, Supabase (service role), vitest, Admin SDK Directory API v1, Enterprise License Manager API v1.

**Spec:** `docs/superpowers/specs/2026-10-02-google-acciones-y-licencias-design.md`

## Global Constraints

- **Español** en toda la interfaz, los mensajes de error y los comentarios de código.
- **Sin dependencias nuevas.** `google-auth-library` sigue siendo la única que este proyecto agregó.
- **Los valores por defecto los pone el SERVIDOR, no el formulario.** `contrasena` ausente ⇒ se genera; `cambiarAlIngresar` ausente ⇒ `true`. Para no forzar el cambio hay que mandar `false` explícito.
- **La contraseña y los códigos no se persisten ni se loguean.** El registro anota el MODO, nunca el secreto.
- **El candado de super admins no se toca:** toda escritura sobre una cuenta existente pasa por `cuentaExistente`, que rechaza `isAdmin || isDelegatedAdmin`.
- **El ámbito de empresa se aplica en toda lectura y escritura.** Las consultas a tablas con empresa van por `clienteConAmbito`, nunca `.from()` directo — el guardián `lib/empresas/tablas.test.ts` lo verifica y ahora también mira `app/` y los `.tsx`.
- **No se exporta nada que no sea una Server Action desde un módulo `'use server'`.** `lib/it-manager/actions.ts` y `google-actions.ts` empiezan con esa directiva: un helper compartido va a su propio módulo con `import 'server-only'`, como `lib/it-manager/activity.ts`.
- Tests de componentes con `// @vitest-environment jsdom` como PRIMERA línea.
- Verificación de cada tarea: `npx vitest run <archivo>` y `npx tsc --noEmit` **pelado** (sin pipe a `head`, que enmascara el código de salida). Antes de cerrar la rama: `rm -rf .next && npm run build`, `npx vitest run` completo y `npx eslint .`.

> **Línea base conocida:** `npm test` en `main` da **1918 pasan / 4 fallan**. Los 4 son de `lib/rrhh/edicion*` y son preexistentes. Cualquier otro fallo es tuyo.

## Review Focus

1. **`total_units` declarado MENOR que lo comprado de verdad.** El portal diría "no quedan puestos" y bloquearía una asignación que Google sí aceptaría. El operador tiene que poder intentarla igual — el portal informa, Google decide. → test en Task 11.
2. **Contraseña escrita con solo espacios.** Tiene que rechazarse en el servidor antes de salir a Google, con un mensaje propio y no un 400 traducido. → test en Task 1.
3. **Una licencia sin `google_sku_id`.** Es la mayoría (Adobe, Microsoft). El módulo no debe mostrarle consumo ni romper al intentar contarlo. → test en Task 13.
4. **Suspender con "liberar licencia" marcada a alguien que no tiene ninguna.** No es un error: la casilla no hace nada y el resultado lo dice. → test en Task 12.
5. **Dos empresas con el mismo SKU.** El índice es por empresa, así que es válido y no debe rechazarse; y el conteo de asignadas no puede mezclarlas. → test en Task 6 (el índice, contra Postgres real) y por construcción en Task 13 (cada empresa cuenta sobre su propio tenant).

---

## Estructura de archivos

**Crear:**

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261002000000_licencias_google_sku.sql` | La columna y su índice parcial |
| `lib/google/licencias-escritura.ts` + test | Asignar y quitar asignaciones en Google |

**Modificar:**

| Archivo | Cambio |
|---|---|
| `lib/it-manager/google-actions.ts` | Parámetros de contraseña, nota al suspender, acciones de licencia |
| `components/it-manager/google/acciones-cuenta.tsx` | Formularios de contraseña y suspensión, botón de sesiones, botones de licencia |
| `lib/google/licencias.ts` | `asignacionesDeTenant` devuelve también el `skuId` |
| `app/api/it-manager/google/usuario/route.ts` | Se adapta a la forma nueva |
| `lib/google/tipos.ts` | Dos `AccionGoogle` nuevas |
| `lib/google/permisos.ts` | Las dos acciones, solo para `admin` |
| `lib/it-manager/types.ts` | `License.google_sku_id` |
| `lib/it-manager/schemas.ts` | `google_sku_id` en `licenciaCampos` |
| `components/it-manager/licenses-view.tsx` | Selector de SKU y consumo real |
| `docs/google-workspace-configuracion.md` | Qué cambia para quien configura |

---

### Task 1: Las opciones de contraseña en el servidor

**Files:**
- Modify: `lib/it-manager/google-actions.ts` (`resetearGoogle` en :316, `altaGoogle` en :106)
- Test: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `generarContrasena()` de `@/lib/google/contrasena`, `cuentaExistente(employeeId, ambito)`, `logActivity(db, empresaId, actor, type, description, ids)`
- Produces: `resetearGoogle({ employeeId, contrasena?, cambiarAlIngresar? })` y `altaGoogle({ employeeId, correo, ou?, contrasena?, cambiarAlIngresar? })`, los dos devolviendo además `generada: boolean` en `data`

- [ ] **Step 1: Escribir los tests que fallan**

Agregar a `lib/it-manager/google-actions.test.ts`, dentro del `describe('resetearGoogle', …)` que ya existe:

```ts
  it('con una contraseña escrita, la manda tal cual y no genera otra', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#' })

    expect(res.data?.contrasena).toBe('Elegida-123#')
    expect(res.data?.generada).toBe(false)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: 'Elegida-123#',
      changePasswordAtNextLogin: true,
    })
  })

  // Review Focus 2: el servidor pone el mensaje, no un 400 traducido de Google.
  it('rechaza una contraseña de puros espacios antes de salir a Google', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: '   ' })

    expect(res.error).toContain('contraseña')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('sin contraseña genera una de 16 y lo dice', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })

    expect(res.data?.contrasena).toHaveLength(16)
    expect(res.data?.generada).toBe(true)
  })

  it('cambiarAlIngresar false se propaga a Google', async () => {
    await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: false })

    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: 'Elegida-123#',
      changePasswordAtNextLogin: false,
    })
  })

  // El default lo pone el SERVIDOR: omitirlo tiene que dar el camino seguro.
  it('omitir cambiarAlIngresar fuerza el cambio igual', async () => {
    await resetearGoogle({ employeeId: 'emp-1' })

    expect(actualizarUsuario).toHaveBeenCalledWith(
      expect.anything(), 'ana.paz@mpl.hn',
      expect.objectContaining({ changePasswordAtNextLogin: true }),
    )
  })

  it('el registro anota el modo, y nunca la contraseña', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: false })

    const texto = JSON.stringify(logActivity.mock.calls)
    expect(texto).not.toContain('Elegida-123#')
    expect(texto).toContain('escrita a mano')
    expect(texto).toContain('sin cambio obligatorio')
    expect(res.error).toBeUndefined()
  })
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL — los casos nuevos, porque `resetearGoogle` ignora los parámetros.

- [ ] **Step 3: Escribir el helper de modo**

Agregar a `lib/it-manager/google-actions.ts`, cerca de los otros helpers internos:

```ts
/**
 * Resuelve la contraseña y describe el modo elegido.
 *
 * Los dos valores por defecto los pone ACÁ, no el formulario: un cliente que omita el dato
 * obtiene el camino seguro, y para aflojarlo hay que pedirlo explícito.
 *
 * El texto no es decoración: es lo único que queda en la bitácora sobre una elección que puede
 * dejar al operador conociendo una contraseña que la persona va a seguir usando.
 */
function resolverContrasena(
  escrita: string | undefined,
  cambiarAlIngresar: boolean | undefined,
): { error: string } | { contrasena: string; generada: boolean; cambiar: boolean; modo: string } {
  const cambiar = cambiarAlIngresar ?? true
  const limpia = escrita?.trim()

  if (escrita !== undefined && !limpia) {
    return { error: 'La contraseña no puede estar vacía. Dejá el campo sin tocar si querés que se genere una.' }
  }

  const generada = !limpia
  const contrasena = limpia ?? generarContrasena()
  const modo =
    `${generada ? 'generada' : 'escrita a mano'}, ` +
    `${cambiar ? 'con cambio obligatorio' : 'sin cambio obligatorio'}`

  return { contrasena, generada, cambiar, modo }
}
```

- [ ] **Step 4: Usarlo en `resetearGoogle`**

Reemplazar el cuerpo de `resetearGoogle` (`lib/it-manager/google-actions.ts:316`) por:

```ts
export async function resetearGoogle(entrada: {
  employeeId: string
  contrasena?: string
  cambiarAlIngresar?: boolean
}): Promise<ResultadoCon<{ correo: string; contrasena: string; generada: boolean }>> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('resetear')

    const elegida = resolverContrasena(entrada.contrasena, entrada.cambiarAlIngresar)
    if ('error' in elegida) return { error: elegida.error }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, {
      password: elegida.contrasena,
      changePasswordAtNextLogin: elegida.cambiar,
    })

    // Se registra el HECHO y el MODO, nunca el secreto.
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_password_reset',
      `Contraseña de Google restablecida: ${ctx.correo} (${elegida.modo})`,
      { employeeId: ctx.empleado.id },
    )
    await revalidate()

    return { data: { correo: ctx.correo, contrasena: elegida.contrasena, generada: elegida.generada } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
```

Nota el orden: la validación va **antes** de `cuentaExistente`, para no gastar una llamada a Google por una contraseña vacía.

- [ ] **Step 5: Lo mismo en `altaGoogle`**

En `altaGoogle` (`:106`), agregar `contrasena?: string` y `cambiarAlIngresar?: boolean` a su `entrada`, llamar a `resolverContrasena` justo después del guard, y pasar los dos valores a `crearUsuario`:

```ts
    await crearUsuario(tenant, {
      correo,
      nombre: empleado.first_name,
      apellido: empleado.last_name,
      contrasena: elegida.contrasena,
      ou: entrada.ou?.trim() || tenant.ou_por_defecto,
      cambiarAlIngresar: elegida.cambiar,
    })
```

Eso obliga a que `crearUsuario` en `lib/google/directorio.ts` acepte el dato en vez de fijar `changePasswordAtNextLogin: true`:

```ts
export interface DatosAlta {
  correo: string
  nombre: string
  apellido: string
  contrasena: string
  ou: string
  cambiarAlIngresar: boolean
}
```

y en su cuerpo `changePasswordAtNextLogin: datos.cambiarAlIngresar`. Actualizar también el test de `directorio.test.ts` que afirma el cuerpo del POST, para que pase `cambiarAlIngresar: true` y siga esperando `changePasswordAtNextLogin: true`.

Y su `data` suma `generada`, y su descripción en la bitácora el modo, igual que el reseteo.

- [ ] **Step 6: Correr y ver que pasan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts lib/google/directorio.test.ts`
Expected: PASS.

- [ ] **Step 7: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sin salida.

- [ ] **Step 8: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts lib/google/directorio.ts lib/google/directorio.test.ts
git commit -m "feat(google): contrasena escrita a mano y cambio obligatorio opcional"
```

---

### Task 2: El formulario de contraseña

**Files:**
- Modify: `components/it-manager/google/acciones-cuenta.tsx`
- Test: `components/it-manager/google/acciones-cuenta.test.tsx`

**Interfaces:**
- Consumes: `resetearGoogle({ employeeId, contrasena?, cambiarAlIngresar? })` de la Task 1
- Produces: el estado `formContrasena` y el formulario; nada que consuman otras tareas

- [ ] **Step 1: Escribir los tests**

Agregar a `components/it-manager/google/acciones-cuenta.test.tsx`:

```tsx
describe('formulario de contraseña', () => {
  beforeEach(() => {
    resetearGoogle.mockResolvedValue({
      data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%', generada: true },
    })
  })

  it('abre el formulario en vez de resetear de una', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(screen.getByRole('button', { name: /^restablecer$/i })).toBeTruthy()
    expect(resetearGoogle).not.toHaveBeenCalled()
  })

  it('arranca en generar automáticamente y sin campo de texto', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect((screen.getByRole('radio', { name: /generar autom/i }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByLabelText(/contraseña nueva/i)).toBeNull()
    expect((screen.getByRole('checkbox', { name: /cambie al iniciar/i }) as HTMLInputElement).checked).toBe(true)
  })

  it('al elegir escribir una aparece el campo y lo escrito llega a la acción', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('radio', { name: /escribir una/i }))

    await user.type(screen.getByLabelText(/contraseña nueva/i), 'Elegida-123#')
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(resetearGoogle).toHaveBeenCalledWith({
      employeeId: 'emp-1', contrasena: 'Elegida-123#', cambiarAlIngresar: true,
    })
  })

  it('destildar el cambio obligatorio manda false', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('checkbox', { name: /cambie al iniciar/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(resetearGoogle).toHaveBeenCalledWith(
      expect.objectContaining({ cambiarAlIngresar: false }),
    )
  })

  // §4.4: mostrarle con "guardalo, no se vuelve a ver" algo que acaba de tipear entrena a
  // ignorar ese aviso.
  it('si la escribió el operador, NO muestra la tarjeta de secreto', async () => {
    resetearGoogle.mockResolvedValue({
      data: { correo: 'ana.paz@mpl.hn', contrasena: 'Elegida-123#', generada: false },
    })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('radio', { name: /escribir una/i }))
    await user.type(screen.getByLabelText(/contraseña nueva/i), 'Elegida-123#')
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    await screen.findByText(/contraseña restablecida/i)
    expect(screen.queryByText(/no se vuelve a mostrar/i)).toBeNull()
  })

  it('si la generó el portal, sí la muestra una vez', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))
    await user.click(screen.getByRole('button', { name: /^restablecer$/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
    expect(screen.getByText(/no se vuelve a mostrar/i)).toBeTruthy()
  })
})
```

> `user-event.type` hace clic antes de escribir, así que el campo tiene que estar visible cuando se lo llama — por eso el clic en el radio va primero.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/acciones-cuenta.test.tsx`
Expected: FAIL — no existe el formulario.

- [ ] **Step 3: Implementar**

En `acciones-cuenta.tsx`, agregar el estado junto a `formAlta`:

```tsx
  /** El formulario del reseteo. `null` mientras está cerrado. */
  const [formContrasena, setFormContrasena] = useState<
    { modo: 'generar' | 'escribir'; contrasena: string; cambiar: boolean } | null
  >(null)
```

El botón "Restablecer contraseña" pasa a abrirlo en vez de ejecutar:

```tsx
            onClick={() => { setError(null); setAviso(null); setFormContrasena({ modo: 'generar', contrasena: '', cambiar: true }) }}
```

Y el formulario, renderizado cuando `formContrasena` no es nulo:

```tsx
      {formContrasena && (
        <div className="rounded border border-brand-10 p-3 space-y-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="modo-contrasena" checked={formContrasena.modo === 'generar'}
              onChange={() => setFormContrasena({ ...formContrasena, modo: 'generar' })} />
            Generar automáticamente
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="modo-contrasena" checked={formContrasena.modo === 'escribir'}
              onChange={() => setFormContrasena({ ...formContrasena, modo: 'escribir' })} />
            Escribir una
          </label>

          {formContrasena.modo === 'escribir' && (
            <label className="block">
              <span className="text-ink-60">Contraseña nueva</span>
              <input type="text" value={formContrasena.contrasena}
                onChange={e => setFormContrasena({ ...formContrasena, contrasena: e.target.value })}
                className="mt-1 w-full border border-brand-10 rounded-sm px-2 py-1" />
            </label>
          )}

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={formContrasena.cambiar}
              onChange={e => setFormContrasena({ ...formContrasena, cambiar: e.target.checked })} />
            Pedir que la cambie al iniciar sesión
          </label>

          <div className="flex gap-2">
            <button type="button" disabled={pendiente}
              onClick={() => correr(
                () => resetearGoogle({
                  employeeId,
                  ...(formContrasena.modo === 'escribir' ? { contrasena: formContrasena.contrasena } : {}),
                  cambiarAlIngresar: formContrasena.cambiar,
                }),
                'Contraseña temporal',
                () => setFormContrasena(null),
              )}
              className="bg-brand-hover hover:bg-brand text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
              Restablecer
            </button>
            <button type="button" onClick={() => setFormContrasena(null)}
              className="px-4 py-2 rounded-sm border border-brand-10">
              Cancelar
            </button>
          </div>
        </div>
      )}
```

- [ ] **Step 4: Que la tarjeta de secreto respete `generada`**

En `correr`, la rama que fija el secreto pasa a mirar el dato nuevo. Reemplazar:

```ts
      const data = res.data as
        { contrasena?: string; codigos?: string[]; correo?: string; correoFicha?: string; generada?: boolean } | undefined

      // §4.4: una contraseña que escribió el operador NO se le muestra de vuelta con el aviso de
      // "guardala, no se vuelve a ver": ya la sabe, y el aviso pierde fuerza para cuando importa.
      const esSecreto = data?.generada !== false
      const valores = data?.contrasena && esSecreto ? [data.contrasena] : data?.codigos
```

Cuando no hay secreto que mostrar, la acción cae en `alRefrescar()` como cualquier otra, y el éxito se ve porque la ficha se actualiza. Agregar además un mensaje breve de confirmación para ese caso, que es lo que el test busca con `/contraseña restablecida/i`:

```tsx
      if (data?.contrasena && !esSecreto) setAviso(`Contraseña restablecida para ${data.correo}.`)
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run components/it-manager/`
Expected: PASS, incluidos los tests que ya existían del componente y del panel.

- [ ] **Step 6: Verificar tipos y lint**

Run: `npx tsc --noEmit` y `npx eslint components/it-manager/google/acciones-cuenta.tsx components/it-manager/google/acciones-cuenta.test.tsx`
Expected: los dos sin salida.

- [ ] **Step 7: Commit**

```bash
git add components/it-manager/google/acciones-cuenta.tsx components/it-manager/google/acciones-cuenta.test.tsx
git commit -m "feat(google): formulario de contrasena con modo y cambio obligatorio"
```

---

### Task 3: La nota al suspender, en el servidor

**Files:**
- Modify: `lib/it-manager/google-actions.ts` (`suspenderGoogle` en :232)
- Test: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `cuentaExistente`, `logActivity`
- Produces: `suspenderGoogle({ employeeId, nota, cerrarSesiones? })` — `nota` es **obligatoria**

- [ ] **Step 1: Escribir los tests**

```ts
  it('la nota entra en la descripción del registro', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció el 30/09' })

    expect(res.success).toBe(true)
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_user_suspend',
      expect.stringContaining('Renunció el 30/09'), { employeeId: 'emp-1' },
    )
  })

  it('sin nota no suspende', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: '   ' })

    expect(res.error).toContain('motivo')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })
```

Y actualizar las llamadas a `suspenderGoogle` de los tests que ya existen para que pasen una `nota`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL — `nota` no existe.

- [ ] **Step 3: Implementar**

En `suspenderGoogle`, agregar `nota: string` a la entrada y validarla antes de tocar Google:

```ts
    const nota = entrada.nota?.trim()
    if (!nota) {
      return { error: 'Escribí el motivo de la suspensión: queda en el historial y es lo que explica por qué se hizo.' }
    }
```

Y la descripción pasa a llevarla:

```ts
      `Cuenta de Google suspendida: ${ctx.correo} — ${nota}`,
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sin salida. (Va a marcar el llamador del componente hasta la Task 4; si marca algo más, es tuyo.)

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts
git commit -m "feat(google): la suspension exige un motivo y lo deja en el historial"
```

---

### Task 4: El formulario de suspensión

**Files:**
- Modify: `components/it-manager/google/acciones-cuenta.tsx`
- Test: `components/it-manager/google/acciones-cuenta.test.tsx`

**Interfaces:**
- Consumes: `suspenderGoogle({ employeeId, nota, cerrarSesiones? })` de la Task 3
- Produces: el estado `formSuspender`

- [ ] **Step 1: Escribir los tests**

```tsx
describe('formulario de suspensión', () => {
  it('no suspende de un clic: abre el formulario', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect(suspenderGoogle).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/motivo/i)).toBeTruthy()
  })

  it('el botón de confirmar está deshabilitado sin motivo', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect((screen.getByRole('button', { name: /^confirmar suspensión$/i }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('con motivo, suspende y lo manda', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))
    await user.type(screen.getByLabelText(/motivo/i), 'Renunció el 30/09')
    await user.click(screen.getByRole('button', { name: /^confirmar suspensión$/i }))

    expect(suspenderGoogle).toHaveBeenCalledWith(
      expect.objectContaining({ employeeId: 'emp-1', nota: 'Renunció el 30/09' }),
    )
  })

  // §5.3: la casilla viene marcada, pero el texto tiene que estar igual — la casilla sola no
  // explica por qué importa.
  it('el formulario dice que suspender no libera la licencia', async () => {
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /suspender cuenta/i }))

    expect(screen.getByText(/se sigue cobrando igual/i)).toBeTruthy()
  })

  it('al reactivar avisa que la licencia no vuelve sola', async () => {
    reactivarGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, suspendido: true }} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /reactivar cuenta/i }))

    expect(await screen.findByText(/la licencia no vuelve sola/i)).toBeTruthy()
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/acciones-cuenta.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar el formulario**

Estado nuevo:

```tsx
  /** El formulario de la suspensión. `null` mientras está cerrado. */
  const [formSuspender, setFormSuspender] = useState<{ nota: string; liberar: boolean } | null>(null)
```

El botón de suspender abre en vez de ejecutar, y el formulario:

```tsx
      {formSuspender && (
        <div className="rounded border border-red-200 bg-red-50 p-3 space-y-3 text-sm">
          <label className="block">
            <span className="text-ink-80">Motivo de la suspensión</span>
            <textarea value={formSuspender.nota} rows={2}
              onChange={e => setFormSuspender({ ...formSuspender, nota: e.target.value })}
              className="mt-1 w-full border border-red-200 rounded-sm px-2 py-1" />
          </label>

          <label className="flex items-start gap-2">
            <input type="checkbox" checked={formSuspender.liberar} className="mt-1"
              onChange={e => setFormSuspender({ ...formSuspender, liberar: e.target.checked })} />
            <span>
              Liberar la licencia
              <span className="block text-xs text-ink-60">
                Suspender por sí solo no la libera: se sigue cobrando igual que una cuenta activa.
              </span>
            </span>
          </label>

          <div className="flex gap-2">
            <button type="button" disabled={pendiente || !formSuspender.nota.trim()}
              onClick={() => correr(
                () => suspenderGoogle({
                  employeeId, nota: formSuspender.nota, cerrarSesiones: true,
                  liberarLicencia: formSuspender.liberar,
                }),
                undefined,
                () => setFormSuspender(null),
              )}
              className="bg-red-700 hover:bg-red-800 text-ink-0 font-semibold px-4 py-2 rounded-sm disabled:opacity-40">
              Confirmar suspensión
            </button>
            <button type="button" onClick={() => setFormSuspender(null)}
              className="px-4 py-2 rounded-sm border border-red-200">
              Cancelar
            </button>
          </div>
        </div>
      )}
```

> `liberarLicencia` todavía no existe en la acción — lo agrega la Task 12. Hasta entonces TypeScript lo va a marcar: **dejalo fuera de la llamada en esta tarea** y agregalo ahí. El resto del formulario queda igual.

- [ ] **Step 4: El aviso al reactivar**

En el botón de reactivar, el tercer argumento de `correr`:

```tsx
                () => setAviso('La cuenta quedó activa otra vez, pero la licencia no vuelve sola: si se liberó al suspenderla, hay que asignársela de nuevo.'),
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run components/it-manager/`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/it-manager/google/acciones-cuenta.tsx components/it-manager/google/acciones-cuenta.test.tsx
git commit -m "feat(google): formulario de suspension con motivo y confirmacion"
```

---

### Task 5: El botón de cerrar sesiones

**Files:**
- Modify: `components/it-manager/google/acciones-cuenta.tsx`
- Test: `components/it-manager/google/acciones-cuenta.test.tsx`

**Interfaces:**
- Consumes: `cerrarSesionesGoogle({ employeeId })`, que existe desde la Task 8 del incremento anterior y ya tiene sus tests
- Produces: nada

- [ ] **Step 1: Escribir los tests**

```tsx
describe('cerrar sesiones', () => {
  it('el técnico lo ve y lo ejecuta', async () => {
    rol.actual = 'tecnico'
    cerrarSesionesGoogleAccion.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /cerrar sesiones/i }))

    expect(cerrarSesionesGoogleAccion).toHaveBeenCalledWith({ employeeId: 'emp-1' })
  })

  // §6: sin este aviso, el operador prueba a los dos minutos, ve la sesión viva y concluye
  // que no funcionó.
  it('avisa del retardo de propagación antes de apretar', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    expect(screen.getByText(/hasta 10 minutos/i)).toBeTruthy()
    expect(screen.getByText(/una hora/i)).toBeTruthy()
  })

  it('el viewer no lo ve', () => {
    rol.actual = 'viewer'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /cerrar sesiones/i })).toBeNull()
  })
})
```

Agregar `cerrarSesionesGoogle` al bloque `vi.hoisted()` del archivo, aliasado como `cerrarSesionesGoogleAccion` para no chocar con el nombre que ya usa el mock de la API.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/acciones-cuenta.test.tsx`
Expected: FAIL — no hay botón.

- [ ] **Step 3: Implementar**

Junto a los otros botones:

```tsx
        {puede('cerrar_sesiones') && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => cerrarSesionesGoogle({ employeeId }))}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Cerrar sesiones en todos los dispositivos
          </button>
        )}
```

Y el aviso, junto a los otros textos explicativos:

```tsx
      {puede('cerrar_sesiones') && (
        <p className="text-xs text-ink-60">
          Cerrar sesiones también restablece las cookies de inicio — en Google es la misma
          operación. Google tarda hasta 10 minutos en propagarlo, y hasta una hora en las sesiones
          de Gmail: que la sesión siga viva un rato después no significa que haya fallado.
        </p>
      )}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run components/it-manager/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/it-manager/google/acciones-cuenta.tsx components/it-manager/google/acciones-cuenta.test.tsx
git commit -m "feat(google): boton de cerrar sesiones con el aviso de propagacion"
```

---

### Task 6: La columna del SKU

**Files:**
- Create: `supabase/migrations/20261002000000_licencias_google_sku.sql`
- Modify: `lib/it-manager/types.ts` (interfaz `License`), `lib/it-manager/schemas.ts` (`licenciaCampos` en :143)
- Test: `lib/it-manager/schemas.test.ts`

**Interfaces:**
- Consumes: la tabla `licenses`, que ya tiene `total_units`, `cost_per_unit`, `billing_cycle`, `renewal_date` y `empresa_id`
- Produces: `License.google_sku_id: string | null` y el campo en los dos esquemas zod

- [ ] **Step 1: Escribir la migración**

```sql
-- Enlace entre una licencia del portal y su SKU de Google.
-- Ver docs/superpowers/specs/2026-10-02-google-acciones-y-licencias-design.md §7.3

alter table licenses add column if not exists google_sku_id text;

comment on column licenses.google_sku_id is
  'SKU de Google Workspace al que corresponde esta licencia. NULL para proveedores que no son Google, que son la mayoría. El producto no se guarda: hoy siempre es Google-Apps.';

-- Índice PARCIAL: un unique común trataría a todos los NULL como colisión en algunos motores, y
-- acá la mayoría de los renglones van a ser nulos. Sin esta restricción, dos licencias de la misma
-- empresa podrían apuntar al mismo SKU y el conteo de asignadas se duplicaría contra un total
-- declarado que no se duplica.
create unique index if not exists licenses_google_sku_por_empresa
    on licenses (empresa_id, google_sku_id)
 where google_sku_id is not null;
```

- [ ] **Step 2: Probarla con Docker Postgres**

```bash
docker run --rm -d --name pg-sku -e POSTGRES_PASSWORD=x -p 55433:5432 postgres:16
```

Cargar un fixture mínimo con `rrhh_empresas` y `licenses`, correr la migración **tres veces** (es idempotente), y probar el camino que el índice existe para impedir: insertar dos licencias de la MISMA empresa con el mismo `google_sku_id` debe fallar; dos de empresas DISTINTAS con el mismo SKU debe pasar; y dos de la misma empresa con `google_sku_id` nulo también debe pasar. Bajar el contenedor al terminar.

- [ ] **Step 3: Agregar el campo al tipo**

En `lib/it-manager/types.ts`, dentro de `interface License`:

```ts
  /**
   * SKU de Google al que corresponde esta licencia, o `null`.
   *
   * Es el puente entre lo que el operador declara (cuántos puestos compró, cuánto cuestan) y lo
   * que Google sabe (quién los tiene). Sin él, el módulo de Licencias no puede mostrar consumo
   * real. Ver §7.3 del diseño.
   */
  google_sku_id: string | null
```

- [ ] **Step 4: Agregarlo al esquema zod**

En `lib/it-manager/schemas.ts`, dentro de `licenciaCampos`:

```ts
  google_sku_id: z.union([z.literal(''), z.null(), texto(60)]).transform(v => (v === '' ? null : v)),
```

y su default en `licenciaCrearSchema`:

```ts
  google_sku_id: licenciaCampos.google_sku_id.default(null),
```

> Va en `licenciaCampos` y el default aparte, como el resto: en zod 4 `.partial()` conserva los `.default()`, así que un esquema de edición con defaults rellenaría campos ausentes y pisaría la fila. Es la regla que este archivo ya documenta arriba.

- [ ] **Step 5: Escribir el test del esquema**

En `lib/it-manager/schemas.test.ts`:

```ts
  it('la licencia acepta un SKU de Google y la cadena vacía se guarda como null', () => {
    const conSku = licenciaCrearSchema.safeParse({ name: 'Workspace', google_sku_id: '1010020020' })
    expect(conSku.success && conSku.data.google_sku_id).toBe('1010020020')

    const vacio = licenciaCrearSchema.safeParse({ name: 'Adobe', google_sku_id: '' })
    expect(vacio.success && vacio.data.google_sku_id).toBeNull()

    const ausente = licenciaCrearSchema.safeParse({ name: 'Adobe' })
    expect(ausente.success && ausente.data.google_sku_id).toBeNull()
  })

  // La regla de este archivo: el esquema de edición NO rellena lo que no se mandó.
  it('editar sin tocar el SKU no lo pisa', () => {
    const r = licenciaEditarSchema.safeParse({ name: 'Otro nombre' })
    expect(r.success && 'google_sku_id' in r.data).toBe(false)
  })
```

- [ ] **Step 6: Correr y verificar**

Run: `npx vitest run lib/it-manager/schemas.test.ts` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/20261002000000_licencias_google_sku.sql lib/it-manager/types.ts lib/it-manager/schemas.ts lib/it-manager/schemas.test.ts
git commit -m "feat(licencias): columna google_sku_id con indice parcial por empresa"
```

---

### Task 7: `asignacionesDeTenant` devuelve también el SKU

**Files:**
- Modify: `lib/google/licencias.ts` (:38), `app/api/it-manager/google/usuario/route.ts` (:66)
- Test: `lib/google/licencias.test.ts`

**Interfaces:**
- Produces: `asignacionesDeTenant(tenant): Promise<Map<string, { skuId: string; skuName: string }>>` — correo en minúsculas → SKU

- [ ] **Step 1: Escribir los tests**

Reemplazar las aserciones de `lib/google/licencias.test.ts` que esperan un string por la forma nueva, y agregar:

```ts
  it('devuelve el id del SKU además del nombre', async () => {
    fetchMock.mockResolvedValue(ok({
      items: [{ userId: 'Ana.Paz@MPL.hn', skuId: '1010020020', skuName: 'Enterprise Plus' }],
    }))

    const mapa = await asignacionesDeTenant(TENANT)

    expect(mapa.get('ana.paz@mpl.hn')).toEqual({ skuId: '1010020020', skuName: 'Enterprise Plus' })
  })

  it('un item sin skuName no pierde el id', async () => {
    fetchMock.mockResolvedValue(ok({ items: [{ userId: 'a@mpl.hn', skuId: '1010020020' }] }))

    expect(await asignacionesDeTenant(TENANT)).toEqual(
      new Map([['a@mpl.hn', { skuId: '1010020020', skuName: '' }]]),
    )
  })
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/licencias.test.ts`
Expected: FAIL — hoy devuelve un string.

- [ ] **Step 3: Implementar**

```ts
/** Lo que Google sabe de la licencia de una persona. */
export interface SkuAsignado {
  skuId: string
  skuName: string
}
```

El tipo de la caché y del mapa pasan a `Map<string, SkuAsignado>`, y dentro del bucle:

```ts
      for (const item of pagina.items ?? []) {
        mapa.set(item.userId.toLowerCase(), { skuId: item.skuId ?? '', skuName: item.skuName ?? '' })
      }
```

con el tipo de la respuesta ampliado a `{ userId: string; skuId?: string; skuName?: string }[]`.

- [ ] **Step 4: Adaptar el único consumidor**

En `app/api/it-manager/google/usuario/route.ts:66`, donde hoy hace `licencias.get(correo) ?? null`:

```ts
      licencia: licencias.get(correo)?.skuName ?? null,
```

- [ ] **Step 5: Correr y verificar**

Run: `npx vitest run lib/google/licencias.test.ts` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 6: Commit**

```bash
git add lib/google/licencias.ts lib/google/licencias.test.ts app/api/it-manager/google/usuario/route.ts
git commit -m "feat(google): las asignaciones traen el id del SKU, no solo el nombre"
```

---

### Task 8: Asignar y quitar en Google

**Files:**
- Create: `lib/google/licencias-escritura.ts`
- Test: `lib/google/licencias-escritura.test.ts`

**Interfaces:**
- Consumes: `tokenPara(tenant)` de `./cliente`, `leerFallo`/`traducirError` de `./errores`, `ErrorGoogle` de `./directorio`
- Produces: `asignarLicencia(tenant, skuId, correo): Promise<void>` y `quitarLicencia(tenant, skuId, correo): Promise<void>`

> Va en un módulo aparte y no en `licencias.ts` a propósito: ese archivo tiene como contrato **no lanzar nunca**, porque la licencia es dato accesorio de una pantalla. Estas dos sí tienen que lanzar — son acciones que el operador pidió y cuyo fallo tiene que verse.

- [ ] **Step 1: Escribir los tests**

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import { asignarLicencia, quitarLicencia } from './licencias-escritura'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const ok = () => ({ ok: true, status: 200, json: async () => ({}) }) as unknown as Response
const falla = (status: number, cuerpo: unknown) =>
  ({ ok: false, status, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => vi.unstubAllGlobals())

describe('asignarLicencia', () => {
  it('manda POST con el userId en el cuerpo', async () => {
    fetchMock.mockResolvedValue(ok())

    await asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/1010020020/user')
    expect((init as RequestInit).method).toBe('POST')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ userId: 'ana.paz@mpl.hn' })
  })

  // Review Focus 1: el rechazo por falta de puestos tiene que explicar que el total del portal
  // es declarado y puede estar viejo.
  it('el rechazo por falta de puestos nombra el total declarado', async () => {
    fetchMock.mockResolvedValue(falla(412, {
      error: { code: 412, message: 'Precondition failed', errors: [{ reason: 'conditionNotMet' }] },
    }))

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/puestos/i)
  })

  it('cualquier otro error llega con el texto crudo de Google', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))

    await expect(asignarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn'))
      .rejects.toThrowError(/Boom/)
  })
})

describe('quitarLicencia', () => {
  it('manda DELETE con el correo escapado en la ruta', async () => {
    fetchMock.mockResolvedValue(ok())

    await quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/1010020020/user/ana.paz%40mpl.hn')
    expect((init as RequestInit).method).toBe('DELETE')
  })

  it('quitar una licencia que no tiene no es un error', async () => {
    fetchMock.mockResolvedValue(falla(404, {
      error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] },
    }))

    await expect(quitarLicencia(TENANT, '1010020020', 'ana.paz@mpl.hn')).resolves.toBeUndefined()
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/licencias-escritura.test.ts`
Expected: FAIL — no existe el módulo.

- [ ] **Step 3: Implementar**

```ts
import 'server-only'
import { tokenPara } from './cliente'
import { leerFallo, traducirError } from './errores'
import { ErrorGoogle } from './directorio'
import type { TenantGoogle } from './tipos'

/**
 * Escribir asignaciones de licencia en Google.
 *
 * Vive aparte de `licencias.ts` a propósito: ese módulo tiene como contrato NO LANZAR NUNCA,
 * porque la licencia es un dato accesorio de la ficha y del panel. Estas dos son acciones que el
 * operador pidió, y su fallo tiene que llegar a la pantalla.
 */

const BASE = 'https://licensing.googleapis.com/apps/licensing/v1'
const PRODUCTO = 'Google-Apps'

/**
 * El total de puestos del portal es DECLARADO por el operador: no hay API que diga cuántos se
 * compraron (§7.2). Así que cuando Google rechaza por falta de puestos, la causa más probable es
 * que ese número haya quedado viejo — y decirlo ahorra una hora de buscar en el lugar equivocado.
 */
const SIN_PUESTOS =
  'Google rechazó la asignación: no quedan puestos de esa licencia. El total que figura en el ' +
  'portal lo cargaste vos y puede estar desactualizado — revisá en la consola de Google cuántos ' +
  'tenés contratados y corregí el total de la licencia.'

async function pedir(tenant: TenantGoogle, ruta: string, init: RequestInit): Promise<Response> {
  const token = await tokenPara(tenant)
  return fetch(`${BASE}${ruta}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

export async function asignarLicencia(
  tenant: TenantGoogle,
  skuId: string,
  correo: string,
): Promise<void> {
  const respuesta = await pedir(tenant, `/product/${PRODUCTO}/sku/${skuId}/user`, {
    method: 'POST',
    body: JSON.stringify({ userId: correo }),
  })
  if (respuesta.ok) return

  const cuerpo = await respuesta.json().catch(() => null)
  const fallo = leerFallo(respuesta.status, cuerpo)

  // 412 es lo que devuelve Google cuando no hay puestos. Si apareciera otro código para el mismo
  // caso, se agrega acá: lo que NO se hace es tragarlo en el genérico.
  if (fallo.status === 412) throw new ErrorGoogle(412, SIN_PUESTOS)

  throw new ErrorGoogle(fallo.status, traducirError(fallo, tenant.dominio))
}

export async function quitarLicencia(
  tenant: TenantGoogle,
  skuId: string,
  correo: string,
): Promise<void> {
  const respuesta = await pedir(
    tenant,
    `/product/${PRODUCTO}/sku/${skuId}/user/${encodeURIComponent(correo)}`,
    { method: 'DELETE' },
  )
  if (respuesta.ok) return

  const cuerpo = await respuesta.json().catch(() => null)
  const fallo = leerFallo(respuesta.status, cuerpo)

  // Quitar una licencia que la persona no tiene es el resultado deseado, no un fallo: la acción
  // es idempotente a propósito, porque se la llama también desde la suspensión.
  if (fallo.status === 404) return

  throw new ErrorGoogle(fallo.status, traducirError(fallo, tenant.dominio))
}
```

- [ ] **Step 4: Correr y verificar**

Run: `npx vitest run lib/google/licencias-escritura.test.ts` y `npx tsc --noEmit`
Expected: PASS y sin salida.

> **Al hacer la verificación manual** (Task 14), comprobá el código real que Google devuelve por falta de puestos. Si no es 412, corregí esa rama con el valor observado — no lo dejes adivinado.

- [ ] **Step 5: Commit**

```bash
git add lib/google/licencias-escritura.ts lib/google/licencias-escritura.test.ts
git commit -m "feat(google): asignar y quitar licencias, con el rechazo por falta de puestos explicado"
```

---

### Task 9: Los permisos de las dos acciones nuevas

**Files:**
- Modify: `lib/google/tipos.ts` (`AccionGoogle`), `lib/google/permisos.ts` (`PERMITIDO`)
- Test: `lib/google/permisos.test.ts`

**Interfaces:**
- Produces: `AccionGoogle` suma `'asignar_licencia' | 'quitar_licencia'`; las dos solo para `admin`

- [ ] **Step 1: Escribir los tests**

En `lib/google/permisos.test.ts`, agregar a los arreglos que ya existen:

```ts
const LICENCIAS: AccionGoogle[] = ['asignar_licencia', 'quitar_licencia']

  it('solo el admin toca licencias', () => {
    for (const a of LICENCIAS) {
      expect(puedeGoogle('admin', a)).toBe(true)
      expect(puedeGoogle('tecnico', a)).toBe(false)
      expect(puedeGoogle('viewer', a)).toBe(false)
    }
  })
```

y sumar `LICENCIAS` a los recorridos de "el admin puede todo" y "el viewer no ve nada".

- [ ] **Step 2: Correr y ver que falla**

Run: `npx vitest run lib/google/permisos.test.ts`
Expected: FAIL — las acciones no existen en el tipo.

- [ ] **Step 3: Implementar**

En `lib/google/tipos.ts`, agregar a la unión `AccionGoogle`:

```ts
  | 'asignar_licencia'
  | 'quitar_licencia'
```

En `lib/google/permisos.ts`, agregarlas **solo** a `admin`:

```ts
  admin: [
    'ver', 'alta', 'suspender', 'reactivar', 'resetear', 'codigos', 'cerrar_sesiones',
    // Quitar una licencia deja a alguien sin servicio y asignarla es gasto: las dos son
    // escritura fuerte, del mismo peso que suspender. El `tecnico` las ve, no las ejecuta.
    'asignar_licencia', 'quitar_licencia',
  ],
```

- [ ] **Step 4: Correr y verificar**

Run: `npx vitest run lib/google/permisos.test.ts` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 5: Commit**

```bash
git add lib/google/tipos.ts lib/google/permisos.ts lib/google/permisos.test.ts
git commit -m "feat(google): permisos de asignar y quitar licencia, solo admin"
```

---

### Task 10: Las Server Actions de licencias

**Files:**
- Modify: `lib/it-manager/google-actions.ts`
- Test: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `asignarLicencia`/`quitarLicencia` de la Task 8, `cuentaExistente`, `logActivity`
- Produces: `asignarLicenciaGoogle({ employeeId, skuId })` y `quitarLicenciaGoogle({ employeeId, skuId })`, las dos `Promise<Resultado>`

- [ ] **Step 1: Escribir los tests**

```ts
describe('asignarLicenciaGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    asignarLicencia.mockResolvedValue(undefined)
  })

  it('asigna y lo registra con el SKU', async () => {
    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.success).toBe(true)
    expect(asignarLicencia).toHaveBeenCalledWith(expect.anything(), '1010020020', 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_license_assign',
      expect.stringContaining('1010020020'), { employeeId: 'emp-1' },
    )
  })

  it('sin skuId no sale a Google', async () => {
    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '  ' })

    expect(res.error).toContain('licencia')
    expect(asignarLicencia).not.toHaveBeenCalled()
  })

  it('el candado de super admins también aplica', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('administrador')
    expect(asignarLicencia).not.toHaveBeenCalled()
  })

  it('el error de Google llega tal cual al resultado', async () => {
    asignarLicencia.mockRejectedValue(new Error('Google rechazó la asignación: no quedan puestos'))

    const res = await asignarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.error).toContain('no quedan puestos')
  })
})

describe('quitarLicenciaGoogle', () => {
  it('quita y lo registra', async () => {
    quitarLicencia.mockResolvedValue(undefined)

    const res = await quitarLicenciaGoogle({ employeeId: 'emp-1', skuId: '1010020020' })

    expect(res.success).toBe(true)
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_license_revoke',
      expect.stringContaining('1010020020'), { employeeId: 'emp-1' },
    )
  })
})
```

Agregar `asignarLicencia` y `quitarLicencia` al `vi.hoisted()` y un `vi.mock('@/lib/google/licencias-escritura', …)`.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Agregar los tipos de actividad**

En `lib/it-manager/types.ts`, a la unión `ActivityType`:

```ts
  | 'google_license_assign'
  | 'google_license_revoke'
```

> Si `activity_log.type` tuviera un CHECK que enumere los valores, hay que extenderlo. Comprobalo con:
> `select pg_get_constraintdef(oid) from pg_constraint where conrelid='activity_log'::regclass and contype='c';`
> En la verificación del incremento anterior no había ninguno, así que lo esperable es que no haga falta nada.

Y a los dos `Record<ActivityType, …>` exhaustivos de `components/it-manager/activity-feed.tsx` y `activity-view.tsx`, que dejan de compilar si falta una clave.

- [ ] **Step 4: Implementar las acciones**

```ts
export async function asignarLicenciaGoogle(entrada: {
  employeeId: string
  skuId: string
}): Promise<Resultado> {
  try {
    const { email: actor, ambito } = await requireAccionGoogle('asignar_licencia')

    const skuId = entrada.skuId?.trim()
    if (!skuId) return { error: 'Elegí qué licencia asignar.' }

    const ctx = await cuentaExistente(entrada.employeeId, ambito)
    if ('error' in ctx) return { error: ctx.error }

    await asignarLicencia(ctx.tenant, skuId, ctx.correo)
    await logActivity(
      ctx.db, ctx.empleado.empresa_id, actor, 'google_license_assign',
      `Licencia de Google asignada: ${skuId} a ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
```

`quitarLicenciaGoogle` es la misma forma con `'quitar_licencia'`, `quitarLicencia`, `'google_license_revoke'` y la descripción `Licencia de Google quitada: ${skuId} a ${ctx.correo}`.

- [ ] **Step 5: Correr y verificar**

Run: `npx vitest run lib/it-manager/google-actions.test.ts` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts lib/it-manager/types.ts components/it-manager/activity-feed.tsx components/it-manager/activity-view.tsx
git commit -m "feat(google): acciones de asignar y quitar licencia"
```

---

### Task 11: Los botones de licencia en la ficha

**Files:**
- Modify: `components/it-manager/google/acciones-cuenta.tsx`, `components/it-manager/google/panel-cuenta.tsx`, `app/api/it-manager/google/usuario/route.ts`
- Test: `components/it-manager/google/acciones-cuenta.test.tsx`

**Interfaces:**
- Consumes: `asignarLicenciaGoogle`/`quitarLicenciaGoogle` de la Task 10
- Produces: `EstadoCuentaGoogle` suma `skuId: string | null` y `skusDisponibles: { skuId: string; skuName: string }[]`

- [ ] **Step 1: Que la ruta devuelva el SKU y la lista**

En `app/api/it-manager/google/usuario/route.ts`, donde arma la respuesta:

```ts
    const asignado = licencias.get(correo) ?? null

    // La lista de SKUs asignables se DERIVA de los que alguien ya tiene: no hay API que diga qué
    // SKUs compraste (§7.2), pero un SKU que aparece en una asignación es, por definición, uno
    // que tenés.
    const skusDisponibles = [...new Map(
      [...licencias.values()].map(s => [s.skuId, s]),
    ).values()]

    return NextResponse.json({
      // …lo que ya devolvía…
      licencia: asignado?.skuName ?? null,
      skuId: asignado?.skuId ?? null,
      skusDisponibles,
    })
```

Y los campos nuevos en `EstadoCuentaGoogle` (`panel-cuenta.tsx`):

```ts
  skuId?: string | null
  skusDisponibles?: { skuId: string; skuName: string }[]
```

- [ ] **Step 2: Escribir los tests**

```tsx
describe('licencias en la ficha', () => {
  const CON_LICENCIA = { ...ACTIVA, skuId: '1010020020', skusDisponibles: [
    { skuId: '1010020020', skuName: 'Enterprise Plus' },
    { skuId: '1010020027', skuName: 'Business Standard' },
  ] }

  it('el admin puede quitar la que tiene', async () => {
    quitarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: /quitar licencia/i }))

    expect(quitarLicenciaGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', skuId: '1010020020' })
  })

  it('sin licencia ofrece asignar, eligiendo cuál', async () => {
    asignarLicenciaGoogle.mockResolvedValue({ success: true })
    const user = userEvent.setup()
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...CON_LICENCIA, skuId: null }} alRefrescar={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText(/licencia a asignar/i), '1010020027')
    await user.click(screen.getByRole('button', { name: /asignar licencia/i }))

    expect(asignarLicenciaGoogle).toHaveBeenCalledWith({ employeeId: 'emp-1', skuId: '1010020027' })
  })

  it('el técnico no ve ninguno de los dos', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={CON_LICENCIA} alRefrescar={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /quitar licencia/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /asignar licencia/i })).toBeNull()
  })

  // Review Focus 1: el portal informa, Google decide. Nunca se bloquea por el total declarado.
  it('ofrece asignar aunque el portal crea que no quedan puestos', () => {
    rol.actual = 'admin'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...CON_LICENCIA, skuId: null }} alRefrescar={vi.fn()} />)

    expect((screen.getByRole('button', { name: /asignar licencia/i }) as HTMLButtonElement).disabled).toBe(false)
  })
})
```

- [ ] **Step 3: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/acciones-cuenta.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implementar**

```tsx
      {puede('quitar_licencia') && estado.skuId && (
        <button type="button" disabled={pendiente}
          onClick={() => correr(() => quitarLicenciaGoogle({ employeeId, skuId: estado.skuId! }))}
          className="border border-red-200 text-red-700 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
          Quitar licencia
        </button>
      )}

      {puede('asignar_licencia') && !estado.skuId && (estado.skusDisponibles?.length ?? 0) > 0 && (
        <div className="flex items-end gap-2">
          <label className="text-sm">
            <span className="block text-ink-60">Licencia a asignar</span>
            <select value={skuElegido} onChange={e => setSkuElegido(e.target.value)}
              className="mt-1 border border-brand-10 rounded-sm px-2 py-1">
              {estado.skusDisponibles!.map(s => (
                <option key={s.skuId} value={s.skuId}>{s.skuName || s.skuId}</option>
              ))}
            </select>
          </label>
          {/* El botón NUNCA se deshabilita por el total declarado en el portal: ese número lo cargó
              una persona y puede estar viejo. El portal informa, Google decide (§7.2). */}
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => asignarLicenciaGoogle({ employeeId, skuId: skuElegido }))}
            className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-3 py-1.5 rounded-sm disabled:opacity-40">
            Asignar licencia
          </button>
        </div>
      )}
```

con `const [skuElegido, setSkuElegido] = useState(estado.skusDisponibles?.[0]?.skuId ?? '')`.

- [ ] **Step 5: Correr y verificar**

Run: `npx vitest run components/it-manager/` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 6: Commit**

```bash
git add components/it-manager/google/ app/api/it-manager/google/usuario/route.ts
git commit -m "feat(google): asignar y quitar licencia desde la ficha del empleado"
```

---

### Task 12: Liberar la licencia al suspender

**Files:**
- Modify: `lib/it-manager/google-actions.ts` (`suspenderGoogle`), `components/it-manager/google/acciones-cuenta.tsx`
- Test: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `quitarLicencia` de la Task 8, `asignacionesDeTenant` de la Task 7
- Produces: `suspenderGoogle({ employeeId, nota, cerrarSesiones?, liberarLicencia? })`

- [ ] **Step 1: Escribir los tests**

```ts
  it('con liberarLicencia quita la que Google reporta', async () => {
    asignacionesDeTenant.mockResolvedValue(new Map([
      ['ana.paz@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }],
    ]))
    quitarLicencia.mockResolvedValue(undefined)

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBe(true)
    expect(quitarLicencia).toHaveBeenCalledWith(expect.anything(), '1010020020', 'ana.paz@mpl.hn')
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_license_revoke',
      expect.any(String), { employeeId: 'emp-1' },
    )
  })

  // Review Focus 4: no tener licencia no es un error.
  it('si no tiene licencia, la casilla no hace nada y no falla', async () => {
    asignacionesDeTenant.mockResolvedValue(new Map())

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.success).toBe(true)
    expect(quitarLicencia).not.toHaveBeenCalled()
  })

  // Falla parcial: la suspensión YA ocurrió y el mensaje tiene que decirlo.
  it('si el quite falla, avisa que la suspensión sí quedó', async () => {
    asignacionesDeTenant.mockResolvedValue(new Map([
      ['ana.paz@mpl.hn', { skuId: '1010020020', skuName: 'Enterprise Plus' }],
    ]))
    quitarLicencia.mockRejectedValue(new Error('Google respondió 500: Boom'))

    const res = await suspenderGoogle({ employeeId: 'emp-1', nota: 'Renunció', liberarLicencia: true })

    expect(res.error).toContain('quedó suspendida')
    expect(res.error).toContain('Boom')
  })
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Dentro de `suspenderGoogle`, después del bloque de cerrar sesiones:

```ts
    // Suspender NO libera la licencia: un suspendido se cobra igual que un activo (§5.3). Quitarla
    // es una operación aparte, y por eso deja su propio renglón en la bitácora.
    if (entrada.liberarLicencia) {
      try {
        const licencias = await asignacionesDeTenant(ctx.tenant)
        const asignada = licencias.get(ctx.correo)

        // No tener licencia es el resultado deseado, no un fallo.
        if (asignada?.skuId) {
          await quitarLicencia(ctx.tenant, asignada.skuId, ctx.correo)
          await logActivity(
            ctx.db, ctx.empleado.empresa_id, actor, 'google_license_revoke',
            `Licencia de Google liberada al suspender: ${asignada.skuId} de ${ctx.correo}`,
            { employeeId: ctx.empleado.id },
          )
        }
      } catch (e) {
        await revalidate()
        return {
          error: `La cuenta quedó suspendida, pero no se pudo liberar su licencia: ${(e as Error).message}`,
        }
      }
    }
```

- [ ] **Step 4: Conectar la casilla del formulario**

En `acciones-cuenta.tsx`, agregar `liberarLicencia: formSuspender.liberar` a la llamada que la Task 4 dejó sin ese campo.

- [ ] **Step 5: Correr y verificar**

Run: `npx vitest run lib/it-manager/ components/it-manager/` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts components/it-manager/google/acciones-cuenta.tsx
git commit -m "feat(google): liberar la licencia al suspender"
```

---

### Task 13: El consumo real en el módulo de Licencias

**Files:**
- Modify: `components/it-manager/licenses-view.tsx`, `app/portales/it-manager/licenses/page.tsx`
- Test: `components/it-manager/licenses-view.test.tsx` (crear si no existe)

**Interfaces:**
- Consumes: `License.google_sku_id` de la Task 6, `asignacionesDeTenant` de la Task 7
- Produces: el conteo por SKU en la vista

- [ ] **Step 1: Escribir el helper puro y su test**

Crear `lib/google/consumo.ts`:

```ts
import type { SkuAsignado } from './licencias'

/**
 * Cuántas asignaciones tiene cada SKU, contadas de lo que Google reporta.
 *
 * Puro: recibe el mapa y devuelve el conteo. Todo lo que decide el módulo de Licencias sobre
 * consumo sale de acá, así que se prueba sin red.
 */
export function contarPorSku(asignaciones: Map<string, SkuAsignado>): Map<string, number> {
  const cuenta = new Map<string, number>()
  for (const { skuId } of asignaciones.values()) {
    if (!skuId) continue
    cuenta.set(skuId, (cuenta.get(skuId) ?? 0) + 1)
  }
  return cuenta
}
```

`lib/google/consumo.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { contarPorSku } from './consumo'

const asignado = (skuId: string) => ({ skuId, skuName: 'X' })

describe('contarPorSku', () => {
  it('cuenta una por persona', () => {
    const r = contarPorSku(new Map([
      ['a@mpl.hn', asignado('SKU-1')],
      ['b@mpl.hn', asignado('SKU-1')],
      ['c@mpl.hn', asignado('SKU-2')],
    ]))

    expect(r.get('SKU-1')).toBe(2)
    expect(r.get('SKU-2')).toBe(1)
  })

  // Review Focus 3: la mayoría de las licencias no son de Google.
  it('un SKU que nadie tiene no aparece, y pedirlo da undefined', () => {
    const r = contarPorSku(new Map())
    expect(r.get('SKU-1')).toBeUndefined()
    expect(r.size).toBe(0)
  })

  it('ignora asignaciones sin skuId', () => {
    const r = contarPorSku(new Map([['a@mpl.hn', { skuId: '', skuName: 'X' }]]))
    expect(r.size).toBe(0)
  })
})
```

- [ ] **Step 2: Correr y verificar**

Run: `npx vitest run lib/google/consumo.test.ts`
Expected: PASS.

> **Review Focus 5** (dos empresas con el mismo SKU) se cubre solo por construcción: la página resuelve un tenant por empresa y cuenta sobre **su** mapa, así que dos empresas nunca comparten conteo. Dejalo anotado en el comentario de la página, no hace falta un test aparte para una propiedad que el tipo ya garantiza.

- [ ] **Step 3: Pasar el conteo a la vista**

En la página del módulo de Licencias, resolver el tenant del ámbito y traer el conteo, con el mismo cuidado del panel de huérfanas: **si Google falla, la página sigue andando y el consumo simplemente no se muestra.**

```tsx
  // El consumo es un dato accesorio: si Google no contesta, la lista de licencias tiene que
  // seguir en pie. Mismo criterio que la ficha del empleado.
  let consumo = new Map<string, number>()
  try {
    const tenants = await tenantsDeEmpresas(empresaIds)
    for (const tenant of tenants) {
      for (const [sku, n] of contarPorSku(await asignacionesDeTenant(tenant))) {
        consumo.set(sku, (consumo.get(sku) ?? 0) + n)
      }
    }
  } catch { /* se muestra sin consumo */ }
```

- [ ] **Step 4: Mostrarlo, solo donde hay SKU**

En `licenses-view.tsx`, en el renglón de cada licencia:

```tsx
  {l.google_sku_id && consumo.has(l.google_sku_id) && (
    <span className="text-xs text-ink-60">
      {consumo.get(l.google_sku_id)} de {l.total_units} asignadas en Google
    </span>
  )}
```

> La condición pide las dos cosas: una licencia de Adobe no tiene SKU, y un SKU de Google que nadie tiene todavía no aparece en el conteo. En los dos casos no se muestra nada — no un cero, que se leería como "nadie la usa" cuando lo que pasa es que no sabemos.

- [ ] **Step 5: El selector de SKU al editar**

En el formulario de edición de licencia de `licenses-view.tsx`, junto a los otros campos:

```tsx
        <label className="block text-sm">
          <span className="text-ink-60">SKU de Google</span>
          <select
            value={skusConocidos.some(s => s.skuId === form.google_sku_id) ? (form.google_sku_id ?? '') : 'otro'}
            onChange={e => setField('google_sku_id', e.target.value === 'otro' ? '' : e.target.value)}
            className="mt-1 w-full border border-brand-10 rounded-sm px-2 py-1"
          >
            <option value="">No es una licencia de Google</option>
            {skusConocidos.map(s => (
              <option key={s.skuId} value={s.skuId}>{s.skuName || s.skuId}</option>
            ))}
            <option value="otro">Otro (escribirlo)</option>
          </select>
        </label>

        {/* El SKU de una licencia que todavía no tiene a nadie asignado NO aparece en la lista:
            esa lista se deriva de las asignaciones (§7.2). Por eso hace falta poder escribirlo. */}
        {!skusConocidos.some(s => s.skuId === form.google_sku_id) && (
          <label className="block text-sm">
            <span className="text-ink-60">Escribir el SKU</span>
            <input type="text" value={form.google_sku_id ?? ''}
              onChange={e => setField('google_sku_id', e.target.value)}
              placeholder="1010020020"
              className="mt-1 w-full border border-brand-10 rounded-sm px-2 py-1" />
          </label>
        )}
```

`skusConocidos` es la lista que la página ya trajo para el conteo, pasada como prop. El SKU se ve en la consola de Google, en Facturación → Suscripciones.

- [ ] **Step 6: Correr la suite de componentes**

Run: `npx vitest run components/it-manager/` y `npx tsc --noEmit`
Expected: PASS y sin salida.

- [ ] **Step 7: Commit**

```bash
git add lib/google/consumo.ts lib/google/consumo.test.ts components/it-manager/licenses-view.tsx app/portales/it-manager/licenses/page.tsx
git commit -m "feat(licencias): consumo real de Google en el modulo de licencias"
```

---

### Task 14: Documentación y verificación final

**Files:**
- Modify: `docs/google-workspace-configuracion.md`

- [ ] **Step 1: Actualizar la documentación**

Agregar una sección sobre licencias que diga, con las palabras de quien va a configurar esto:

- Que el total de puestos de cada licencia **lo carga el operador** y que Google no lo expone, así que puede quedar viejo.
- Que **suspender no libera la licencia**: un suspendido se cobra igual que un activo.
- Que en plan anual **solo se puede asignar hasta lo comprado**, y que el rechazo de Google por falta de puestos suele querer decir que el total del portal está desactualizado.
- Cómo enlazar una licencia con su SKU, y que el SKU se ve en la consola de Google.

Y agregar a la lista de verificación manual los casos nuevos: resetear con contraseña escrita y sin forzar el cambio, suspender con motivo, cerrar sesiones, asignar y quitar una licencia.

- [ ] **Step 2: La verificación manual que solo se puede hacer contra Google**

Con un empleado de prueba:

1. Resetear con contraseña escrita y **sin** forzar el cambio → entrar con ella y confirmar que **no** pide cambiarla.
2. Resetear con generación automática → confirmar que **sí** la pide.
3. Suspender con motivo y la casilla de liberar marcada → confirmar en la consola que la cuenta quedó suspendida **y sin licencia**.
4. Reactivar → confirmar que el aviso de la licencia aparece, y que efectivamente no volvió.
5. Asignar una licencia → confirmar en la consola.
6. **Forzar el rechazo por falta de puestos**: declarar en el portal un `total_units` mayor al real y asignar hasta pasarse. **Anotá el código y el mensaje exactos que devuelve Google** y, si no es 412, corregí esa rama en `lib/google/licencias-escritura.ts`. Es el único modo de saberlo.
7. Cerrar sesiones → confirmar, teniendo en cuenta el retardo de hasta 10 minutos.

- [ ] **Step 3: Verificación de la rama**

```bash
npx vitest run
rm -rf .next && npm run build
npx eslint .
npx tsc --noEmit
```

Expected: la suite con exactamente los 4 fallos preexistentes de `lib/rrhh/edicion*`; el build sin "Failed to type check"; eslint en 0 errores; `tsc` en silencio.

- [ ] **Step 4: Commit**

```bash
git add docs/google-workspace-configuracion.md
git commit -m "docs(google): licencias, el total declarado y la verificacion manual nueva"
```
