-- ============================================================
-- Los parámetros de incapacidad siguen en nulo — con la pregunta afilada
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: 20260824000000_rrhh_incapacidades aplicada.
--
-- NO CARGA NINGÚN VALOR. Sólo reemplaza la nota de las tres claves por lo que hay que preguntar y
-- dónde está la respuesta. `valor` sigue nulo y la pantalla sigue avisando en lugar de calcular.
--
-- ── Por qué, después de investigarlo a fondo ──
-- Se investigaron los tres tipos por tres ángulos independientes (la ley, el IHSS y la práctica de
-- planilla hondureña), y cada número que apareció se sometió a refutación con tres lentes distintas
-- (vigencia, ámbito y si el modelo "N días a cargo del patrono" siquiera describe el caso).
-- Resultado: SIETE afirmaciones, las siete refutadas. Ninguna sobrevivió.
--
-- La causa raíz es simple y no se puede sortear desde acá: la política de red de este entorno
-- deniega el acceso a tsc.gob.hn, ihss.hn, bvs.hn, trabajo.gob.hn y congresonacional.hn. No se abrió
-- un solo documento normativo. Todo lo que circula viene de resúmenes de buscador y guías de planilla
-- que se copian entre sí — y ocho guías que se copian no son ocho confirmaciones.
--
-- Lo que sí quedó establecido, y es lo que cambia la conversación con el contador:
--
--  1. El "3 días a cargo del patrono" que repite toda la literatura NO tiene artículo citable, y
--     descansa en un salto lógico: el Art. 70 del Reglamento de Aplicación dice que el IHSS empieza
--     a pagar el CUARTO día. Eso es el período de carencia del asegurador, no una obligación del
--     patrono. "El IHSS no paga los días 1 a 3" y "el patrono paga los días 1 a 3" son dos
--     proposiciones distintas, y de la primera no se sigue la segunda.
--
--  2. Hay un origen alternativo muy plausible para ese "3": el Art. 48 del mismo reglamento de 2020
--     fija un umbral de "tres días calendario" para la FACULTAD DEL MÉDICO de empresa de extender
--     incapacidades sin visto bueno de la jefatura médica. Nada que ver con quién paga.
--
--  3. MATERNIDAD NO CABE EN ESTE MODELO, y cargar 0 sería peor que dejarlo nulo. El 0 haría que el
--     motor devuelva un reparto válido —"patrono 0, IHSS 84"— y APAGUE el aviso, afirmando que el
--     patrono no debe nada. Es lo contrario de la obligación real: en maternidad el patrono paga un
--     complemento todos los días, o el 100% si la trabajadora no califica para el subsidio.
--
--  4. RIESGO PROFESIONAL es otro régimen del IHSS, con financiamiento y reglas propias. El 66% que
--     citan las fuentes queda POR DEBAJO del piso del 75% que el Código del Trabajo fija para
--     incapacidad temporal por riesgo profesional — señal de que ese pasaje describe enfermedad común
--     y se está aplicando al régimen equivocado.
--
--  5. LA VIGENCIA ESTÁ COMPROMETIDA. El Reglamento de Incapacidad Temporal de 2020 se emitió por
--     resoluciones "CI IHSS-RSAS", dentro del régimen que creó el Decreto 56-2015 — declarado
--     INCONSTITUCIONAL en su totalidad (certificación en La Gaceta No. 36,061, 27-10-2022). Hay que
--     preguntarle al IHSS bajo qué acto sigue aplicándose.

update rrhh_parametros_legales set
  fuente = 'PENDIENTE — candidata sin acreditar: Reglamento de Incapacidad Temporal del IHSS, La Gaceta No. 35,267 del 29-05-2020. Norma de apoyo identificada: Reglamento de Aplicacion de la Ley del Seguro Social, Art. 70 (el IHSS paga desde el cuarto dia) y Art. 73 (subsidio = 66% del salario base cotizable).',
  nota = 'PENDIENTE. Preguntar al contador, en este orden: (1) Abrir La Gaceta 35,267 del 29-05-2020 y anotar el NUMERO DE ARTICULO que pone dias a cargo del patrono; comprobar que el epigrafe y el cuerpo sean del mismo precepto, y si dice salario integro o un porcentaje. (2) Cuidado con el Art. 48 del mismo reglamento: fija un umbral de tres dias para la facultad del medico de empresa, no para quien paga, y es un origen plausible del "3" que repiten las guias. (3) Confirmar que el Art. 70 no se este leyendo al reves: dice cuando EMPIEZA a pagar el IHSS, no que el patrono deba esos dias. (4) Cerrar el requisito de cotizacion previa (35 dias en 3 meses segun el Reglamento, 75 segun la practica): si el trabajador no califica, el IHSS no paga nada y el patrono queda expuesto por TODO el periodo bajo el Art. 104 del Codigo del Trabajo, no por unos dias. (5) Confirmar el techo de cotizacion vigente: el 66% se calcula sobre el salario TOPADO, asi que para sueldos altos el complemento patronal es mucho mayor que el 34% que repiten las guias.',
  updated_at = now()
