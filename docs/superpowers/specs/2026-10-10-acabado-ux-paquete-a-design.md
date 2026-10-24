# Paquete A — Acabado de UX/UI en todo el portal

Fecha: 2026-10-10 · Origen: [brainstorm RRHH frente a PeopleForce](2026-10-10-rrhh-peopleforce-brainstorm.md), paquete A.

## 1. Objetivo

Que cualquier pantalla del portal se vea terminada cuando carga, cuando falla y cuando no hay datos, y que los botones sean uno solo. Se logra con dos componentes compartidos y con `loading.tsx` / `error.tsx` en toda la app. No cambia datos, permisos ni funciones.

Éxito:

- Ninguna pantalla se queda en blanco mientras carga ni cae en la pantalla genérica de Next al fallar.
- Las 28 copias de la receta del botón azul (23 archivos) desaparecen a favor de `Button`.
- Los bloques "No hay…" usan `EstadoVacio`.
- Lo que se toque pasa una revisión de accesibilidad básica (foco visible, nombres accesibles, estados anunciados).

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Alcance | Los tres portales y los auxiliares: RRHH (17 pantallas), IT Manager (10), Seguros (6), Soporte (2), Admin (3) |
| Botones | Se reemplazan las 28 copias, por lotes, no solo en pantallas nuevas |
| `Tabla` | Fuera de A (13 vistas con tabla propia). Va a un paquete propio, pensado para móvil |
| Colores de `Button` | Primario azul, destructivo rojo. No se usa el CTA "coral" gris de Merlin |
| Entrega | Cuatro PRs en capas |

## 3. Estado actual (medido 2026-10-10)

- `loading.tsx` / `error.tsx`: RRHH 0/0, IT Manager 1/1, Seguros 0/0, Soporte 0/0, Admin 0/0, raíz de `app/` 0/0.
- Receta del botón azul (`bg-brand-hover text-ink-0`): 28 apariciones en 23 archivos.
- Variantes secundarias ya repetidas a mano: `border border-brand-10|20 text-brand-100 hover:bg-brand-10…`.
- Tests de componente: 7.
- `app/portales/it-manager/loading.tsx` y `error.tsx` son el molde bueno: `aria-busy`, `sr-only`, referencia (`digest`) y botón de reintento.

Aclaración (2026-10-10, al planificar): las 28 apariciones son 24 botones y 4 estados activos de pestañas o filtros que no se migran. Seguros, Soporte y Admin no tienen copias de la receta.

## 4. Diseño

### 4.1 `Button` — `components/ui/button.tsx`

Props: `variante` (`primario` | `secundario` | `terciario` | `destructivo`, por defecto `primario`), `tamano` (`sm` | `md`, por defecto `md`), `icono?` (nodo), `cargando?` (boolean), y el resto de las props de `<button>` más `ref`.

| Variante | Fondo / texto / borde | Hover |
|---|---|---|
| primario | `bg-brand-hover text-ink-0` | `hover:bg-brand` |
| secundario | `bg-ink-0 text-brand-100 border border-brand-20` | `hover:bg-brand-10` |
| terciario | `bg-brand-10 text-brand-100` | `hover:bg-brand-20` |
| destructivo | `bg-error-100 text-ink-0` | `hover:bg-error-150` |

