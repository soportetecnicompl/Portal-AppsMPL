# Subida de documentos del expediente: arrastrar y soltar, confirmar antes de subir y visor — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la pestaña *Documentos* de la ficha sea simple: zona para arrastrar varios archivos, una fila de confirmación por archivo (tipo y vencimiento) antes de subir, y un visor para ver cada documento sin salir de la ficha.

**Architecture:** Lógica pura nueva en `lib/rrhh/documentos-cola.ts` (validar lo soltado, decidir qué vista previa admite cada tipo). El componente `DocumentosDrop` conserva el flujo de subida de tres pasos ya existente (`crearUrlSubida` → PUT al bucket → `registrarDocumento`) y suma la zona, la cola de confirmación y un visor nuevo `VisorDocumento`.

**Tech Stack:** React 19 client components, Testing Library + vitest, `lucide-react`, CSP por nonce en `proxy.ts`.

**Spec:** conversación del 2026-12-04 (sin documento aparte); contexto en `docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md` §5.1.

## Global Constraints

- Sin acciones de servidor nuevas ni migraciones: se reutilizan `crearUrlSubida`, `registrarDocumento`, `eliminarDocumento` y `obtenerUrlDescarga`. Los permisos y el aviso de bloqueo (`motivoSubidaBloqueada`) se conservan tal cual.
- Nada se sube sin que el usuario confirme tipo y pulse **Subir**. Límites: PDF o imagen (`TIPOS_PERMITIDOS`), hasta `MAX_BYTES` (10 MB), y a lo sumo 10 archivos en la cola.
- Los errores no desaparecen solos; los éxitos se borran a los 5 s (comportamiento ya vigente del PR 126, con su temporizador en `useRef`).
- Botones y filas táctiles de al menos 44 px en móvil; el visor se cierra con Esc y con el botón, y devuelve el foco.
- Texto en español; archivos con CRLF.
- La CSP actual (`proxy.ts`) tiene `default-src 'self'` y `object-src 'none'` y **no** define `frame-src`: un `<iframe>` a Supabase queda bloqueado. Las imágenes sí cargan (`img-src` incluye Supabase). El PDF se muestra descargándolo a un `blob:` y poniéndolo en un iframe, lo que exige `frame-src 'self' blob:`.

## Review Focus

- Soltar un archivo no permitido (por tipo o por tamaño) o el undécimo de la cola: se rechaza con el motivo y no entra a la cola.
- Soltar el mismo archivo dos veces o soltar mientras otro sube: no se duplican filas ni se pisa el estado.
- Un archivo de la cola falla al subir: queda en la cola con su error y botón para reintentar; los demás siguen.
- El visor de un HEIC (sin vista previa en navegadores) ofrece solo descargar; el de un PDF que no carga ofrece "Abrir en pestaña nueva".
- Cerrar el visor con Esc devuelve el foco al botón que lo abrió; sin permiso de editar el visor sigue funcionando (ver es lectura).

---

### Task 1: Lógica pura de la cola y de la vista previa

**Files:**
- Create: `lib/rrhh/documentos-cola.ts`
- Test: `lib/rrhh/documentos-cola.test.ts`

**Interfaces:**
- Consumes: `validarDocumento(nombre, tipoMime, bytes)`, `TIPOS_PERMITIDOS`, `MAX_BYTES` de `lib/rrhh/documentos.ts`.
- Produces:
  - `export const MAX_EN_COLA = 10`
  - `export interface ArchivoSoltado { name: string; type: string; size: number }`
  - `export function clasificarSoltados(soltados: readonly ArchivoSoltado[], yaEnCola: number): { aceptados: number[]; rechazados: { nombre: string; error: string }[] }` — `aceptados` son los **índices** de `soltados` que entran, en orden; rechaza por `validarDocumento`, y lo que exceda `MAX_EN_COLA` (contando `yaEnCola`) con el motivo "La cola admite hasta 10 archivos".
  - `export function mismoArchivo(a: ArchivoSoltado, b: ArchivoSoltado): boolean` — igual nombre, tamaño y tipo.
  - `export type VistaPrevia = 'imagen' | 'pdf' | 'ninguna'`
  - `export function vistaPreviaDe(tipoMime: string): VistaPrevia` — `application/pdf`→`pdf`; `image/jpeg|png|webp`→`imagen`; `image/heic` y todo lo demás→`ninguna`.

- [ ] **Step 1: Pruebas** con estos nombres y aserciones: "acepta PDF e imagen dentro del límite" (`aceptados` = `[0,1]`); "rechaza un tipo no permitido con el motivo de validarDocumento"; "rechaza un archivo de más de 10 MB"; "el undécimo archivo se rechaza con 'hasta 10 archivos'" (con `yaEnCola = 9` y tres soltados, entra solo el primero); "mismoArchivo distingue por nombre, tamaño o tipo"; "vistaPreviaDe: pdf→pdf, png→imagen, heic→ninguna, desconocido→ninguna".
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/documentos-cola.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** las cuatro funciones y la constante, sin tocar `documentos.ts`.
- [ ] **Step 4: Correr** → PASS, y `npx tsc --noEmit` limpio.
- [ ] **Step 5: Commit** `feat(rrhh): lógica de la cola de subida y de la vista previa`.

