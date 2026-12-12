import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { describirAlcance } from '@/lib/rrhh/alcance'
import { getColaboradores } from '@/lib/rrhh/queries'
import Link from 'next/link'
import { EVALUACIONES_ANTERIORES_SOLO_LECTURA } from '@/lib/rrhh/desempeno'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'
import { VENTANA_MESES, getAmonestaciones, getEvaluaciones } from '@/lib/rrhh/desempeno-server'
import { EvaluacionesView } from '@/components/rrhh/evaluaciones-view'
import { MiAutoevaluacionView } from '@/components/rrhh/mi-autoevaluacion-view'
import { getMisAutoevaluaciones } from '@/lib/rrhh/autoevaluacion-server'
import { getPoliticaAutoevaluacion } from '@/lib/rrhh/politicas'
import { AmonestacionesView } from '@/components/rrhh/amonestaciones-view'
import { Migaja } from '@/components/migaja'

/**
 * Desempeño: evaluaciones y disciplina, en dos pestañas.
 *
 * Van juntas en una sola entrada del menú a propósito: la barra de RRHH ya tiene ocho secciones, y
 * dos más la volverían una lista donde no se encuentra nada. Son la misma conversación —cómo le va a
 * una persona en su puesto— vista desde dos lados.
 *
 * La calificación global de cada evaluación se DERIVA de sus respuestas en cada lectura. No hay
 * columna que se pueda quedar desactualizada.
 */
