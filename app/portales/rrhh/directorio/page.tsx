import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getDirectorio } from '@/lib/rrhh/directorio-server'
import { DirectorioView } from '@/components/rrhh/directorio-view'
import { Migaja } from '@/components/migaja'

/**
 * El directorio de la empresa: quién es quién y cómo se le llama.
 *
 * Es la única pantalla del módulo que NO filtra por alcance, y está explicado en
 * `getDirectorio`: el alcance responde "¿de quién veo el expediente?" y el directorio pregunta
 * otra cosa. Lo que hace segura esa excepción es la lista de columnas, no un permiso.
 */
export default async function DirectorioPage() {
  const { email, ambito } = await requireRrhhPerms()
  const personas = await getDirectorio(ambito, email)

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header>
        <h1 className="text-title text-brand-100">Directorio</h1>
        <p className="text-sm text-ink-60 mt-1">
          {personas.length} {personas.length === 1 ? 'persona activa' : 'personas activas'} · nombre,
          puesto y cómo contactarlas
        </p>
      </header>
      <DirectorioView personas={personas} />
    </div>
  )
}
