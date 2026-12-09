import { Building2, ShieldAlert } from 'lucide-react'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getPlantillasActivas } from '@/lib/firma/server'
import { getPersonasAplicables } from '@/lib/plantillas/aplicar-server'
import { getPlantillasTexto } from '@/lib/plantillas/server'
import { esGestorDePlantillas, getGestores, SIN_PERMISO_PLANTILLAS } from '@/lib/plantillas/gestores-server'
import { puedeGestionarPlantillas } from '@/lib/plantillas/permiso'
import { EditorPlantillas } from '@/components/plantillas/editor-plantilla'
import { PanelGestores } from '@/components/plantillas/panel-gestores'
import { PdfSubidos } from '@/components/plantillas/pdf-subidos'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Migaja } from '@/components/migaja'

/**
 * Las plantillas de texto de RRHH (la hoja de responsabilidad de equipos y las libres).
 *
 * ── El permiso lo comprueba ESTA página ──
 * `getPlantillasTexto` y `getGestores` no comprueban nada (reciben el ámbito como parámetro). Antes
 * de leer, se decide con `puedeGestionarPlantillas`: admin_rrhh siempre, otro rol solo si es gestor
 * habilitado. Sin permiso se muestra el motivo y NO se lee nada de la base.
 *
 * Con el consolidado (varias empresas) tampoco se lee: mezclaría textos de empresas distintas y ahí
 * no se puede escribir. El panel de gestores es solo del admin y solo con una empresa elegida.
 */
export default async function PlantillasPage() {
  const { perms, ambito, email, alcance } = await requireRrhhPerms()

  const gestor = perms.role === 'admin_rrhh' ? false : await esGestorDePlantillas(ambito, email)
  if (!puedeGestionarPlantillas(perms.role, gestor)) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <EstadoVacio
          icono={ShieldAlert}
          titulo={SIN_PERMISO_PLANTILLAS}
          texto="Las plantillas las edita quien administra Recursos Humanos o un gestor que el administrador habilitó. Si las necesitas, pídele acceso."
        />
      </div>
    )
  }

  if (ambito.tipo === 'varias') {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Migaja />
        <EstadoVacio
          icono={Building2}
          titulo="Elige una empresa"
          texto="Elige una empresa en la franja de arriba para ver o editar las plantillas."
        />
      </div>
    )
  }

  const esAdmin = perms.role === 'admin_rrhh'
  // Personas y PDF activos: solo aquí, después del permiso y con una sola empresa.
  const [lectura, gestores, personas, pdfs] = await Promise.all([
    getPlantillasTexto(ambito),
    esAdmin ? getGestores(ambito) : Promise.resolve(null),
    getPersonasAplicables({ ambito, alcance }),
    getPlantillasActivas(ambito),
  ])

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Plantillas</h1>
        <p className="text-sm text-ink-60 mt-1 max-w-2xl">
          Los textos de los documentos que genera el portal. Cada cambio guarda una versión nueva; los
          documentos ya emitidos conservan la versión con la que se hicieron.
        </p>
      </header>

      {lectura.ok ? (
        <EditorPlantillas plantillas={lectura.plantillas} personas={personas.ok ? personas.personas : null} />
      ) : (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {lectura.error}
        </p>
      )}

      {!personas.ok && (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {personas.error}
        </p>
      )}

      {!pdfs.ok ? (
        <p className="text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
          {pdfs.error}
        </p>
      ) : personas.ok ? (
        <PdfSubidos plantillas={pdfs.plantillas} personas={personas.personas} />
      ) : null}

      {gestores && (
        <PanelGestores
          gestores={gestores.ok ? gestores.gestores : []}
          error={gestores.ok ? undefined : gestores.error}
        />
      )}
    </div>
  )
}