export default async function DesempenoPage({
  searchParams,
}: {
  searchParams: Promise<{ ver?: string }>
}) {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  const { ver } = await searchParams
  const hoy = fechaEnHonduras()

  const enDisciplina = ver === 'disciplina'

  const [evaluaciones, amonestaciones, colaboradores, politicaAuto] = await Promise.all([
    getEvaluaciones(ambito, alcance, email),
    getAmonestaciones(ambito, alcance),
    getColaboradores(ambito, alcance),
    getPoliticaAutoevaluacion(),
  ])

  // Sólo se conoce cuando el alcance es de una persona — el colaborador en autoservicio, que es
  // justo quien necesita poder escribir su propio descargo. Para RRHH el permiso ya alcanza.
  const miEmployeeId = alcance.tipo === 'propio' ? alcance.employeeId : null

  /*
    Las autoevaluaciones abiertas de quien mira. Se piden con SU employee_id, resuelto del alcance
    y no de la URL — y `getMisAutoevaluaciones` vuelve a filtrar por ese id igual: no tiene otro
    alcance que ése. Es una puerta estrecha a un borrador, que en el resto del módulo el
    colaborador no ve; ver el encabezado de ese archivo.

    Con el flujo anterior en solo lectura no se consulta nada: nadie puede escribirlas.
  */
  const mias = !EVALUACIONES_ANTERIORES_SOLO_LECTURA && miEmployeeId
    ? (await getMisAutoevaluaciones(ambito, miEmployeeId)).abiertas
    : []

  // Crear una evaluación exige a QUIÉN evaluar, y con alcance 'propio' la lista trae exactamente
  // una persona: quien mira. `puedeEvaluar` prohíbe evaluarse a uno mismo (lib/rrhh/desempeno.ts),
  // así que el formulario se ofrecía para una acción que el servidor siempre iba a rechazar.
  //
  // El permiso no bastaba para verlo: `colaborador` tiene canCreate en true desde el Incremento 2
  // —pide sus propias vacaciones—, así que la condición tiene que mirar el alcance. Quien sí
  // evalúa a otros (una jefatura, RRHH) lo conserva intacto.
  //
  // Con el flujo anterior en solo lectura no se crea nada, sea cual sea el permiso.
  const puedeCrearEvaluaciones =
    !EVALUACIONES_ANTERIORES_SOLO_LECTURA && perms.canCreate && alcance.tipo !== 'propio'

  // Con el flujo anterior en solo lectura nadie puede firmar: no hay pendiente que señalar en la pestaña.
  const sinFirmar = EVALUACIONES_ANTERIORES_SOLO_LECTURA
    ? 0
    : evaluaciones.filter(e => e.estado === 'enviada').length
  const sinDescargo = amonestaciones.filter(a => !a.descargo).length

  const pestanas = [
    { clave: '', label: EVALUACIONES_ANTERIORES_SOLO_LECTURA ? 'Evaluaciones anteriores' : 'Evaluaciones', cuenta: evaluaciones.length, pendientes: sinFirmar },
    { clave: 'disciplina', label: 'Amonestaciones', cuenta: amonestaciones.length, pendientes: sinDescargo },
  ] as const

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Desempeño</h1>
          <p className="text-sm text-ink-60 mt-1">
            {describirAlcance(alcance)}
          </p>
        </div>
        <div className="flex gap-1 border border-brand-10 rounded-sm overflow-hidden">
          {pestanas.map(p => {
            const activa = (p.clave === 'disciplina') === enDisciplina
            return (
              <a key={p.label}
                 href={p.clave ? `/portales/rrhh/desempeno?ver=${p.clave}` : '/portales/rrhh/desempeno'}
                 aria-current={activa ? 'page' : undefined}
                 className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                   activa ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
                 }`}>
                {p.label}
                <span className="text-ink-40 tabular-nums ml-1.5">{p.cuenta}</span>
                {p.pendientes > 0 && (
                  <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-warning-100 align-middle"
                        aria-label={`${p.pendientes} pendientes`} />
                )}
              </a>
            )
          })}
        </div>
      </header>

      {enDisciplina ? (
        <AmonestacionesView
          amonestaciones={amonestaciones}
          colaboradores={colaboradores.map(c => ({
            id: c.id, nombre: `${c.first_name} ${c.last_name}`.trim(),
          }))}
          miEmail={email}
          miEmployeeId={miEmployeeId}
          hoy={hoy}
          ventanaMeses={VENTANA_MESES}
          puedeEditar={perms.canEdit}
          puedeBorrar={perms.canDelete}
        />
      ) : (
        <>
          {EVALUACIONES_ANTERIORES_SOLO_LECTURA && (
            <p className="text-sm text-ink-60 bg-brand-10/40 border border-brand-10 rounded-sm px-4 py-3 leading-relaxed">
              Las evaluaciones anteriores se conservan solo para consulta. Para evaluar, firmar o hacer tu
              autoevaluación usa{' '}
              <Link href="/portales/rrhh/mis-evaluaciones" className="text-brand-100 hover:text-brand-hover font-medium">
                Mis evaluaciones
              </Link>
              .
              {puedeAdministrarEvaluaciones(perms.role) && (
                <>
                  {' '}Para administrar los ciclos ve a{' '}
                  <Link href="/portales/rrhh/evaluaciones" className="text-brand-100 hover:text-brand-hover font-medium">
                    Evaluaciones
                  </Link>
                  .
                </>
              )}
            </p>
          )}
          {/*
            La autoevaluación va ARRIBA de la lista y no adentro: es lo único de esta pantalla que
            el colaborador tiene que hacer, y las evaluaciones enviadas de años anteriores lo
            dejarían enterrado. Sólo con el flujo anterior activo, y sólo si hay alguna abierta.
          */}
          {!EVALUACIONES_ANTERIORES_SOLO_LECTURA && <MiAutoevaluacionView abiertas={mias} />}
          <EvaluacionesView
            evaluaciones={evaluaciones}
            colaboradores={colaboradores.map(c => ({
              id: c.id, nombre: `${c.first_name} ${c.last_name}`.trim(),
            }))}
            miEmail={email}
            politicaAuto={politicaAuto}
            puedeCrear={puedeCrearEvaluaciones}
            puedeBorrar={perms.canDelete}
            soloLectura={EVALUACIONES_ANTERIORES_SOLO_LECTURA}
          />
        </>
      )}
    </div>
  )
}