Comportamiento común: `rounded-sm`, `font-semibold`, `transition-colors`, `inline-flex items-center gap-1.5`. Deshabilitado: `disabled:bg-coral-60 disabled:text-coral-30` (receta actual) y `disabled:cursor-not-allowed`. Foco visible: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1`. `cargando` deshabilita el botón, muestra un spinner en lugar del icono y pone `aria-busy`. El tipo por defecto es `type="button"` para que no envíe formularios por accidente; quien necesite `submit` lo declara.

Tamaños: `md` = `px-4 py-2 text-sm`; `sm` = `px-3 py-1.5 text-xs`. Se normalizó `sm` y las copias `px-3 py-2 text-sm` pasan a `md`: la diferencia es de 2–4 px y se comprueba en pantalla.

Enlaces con apariencia de botón no entran en el alcance salvo que el reemplazo de las 28 copias muestre alguno. Si aparece, se resuelve en ese lote.

### 4.2 `EstadoVacio` — `components/ui/estado-vacio.tsx`

Props: `icono` (componente de lucide), `titulo`, `texto?`, `accion?` (nodo, normalmente un `Button`). Contenedor `bg-ink-0 border border-brand-10 rounded-md p-10 text-center`, igual que el aviso de `inicio/page.tsx`. Solo presentación: no consulta ni decide nada.

### 4.3 Carga y errores

- **Raíz**: `app/loading.tsx` (esqueleto genérico, el de IT Manager) y `app/error.tsx` (molde de IT Manager con el prefijo del `console.error` sin nombre de portal). Cubren Seguros, Soporte, Admin y cualquier pantalla sin archivo propio.
- **Componente compartido de error**: `components/ui/error-de-seccion.tsx` con el contenido visual del error y el botón de reintento (usa `Button`). Recibe `contacto` (texto opcional, por ejemplo "avisa al equipo de IT") y `referencia` (el `digest`). Cada `error.tsx` de portal es un envoltorio fino que registra el error y renderiza este componente.
- **Afinado por portal (PR 4)**: `loading.tsx` propio en RRHH (tablero, lista, ficha) y en Seguros, con esqueletos que se parecen a la pantalla real. IT Manager conserva el suyo. El esqueleto sigue la convención existente: `aria-busy="true"`, `aria-live="polite"`, `<span className="sr-only">`.
- Un `error.tsx` por portal reemplaza al de la raíz solo para cambiar el texto de contacto.

### 4.4 Accesibilidad (sobre lo que se toque)

Se revisa en cada archivo migrado: foco visible en controles (lo aporta `Button`), `aria-label` en botones solo-icono, `aria-hidden` en iconos decorativos, `role="status"` o `aria-live` en mensajes de resultado y `aria-busy` en cargas. No se hace auditoría de contraste de toda la app: queda como pregunta abierta si se quiere medir.

## 5. Entrega en cuatro PRs

| PR | Contenido | Riesgo |
|---|---|---|
| 1. Base | `Button`, `EstadoVacio`, `ErrorDeSeccion`, `app/loading.tsx`, `app/error.tsx`, tests de componente | Bajo: solo agrega |
| 2. Botones de RRHH | Reemplazo de la receta en RRHH, `EstadoVacio` en sus vistas, accesibilidad de lo tocado | Medio: muchos archivos |
| 3. Botones del resto | Lo mismo en IT Manager, Seguros, Soporte, Admin y componentes compartidos, test guardián | Medio |
| 4. Afinado | `loading.tsx` y `error.tsx` por portal, esqueletos específicos | Bajo |

Cada PR se mergea solo y se puede revertir solo. Se migra por lotes pequeños dentro de cada PR para que un test roto señale su causa.

## 6. Pruebas y verificación

- **Componentes** (`// @vitest-environment jsdom` por archivo): `Button` — variantes y clases, `disabled`, `cargando` (deshabilita y marca `aria-busy`), `type` por defecto, `onClick`, foco por teclado. `EstadoVacio` — título, texto y acción opcionales. `ErrorDeSeccion` — muestra la referencia solo si existe y llama a `reset`.
- **Guardián**: prueba el comportamiento, no recorta bloques del fuente por línea vacía (falla con CRLF en Windows). Recorre los `.tsx` de `app/` y `components/`, busca la receta completa del botón azul con una expresión sobre el atributo `className` y falla con la lista de archivos si reaparece. Las excepciones se declaran con cuántas tapan, como el guardián de multiempresa.
- **Cada PR**: worktree limpio con `git worktree add --detach` + `npm ci`, y ahí `npm run lint`, `npx vitest run` y `npm run build`, **después del último commit**. `tsc` solo no sustituye al build. Existen 4 tests de `rrhh/edicion` que fallan en `main` desde antes: no se cuentan como regresión.
- **Manual**: recorrer RRHH, IT Manager y Seguros en escritorio, forzar un error y una carga lenta, y comprobar que los botones se ven iguales a antes (la variante primaria no cambia de color).

## 7. Fuera de alcance

`Tabla` compartida, pasada de móvil, modo oscuro, auditoría de contraste, búsqueda global, notificaciones y el color "coral" de Merlin.

## 8. Riesgos

- **Cambio visual no deseado**: la receta actual y `Button` deben producir el mismo azul, radio y peso. Se compara en pantalla antes de cada merge.
- **Tests que leen el fuente**: algunos pueden depender de las clases del botón. Se corre toda la suite en cada lote.
- **Botones con clases extra** (anchos, márgenes, `justify-center`): `Button` acepta `className` y la mezcla. Si una copia lleva algo que no es de las variantes, se conserva como `className`, no se pierde.
- **Alcance creciente**: aparecer enlaces-botón o botones con variantes nuevas. Se registran y se resuelven dentro del lote, sin agrandar la API de `Button` sin necesidad.

## 9. Preguntas abiertas

1. El CTA "coral" de Merlin vale `#919395` (gris) y se marca como primario y destructivo. ¿Es un error del editor visual o una decisión de marca? No bloquea A.
2. ¿Se quiere una auditoría de contraste de toda la app o basta con lo que se toque?
