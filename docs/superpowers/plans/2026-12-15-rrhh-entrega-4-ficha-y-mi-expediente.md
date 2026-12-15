# RRHH · Entrega 4: la ficha del colaborador y «Mi expediente»

**Goal:** que la ficha arranque por la persona (no por tres bloques de otras cosas) y que el colaborador vea «Mi expediente» cuando abre la suya.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 4). Opción A elegida por el usuario en la muestra del navegador.

## Cambios
1. `lib/rrhh/pestanias-ficha.ts` (puro, con tests): nombres, orden y existencia de las pestañas. Datos · Contrato (solo con permiso de compensación) · Ausencias · Desempeño · Documentos · Equipos · Historial. Para la ficha propia: «Mis datos», «Mi contrato», «Mis ausencias»…
2. `components/rrhh/ficha-view.tsx`: recibe `procesos`, `ausencias` y `desempeno` como bloques ya armados por el servidor y los coloca: procesos bajo el encabezado; incapacidades en «Ausencias»; evaluaciones y amonestaciones en «Desempeño». «Familia y trayectoria previa» pasa a ser una sección de «Datos». El título es «Mi expediente» cuando `esPropio`.
3. `app/portales/rrhh/colaboradores/[id]/page.tsx`: deja de apilar los tres bloques encima de la ficha y se los pasa a `FichaView`.

## Sin cambios (a propósito)
- Permisos, consultas y acciones: ninguno cambia. Lo que no llegaba al navegador sigue sin llegar (contrato y salario solo con permiso de compensación; correo personal solo a quien edita o crea).
- La lista sigue titulándose «Colaboradores», como el ítem del menú. Cambiarlo a «Personas» sin renombrar el ítem dejaba dos nombres para lo mismo.
- El botón «Nuevo colaborador» ya existe en la lista.
