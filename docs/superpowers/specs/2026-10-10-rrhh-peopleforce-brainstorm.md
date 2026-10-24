# RRHH frente a PeopleForce — Brainstorming de funciones, UX y UI

Fecha: 2026-10-10 · Estado: **borrador para decidir**, sin spec ni código aprobado.

## 1. Punto de partida

Se comparó el portal de RRHH con [PeopleForce](https://peopleforce.io/) (HRIS europeo, seis módulos: Core HR, Recruit, Perform, Desk, Pulse, Time).

Qué evidencia hay y cuál no:

- **Funciones**: leídas de la página oficial de PeopleForce y de G2/Capterra/GetApp. El sitio **no** muestra payroll, LMS ni compensación. No se pudo verificar el detalle de eSignature. Los precios de los agregadores no coinciden entre sí: no usarlos como referencia.
- **UX/UI de PeopleForce**: solo reseñas (G2: 9.2 en facilidad de uso). Casi nada sobre su app móvil. Críticas: experiencia algo inconsistente entre módulos e integraciones torpes.
- **UX/UI nuestra**: **revisión de código**, no prueba visual. No hay capturas ni medición de accesibilidad.

**Tesis.** No competimos en amplitud. Ellos no tienen planilla, marco legal hondureño, multiempresa, disciplina ni el vínculo con TI (offboarding con bloqueo real, costo total por colaborador). Ganamos cerrando los huecos que más se notan y puliendo el acabado, no copiando el catálogo.

## 2. Funciones

| Módulo PeopleForce | Nosotros hoy | Hueco |
|---|---|---|
| Core HR: expediente, directorio, organigrama, documentos, contratos | Cubierto | — |
| Core HR: ausencias y vacaciones | Cubierto (calendario, carga, feriados móviles, incapacidades) | — |
| Core HR: onboarding/offboarding | Cubierto, más fuerte (`procesos`, unificado con TI) | — |
| Core HR: eSignature | Contratos y políticas sin firma electrónica | Alto |
| Core HR: workflows y formularios de solicitud | Solo vacaciones/ausencias y avisos diarios | Medio |
| Perform: 360 | Autoevaluación y competencias, sin pares | Medio |
| Perform: OKR/KPI y 1:1 | No existe | Medio |
| Desk: casos de empleados | Solo `soporte` de TI | Medio |
| Pulse: encuestas de clima | No existe | Alto |
| Time: asistencia y horas | No existe | Grande |
| Recruit: ATS | No existe | Grande |
| Analítica | Sin tablero de RRHH | Alto |

### Ideas, ordenadas por valor sobre esfuerzo

1. **Tablero de analítica de RRHH** — plantilla por empresa y departamento, rotación, ausentismo, antigüedad, incapacidades. Casi todo sale de tablas que ya existen. Respeta alcance y multiempresa.
2. **Encuestas Pulse** — pocas tablas (encuesta, pregunta, respuesta anónima). Envío por correo o Slack. Resultados por segmento con mínimo de respuestas para no desanonimizar.
3. **Casos de RRHH (Desk)** — reutilizar el patrón de tickets de `soporte`. Hay `hilo-comentarios` y `conversacion-solicitud` ya hechos.
4. **Metas/OKR y 1:1** — se cuelgan de `desempeno`. Sin ciclo nuevo: metas por periodo y notas de 1:1 entre jefatura y colaborador.
5. **Formularios de solicitud genéricos** — constancia de trabajo, cambio de datos, permiso especial, con aprobador. Generaliza `solicitudes`.
6. **eSignature** — firma simple dentro del portal para contratos y acuse de políticas. Cuidado: el valor legal en Honduras está sin investigar.
7. **360 de pares** — extensión de `rrhh_evaluaciones`.
8. **Asistencia** y **ATS** — grandes. Se dejan para después, con spec propio.

### Lo que NO se copia

LMS, compensación y Zapier-style integraciones: ni ellos lo resuelven bien.

## 3. UX y UI

Lo que ya está bien y se conserva: sistema de diseño Merlin, tablero personal ("Hola, nombre"), sidebar contraíble con migajas, franja de rol y alcance, aviso explicativo cuando falta vínculo.

### Defectos hallados por código

| Área | Hallazgo | Severidad |
|---|---|---|
| Carga | Cero `loading.tsx` y cero skeletons en RRHH: pantalla en blanco | Alta |
| Errores | Sin `error.tsx` en RRHH: se ve la pantalla genérica de Next | Alta |
| Componentes | Sin `Button` compartido: las mismas clases repetidas a mano (p. ej. tres veces en `catalogos-view`) | Media |
| Estados vacíos | Presentes en 14 de 57 archivos de interfaz | Media |
| Móvil | Breakpoints en 22 de 57 archivos; tablas largas sin verificar en celular | Media |
| Accesibilidad | `aria-*` en 44 de 57 archivos; sin medición de contraste ni foco | Media |
| Tokens | "Coral / CTA" vale `#919395` (gris) en `merlin-design-system.md`; los botones reales usan `bg-brand-hover` | Baja, pero hay que aclararlo |
| Modo oscuro | No existe | Baja |

### Ideas

1. **Acabado transversal**: `loading.tsx` + `error.tsx` con skeletons para RRHH, y luego IT Manager y Seguros.
2. **Componentes base**: `Button`, `EstadoVacio`, `Tabla` responsive. Migrar vistas poco a poco, no en un solo PR.
3. **Pasada móvil del autoservicio**: tablero, mis-vacaciones, mi-expediente. Es lo que más usa un colaborador sin cargo.
4. **Pasada de accesibilidad**: contraste, foco visible, etiquetas, orden de tabulación.
5. **Búsqueda global (Ctrl+K)** — saltar a un colaborador o pantalla. Barato y se nota.
6. **Notificaciones dentro del portal** — hoy hay avisos por correo; falta una campana con pendientes.
7. **App instalable (PWA)** — alternativa barata a la app nativa que tiene PeopleForce.

## 4. Paquetes propuestos

| Paquete | Contenido | Tamaño |
|---|---|---|
| **A. Acabado** | UX 1, 2, 4 | Chico, sin riesgo de datos |
| **B. Ver y escuchar** | Analítica + Pulse | Mediano, 2 migraciones |
| **C. Autoservicio** | UX 3, 5, 6 + formularios de solicitud + casos de RRHH | Mediano |
| **D. Desempeño+** | OKR, 1:1, 360 | Mediano |
| **E. Firma** | eSignature | Depende de la pregunta legal |
| **F. Grandes** | Asistencia, ATS | Cada uno con su spec |

Recomendación: **A y B primero**. A es independiente y mejora todo lo demás; B es lo que más diferencia al portal frente a PeopleForce.

## 5. Riesgos

- **Privacidad de Pulse**: con segmentos pequeños la respuesta anónima deja de serlo. Se necesita un mínimo de respuestas por segmento.
- **Alcance y multiempresa**: todo dato nuevo de RRHH debe pasar por el guard y el ámbito de empresa. Un tablero que agrega sin respetar alcance filtra información entre empresas.
- **Compensación**: la analítica no debe exponer salarios a quien no tiene `canSeeCompensation`.
- **Migrar componentes**: tocar muchas vistas a la vez rompe tests que leen el fuente. Hacerlo por lotes.
- **Rama actual**: este documento está en `docs/multiempresa-inc2`, que no es su lugar natural.

## 6. Preguntas abiertas

1. ¿Cuál paquete va primero? (se recomienda A y B)
2. ¿El gris de "Coral / CTA" es intencional o un error del editor visual de Merlin?
3. ¿La firma electrónica simple tiene validez para los contratos de MPL en Honduras? Hay que preguntar a legal antes del paquete E.
4. ¿Cuántos colaboradores usan el portal desde el celular? Define cuánto pesa la pasada móvil.
5. ¿Hace falta ver el estado real de las pantallas (capturas, escritorio y celular) antes de fijar el alcance del paquete A?
6. ¿Pulse se envía por correo, por Slack o por ambos?