where clave = 'incapacidad.enfermedad.dias_patrono' and valor is null;

update rrhh_parametros_legales set
  fuente = 'PENDIENTE — normas identificadas y no leidas: Codigo del Trabajo Art. 135 (4 semanas antes + 6 despues, retribuido) y Art. 137; Reglamento de Aplicacion de la Ley del Seguro Social (numeracion contradictoria entre fuentes: 67/68 o 76-83; subsidio 42 + 42 dias al 66%).',
  nota = 'PENDIENTE, Y EL MODELO NO ENCAJA. No cargar 0: el sistema lo leeria como "el patrono no debe nada" y apagaria el aviso, que es lo contrario de la realidad. En maternidad no hay periodo de espera; lo que hay es un COMPLEMENTO que el patrono paga durante todo el periodo, o el 100% si la trabajadora no califica para el subsidio. Preguntar al contador: (1) Ubicar la clausula "el patrono pagara la diferencia hasta completar el total del salario", que es la que sostiene toda la obligacion patronal y que no se pudo citar. (2) Decidir que plazo rige el devengo: el Codigo del Trabajo da 70 dias (4 semanas antes + 6 despues) y el IHSS subsidia 84 (42 + 42). No son dos versiones de la misma regla: son obligaciones distintas con pagador y reparto distintos. (3) Hay reforma en tramite (solo primer debate) para llevarlo a 7 semanas prenatales + 11 posnatales; no consta publicada en La Gaceta. NOTA DE DISENO: para configurar maternidad correctamente hace falta una clave de otra forma (complemento porcentual sobre todo el periodo) mas una bandera "sin derecho a subsidio IHSS -> patrono 100%". Mientras esa clave no exista, este parametro no puede describir el caso.',
  updated_at = now()
where clave = 'incapacidad.maternidad.dias_patrono' and valor is null;

update rrhh_parametros_legales set
  fuente = 'PENDIENTE — ningun angulo convergio. Normas identificadas y no leidas: Reglamento de Aplicacion de la Ley del Seguro Social, Art. 81 (subsidio sin acreditar tiempo minimo de cotizacion), Art. 84 y Art. 85; Codigo del Trabajo, Titulo de Riesgos Profesionales, Art. 403 y siguientes.',
  nota = 'PENDIENTE. Es el menos establecido de los tres. Preguntar al contador: (1) Riesgos Profesionales es un REGIMEN SEPARADO del IHSS, financiado con aportacion exclusivamente patronal: no dar por bueno que la regla general de incapacidad temporal se le aplique. (2) Resolver la contradiccion de fondo: unas fuentes dicen que el IHSS cubre desde el PRIMER dia una vez investigado el caso, otras que aplica la regla general. La diferencia entre 0 y 3 dias es dinero real en cada accidente. Sospecha razonable no probada: el "desde el primer dia" podria ser confusion con la dispensa del requisito de cotizacion del Art. 81, que es otra cosa. (3) Incoherencia numerica que apunta al regimen equivocado: el Codigo del Trabajo fija un piso del 75% del salario para la incapacidad temporal por riesgo profesional, mientras el pasaje que citan las guias habla de 66% — por debajo del piso. (4) PREGUNTAR POR ESCRITO AL IHSS SI HOY ESTA PAGANDO estos subsidios: desde el memorando 510-RSRP-20-IHSS de agosto de 2020 el regimen dejo de pagar por deficit y devolvia las incapacidades al patrono con reembolso posterior; en enero de 2025 se anuncio la reanudacion. Si sigue sin pagar, el patrono financia el 100% del periodo y ningun parametro de "dias" describe la realidad.',
  updated_at = now()
where clave = 'incapacidad.riesgo_profesional.dias_patrono' and valor is null;


-- ── Cuando el contador confirme, cargar así (una clave por vez) ──
--
--   update rrhh_parametros_legales
--      set valor = <dias>, unidad = 'dias_calendario',
--          fuente = '<ley, reglamento y ARTICULO exacto>', nota = '', updated_at = now()
--    where clave = 'incapacidad.enfermedad.dias_patrono' and vigente_hasta is null;
--
-- Si el numero cambia despues por una reforma, NO se edita la fila: se le pone `vigente_hasta` a la
-- vieja y se inserta la nueva con su `vigente_desde`. Asi una incapacidad de marzo se sigue
-- recalculando con la regla que regia en marzo.


-- ── Verificación — correr después de aplicar ──
-- Los tres siguen en nulo, con la nota nueva:
--
--   select clave, valor, unidad, left(nota, 80) as nota
--     from rrhh_parametros_legales
--    where clave like 'incapacidad.%' order by clave;
