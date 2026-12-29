# Observaciones de RRHH: plan de desarrollo

Fecha: 2026-12-29. Estado: aprobado (entregas 1 a 4). Origen: consultas de la responsable de RRHH sobre la presentación.

Cada entrega va sola: un PR, su migración idempotente, su `verificar-*.sql` y su registro en
`docs/operacion/migraciones-corridas.md` y `verificar-estado-base.sql`. La migración se corre a mano
antes de desplegar. Lo marcado **[supuesto]** es un valor por defecto que RRHH puede cambiar.

> **Estado (2026-12-29):** entregas 1 a 4 programadas en la rama. Faltan correr las cuatro migraciones `20261229*` y
> desplegar. La 5 espera el formato de la carta.

## Entrega 1. Salida de personal y textos

- Migración: en la plantilla de `offboarding`, renombrar `constancia_entregada` a «Carta de referencia
  laboral» (la clave no cambia) y agregar `baja_seguro_privado` (carril RRHH, obligatoria, no bloquea el
  cierre **[supuesto]**). Solo cambia título y descripción si siguen siendo los originales: no pisa lo que
  RRHH haya editado. Afecta solo a procesos nuevos.
- Textos: `incapacidades-view.tsx` deja de remitir al contador; las reglas las confirma RRHH.
  `diapositivas.ts`: láminas 10 (salida) y 18 (incapacidades).

## Entrega 2. Días de vacaciones por compensación

- Tabla `rrhh_creditos_vacaciones`: `empresa_id` (not null, sin default), `employee_id`, `fecha`,
  `dias` (> 0, múltiplos de 0.5), `horas` (opcional, informativo), `motivo` (obligatorio),
  `registrado_por_email`, y anulación con motivo, autor y fecha. No se edita ni se borra: se anula. RLS y
  permisos como las demás, y alta en `lib/empresas/tablas.ts`.
- Motor (`lib/rrhh/saldo.ts`): movimiento nuevo `credito`. Va en un fondo propio, no dentro de un
  período: quien no cumple un año no tiene período abierto, y así no vence con él. No vence, y se gasta
  después de los días que sí vencen **[supuesto]**. Primero salda deuda, igual que una apertura.
- Lectura: `getSaldo` **y** `getSaldosDelPadron`. Si solo cambia uno, la pantalla y los avisos discrepan.
- Permiso para agregar directo, aprobar, rechazar y anular: solo `admin_rrhh`, y nunca sobre sí mismo.
  El analista ve los movimientos y no los cambia.
- Solicitud de la jefatura: elige a alguien de su equipo o a sí misma, con fecha trabajada, horas, días
  y motivo. Nace `pendiente` y no suma. `admin_rrhh` la aprueba (puede ajustar los días) o la rechaza con
  motivo; solo `aprobada` entra al saldo. Un `admin_rrhh` pide para sí por la misma vía y aprueba otro.
  El colaborador no pide: lo hace su jefatura. Avisa a RRHH al crear, y al jefe y a la persona al resolver.
- Anular un crédito ya gastado se rechaza si dejaría a la persona con días tomados de más.
- Pantallas: «Días por compensación» en Ausencias (pedir y bandeja); «Agregar días» en la ficha, pestaña Ausencias, y el renglón con su motivo en el libro mayor que ve la persona.
- Carga inicial: advertir al recargar a alguien con créditos, para no contarlos dos veces.
- Pruebas: crédito antes del año, consumo en orden, vencimiento que no lo toca, medios días, deuda,
  anulación, otra empresa, igualdad entre las dos lecturas.

## Entrega 3. Alerta a la jefatura por días acumulados

- Política `vacaciones.alerta_jefatura_dias`, editable en Políticas. Nace vacía: sin número no se avisa.
- Paso nuevo en `/api/rrhh/avisos-diarios`, aislado como los demás. Un aviso por jefe con la lista de su
  equipo, no uno por persona. Sin jefe, llega a `admin_rrhh`.
- Canal: campana del portal, que no depende de Resend, y además correo cuando el dominio esté verificado.
  Exige ampliar el CHECK de tipos de notificación.
- Repetición: una vez por persona, umbral y año de servicio, con reserva en `rrhh_avisos_enviados`.
- Pruebas: umbral vacío, igual y superado; repetición; sin jefe; jefe inactivo; otra empresa.

## Entrega 4. Prenatal y postnatal

- Dos tipos nuevos, `prenatal` y `postnatal`. `maternidad` se conserva para los registros existentes y
  deja de ofrecerse en los nuevos. Se amplía el CHECK, y se siembran sus parámetros **sin valor**.
- Actualizar etiquetas en vista, modal, ficha, parámetros legales y analítica. Las notificaciones siguen
  sin revelar el tipo.
- Fuera de alcance: calcular el pago. En maternidad el patrono puede deber un complemento y no «N días»,
  así que el modelo actual no lo describe. Se diseña cuando RRHH confirme la regla.

## Entrega 5. Carta de referencia en PDF

- La emite RRHH desde el proceso de salida o la ficha, también para personas inactivas. La constancia
  actual rechaza inactivos a propósito, y esa regla no se toca: la carta es un documento aparte.
- Reutiliza el generador de `constancia-pdf.ts`, con plantilla editable y sin marcador de sueldo
  disponible. Queda en el expediente. Emitirla completa la tarea de la salida.
- Necesita el formato que usa hoy RRHH.

## Orden y dependencias

1, 2, 3, 4, 5. La 3 va después de la 2 para que la alerta cuente los créditos. Solo la 5 espera un insumo.

## Decisiones de RRHH

1. ¿Los días compensados vencen? ¿Cuántas horas equivalen a un día? (Legal debe validar el canje.)
2. ¿Con cuántos días acumulados se avisa al jefe? ¿RRHH recibe copia?
3. ¿La baja del seguro debe impedir cerrar la salida?
4. Días y pago en prenatal y postnatal, con la norma que los respalda.
5. Formato de la carta de referencia y quién la firma.