### Task 2: CSP para el visor de PDF

**Files:**
- Modify: `proxy.ts` (función `buildCsp`)

**Interfaces:**
- Produces: la política incluye la directiva `frame-src 'self' blob:`; nada más cambia.

- [ ] **Step 1: Agregar** la directiva `frame-src 'self' blob:` a la lista de `buildCsp`, con un comentario de una línea que diga que es para el visor de PDF del expediente (blob local, no un origen externo). No tocar las demás directivas.
- [ ] **Step 2: Verificar** `npx tsc --noEmit` y `npx eslint proxy.ts` limpios.
- [ ] **Step 3: Commit** `feat(seguridad): la CSP permite iframes blob: para el visor de documentos`.

### Task 3: Zona de arrastre, cola de confirmación y visor

**Files:**
- Create: `components/rrhh/visor-documento.tsx`, `components/rrhh/visor-documento.test.tsx`
- Modify: `components/rrhh/documentos-drop.tsx`, `components/rrhh/documentos-drop.test.tsx`

**Interfaces:**
- Consumes: Task 1 (`clasificarSoltados`, `mismoArchivo`, `vistaPreviaDe`, `MAX_EN_COLA`); `obtenerUrlDescarga(employeeId, documentoId)` devuelve `{ ok: true; url: string } | { ok: false; error: string }`; `crearUrlSubida`, `registrarDocumento`, `eliminarDocumento`; `motivoSubidaBloqueada`.
- Produces: `<VisorDocumento employeeId={string} documento={{ id: string; nombre_original: string; tipo_mime: string }} onCerrar={() => void} />` — diálogo (`role="dialog"`, `aria-modal`, `aria-label` con el nombre del archivo): imagen con `<img>`, PDF descargado como `blob:` en un `<iframe title>`, y para `ninguna` un texto "Este tipo de archivo no tiene vista previa" con botón **Descargar**; si la URL falla o el PDF no carga muestra el error y **Abrir en pestaña nueva**; Esc y botón **Cerrar** llaman a `onCerrar`. `DocumentosDrop` mantiene las mismas props.

- [ ] **Step 1: Pruebas del visor:** una imagen muestra un `<img>` con la URL; un HEIC muestra "no tiene vista previa" y el botón Descargar, sin iframe; un PDF pide el archivo (`fetch` simulado) y pone un iframe con `src` que empieza por `blob:`; si `obtenerUrlDescarga` devuelve error se muestra el mensaje; Esc llama a `onCerrar`.
- [ ] **Step 2: Pruebas de `DocumentosDrop`** (reemplazan las del formulario viejo que dejen de aplicar): la zona acepta archivos soltados (`drop` con `dataTransfer.files`) y crea una fila por archivo con select de tipo y campo de vencimiento; **nada llama a `crearUrlSubida` hasta pulsar Subir**; un archivo no permitido muestra su motivo y no entra a la fila; soltar el mismo archivo dos veces no duplica; "Subir todos" aparece con 2 o más filas y sube en secuencia; un fallo deja la fila con su error y botón "Reintentar" sin afectar a las demás; con `consolidado` la zona está deshabilitada y muestra el motivo; sin `puedeEditar` no hay zona; el ojo de una fila de documento abre el visor y Esc lo cierra devolviendo el foco al ojo; el rótulo del tipo aparece en la fila y el vencimiento solo si existe.
- [ ] **Step 3: Correr** `npx vitest run components/rrhh/visor-documento.test.tsx components/rrhh/documentos-drop.test.tsx` → FAIL.
- [ ] **Step 4: Implementar** `VisorDocumento` y reescribir la parte de subida de `DocumentosDrop`: zona con estados vacío/arrastrando, clic y teclado (Enter/Espacio) para elegir archivos, `multiple`; cola en estado local con `ItemCola` `{ id, archivo: File, tipo, vencimiento, estado: 'listo'|'subiendo'|'error', error? }` (tipo inicial `'otro'`); cada fila sube con el flujo de tres pasos existente. Conservar el aviso de bloqueo, los avisos (con el temporizador en `useRef`), el borrado y la descarga. El PDF del visor se obtiene con `fetch(url)` → `blob` → `URL.createObjectURL`, y se libera con `URL.revokeObjectURL` al cerrar.
- [ ] **Step 5: Correr** las pruebas anteriores → PASS; `npx tsc --noEmit`, `npx eslint components/rrhh/documentos-drop.tsx components/rrhh/visor-documento.tsx` limpios.
- [ ] **Step 6: Verificar a mano** en el navegador contra el preview o en local: soltar dos archivos, confirmar tipo, subir, abrir un PDF y una imagen en el visor, y a 375 px de ancho. Confirmar en la consola que la CSP no bloquea el iframe.
- [ ] **Step 7: Commit** `feat(rrhh): arrastrar y soltar, confirmar antes de subir y visor de documentos`.
