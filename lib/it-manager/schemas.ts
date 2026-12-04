import { z } from 'zod'
import { MES_ISO } from './fechas'

// Validación de todo lo que entra por Server Action al portal de IT Manager.
//
// Una Server Action es un endpoint público: antes estas funciones recibían un
// `Partial<Employee>` y lo pasaban tal cual a Supabase, así que se podía
// escribir cualquier columna (incluidas `id` o `created_at`) y sin límites de
// largo. Estos esquemas son listas blancas: zod descarta lo que no declaren.
//
// Los campos se declaran UNA vez, sin `.default()`, en un objeto `*Campos`. De
// ahí salen dos esquemas:
//
//   - `*CrearSchema`  = los campos + los defaults de alta.
//   - `*EditarSchema` = los mismos campos en `.partial()`, SIN defaults.
//
// Esa separación es deliberada: en zod 4 `.partial()` conserva los `.default()`,
// así que un esquema de edición con defaults rellenaría los campos ausentes y un
// `update` de una sola columna terminaría sobrescribiendo el resto de la fila.

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

const SEDES = ['TGU', 'SPS', 'OS', 'CHL', ''] as const
const SEDES_REALES = ['TGU', 'SPS', 'OS', 'CHL'] as const

export const idSchema  = z.string().uuid('El identificador no es válido')
export const idsSchema = z.array(idSchema).max(200, 'Demasiados elementos seleccionados')

/** Fecha opcional 'AAAA-MM-DD'; la cadena vacía se guarda como null. */
const fechaOpcional = z
  .union([z.literal(''), z.null(), z.string().regex(FECHA_ISO, 'La fecha debe tener el formato AAAA-MM-DD')])
  .transform(v => (v === '' ? null : v))

/** UUID opcional de una relación; la cadena vacía se guarda como null. */
const relacionOpcional = z
  .union([z.literal(''), z.null(), idSchema])
  .transform(v => (v === '' ? null : v))

const texto = (max: number) => z.string().trim().max(max, `El texto no puede pasar de ${max} caracteres`)

const SIN_CAMBIOS = 'No hay cambios que guardar'

// ─── Empleados ──────────────────────────────────────────────
const empleadoCampos = {
  first_name: z.string().trim().min(1, 'El nombre es requerido').max(80, 'El nombre es demasiado largo'),
  last_name:  z.string().trim().min(1, 'El apellido es requerido').max(80, 'El apellido es demasiado largo'),
  email:      z.string().trim().toLowerCase().email('El correo no es válido'),
  sede:       z.enum(SEDES, { error: 'La sede no es válida' }),
  dept:       texto(80),
  status:     z.enum(['active', 'inactive'], { error: 'El estado no es válido' }),
  // ── Capa organizacional de RRHH ──────────────────────────
  // Viven en `employees` (20260821000001_rrhh_catalogos.sql) y el formulario de IT Manager las
  // manda dentro de `form` en cada edición. Mientras no estuvieran declaradas acá, `z.object()`
  // las descartaba en silencio: el <select> de departamento se movía y no guardaba nada.
  //
  // Las cuatro relaciones son uuid nulables con FK. `relacionOpcional` convierte '' en null
  // porque la columna es uuid y una cadena vacía rompería el update con un error de tipo.
  //
  // `jefe_id` NO valida el ciclo acá y no es un olvido: zod es sincrónico y el ciclo de dos
  // (A jefe de B, B jefe de A) sólo se ve consultando la base. El auto-ciclo lo corta el CHECK
  // `employees_jefe_no_es_si_mismo` y, antes que él, `updateEmployee`; los ciclos más largos los
  // atraviesa sin colgarse `lib/rrhh/alcance.ts`, que camina con un conjunto de visitados.
  empresa_id:      relacionOpcional,
  departamento_id: relacionOpcional,
  puesto_id:       relacionOpcional,
  jefe_id:         relacionOpcional,
  // Texto libre: la columna es `text not null default ''` y no tiene CHECK.
  tipo_contrato: texto(80),
  start_date: fechaOpcional,
  end_date:   fechaOpcional,
  id_usuario: texto(80),
  notes:      texto(2000),
}

export const empleadoCrearSchema = z.object(empleadoCampos).extend({
  sede:       empleadoCampos.sede.default(''),
  dept:       empleadoCampos.dept.default(''),
  status:     empleadoCampos.status.default('active'),
  empresa_id:      empleadoCampos.empresa_id.default(null),
  departamento_id: empleadoCampos.departamento_id.default(null),
  puesto_id:       empleadoCampos.puesto_id.default(null),
  jefe_id:         empleadoCampos.jefe_id.default(null),
  tipo_contrato:   empleadoCampos.tipo_contrato.default(''),
  start_date: empleadoCampos.start_date.default(null),
  end_date:   empleadoCampos.end_date.default(null),
  id_usuario: empleadoCampos.id_usuario.default(''),
  notes:      empleadoCampos.notes.default(''),
})

// `empresa_id` se saca del esquema de EDICIÓN a propósito (docs/superpowers/specs/2026-09-10-
// multiempresa-design.md, §8.1): la empresa de un empleado no se cambia editando su ficha en IT
// Manager, se cambia con la acción de TRASLADO que describe el §8.2 — la única que además
// devuelve los equipos, libera las licencias, reasigna departamento y puesto, reasigna a su gente
// si es jefe, y resuelve las vacaciones pendientes de la persona. `updateEmployee`
// (lib/it-manager/actions.ts) acota el `WHERE` por ámbito, pero no valida el valor NUEVO de
// `empresa_id`: sin este `.omit()`, cualquiera con permiso de sólo EDITAR empleados podría mudar
// a alguien de empresa desde este formulario, saltándose entero el flujo del §8.2.
//
// El `.omit()` no borra la columna de la base: `empleadoEditarSchema` es `.partial()` sin
// defaults, así que un campo que no viaja en el `input` simplemente no se toca — `updateEmployee`
// hace `.update(parsed.data)` con lo que zod dejó pasar, y `empresa_id` deja de estar declarada.
// Si en el futuro alguien ve que este esquema no tiene las mismas seis columnas que
// `empleadoCrearSchema` y agrega `empresa_id` de vuelta "para emparejarlos": NO es un olvido, es
// esto.
export const empleadoEditarSchema = z.object(empleadoCampos).omit({ empresa_id: true }).partial()
  .refine(d => Object.keys(d).length > 0, SIN_CAMBIOS)

// ─── Equipos ────────────────────────────────────────────────
const equipoCampos = {
  type:   z.enum(['laptop', 'desktop', 'monitor', 'phone', 'accessory', 'other'], { error: 'El tipo de equipo no es válido' }),
  brand:  z.string().trim().min(1, 'La marca es requerida').max(80, 'La marca es demasiado larga'),
  model:  texto(80),
  serie:  texto(80),
  purchase_date:  fechaOpcional,
  purchase_price: z.number({ error: 'El precio debe ser un número' }).min(0, 'El precio no puede ser negativo'),
  status: z.enum(['available', 'assigned', 'maintenance', 'retired'], { error: 'El estado no es válido' }),
  assigned_to_id: relacionOpcional,
  assigned_date:  fechaOpcional,
  parent_id: relacionOpcional,
  anydesk: texto(80),
  it_tag:  texto(80),
  condicion: z.enum(['nueva', 'buena', 'usada', 'reacondicionada'], { error: 'La condición no es válida' }).nullable(),
  notes:   texto(2000),
}

export const equipoCrearSchema = z.object(equipoCampos).extend({
  model:  equipoCampos.model.default(''),
  serie:  equipoCampos.serie.default(''),
  purchase_date:  equipoCampos.purchase_date.default(null),
  purchase_price: equipoCampos.purchase_price.default(0),
  status: equipoCampos.status.default('available'),
  assigned_to_id: equipoCampos.assigned_to_id.default(null),
  assigned_date:  equipoCampos.assigned_date.default(null),
  parent_id:      equipoCampos.parent_id.default(null),
  anydesk: equipoCampos.anydesk.default(''),
  it_tag:  equipoCampos.it_tag.default(''),
  condicion: equipoCampos.condicion.default(null),
  notes:   equipoCampos.notes.default(''),
})

export const equipoEditarSchema = z.object(equipoCampos).partial()
  .refine(d => Object.keys(d).length > 0, SIN_CAMBIOS)

// ─── Licencias ──────────────────────────────────────────────
const licenciaCampos = {
  name:     z.string().trim().min(1, 'El nombre de la licencia es requerido').max(120, 'El nombre es demasiado largo'),
  provider: texto(80),
  plan:     texto(80),
  cost_per_unit: z.number({ error: 'El costo debe ser un número' }).min(0, 'El costo no puede ser negativo'),
  billing_cycle: z.enum(['monthly', 'annual'], { error: 'El ciclo de facturación no es válido' }),
  total_units:   z.number({ error: 'Las unidades deben ser un número' }).int('Las unidades deben ser un número entero').min(1, 'Debe haber al menos una unidad'),
  renewal_date:  z.union([z.literal(''), z.string().regex(MES_ISO, 'La fecha de renovación debe tener el formato AAAA-MM')]),
  payment_method: texto(80),
  notes:          texto(2000),
  // SKU de Google al que corresponde la licencia; '' se guarda como null (no es de Google).
  google_sku_id:  z.union([z.literal(''), z.null(), texto(60)]).transform(v => (v === '' ? null : v)),
}

export const licenciaCrearSchema = z.object(licenciaCampos).extend({
  provider: licenciaCampos.provider.default(''),
  plan:     licenciaCampos.plan.default(''),
  cost_per_unit:  licenciaCampos.cost_per_unit.default(0),
  billing_cycle:  licenciaCampos.billing_cycle.default('annual'),
  total_units:    licenciaCampos.total_units.default(1),
  renewal_date:   licenciaCampos.renewal_date.default(''),
  payment_method: licenciaCampos.payment_method.default(''),
  notes:          licenciaCampos.notes.default(''),
  google_sku_id:  licenciaCampos.google_sku_id.default(null),
})

export const licenciaEditarSchema = z.object(licenciaCampos).partial()
  .refine(d => Object.keys(d).length > 0, SIN_CAMBIOS)

// ─── Tickets ────────────────────────────────────────────────
// `created_by` y `created_by_email` NO están en ningún esquema: la identidad se
// deriva de la sesión, no del cliente. `status` solo está en el de edición: en
// el alta lo fija el servidor.
const ticketCampos = {
  title:       z.string().trim().min(1, 'El título es requerido').max(200, 'El título es demasiado largo'),
  description: texto(5000),
  type:        z.enum(['soporte', 'acceso', 'equipo', 'incidente'], { error: 'El tipo de solicitud no es válido' }),
  priority:    z.enum(['baja', 'media', 'alta', 'critica'], { error: 'La prioridad no es válida' }),
  employee_id: relacionOpcional,
  asset_id:    relacionOpcional,
  license_id:  relacionOpcional,
  assigned_to: texto(120),
  notes:       texto(5000),
}

export const ticketCrearSchema = z.object(ticketCampos).extend({
  description: ticketCampos.description.default(''),
  priority:    ticketCampos.priority.default('media'),
  employee_id: ticketCampos.employee_id.default(null),
  asset_id:    ticketCampos.asset_id.default(null),
  license_id:  ticketCampos.license_id.default(null),
  assigned_to: ticketCampos.assigned_to.default(''),
  notes:       ticketCampos.notes.default(''),
})

export const ticketEditarSchema = z
  .object({
    ...ticketCampos,
    status: z.enum(['abierto', 'en_progreso', 'pendiente', 'resuelto', 'cancelado', 'escalado'], { error: 'El estado no es válido' }),
  })
  .partial()
  .refine(d => Object.keys(d).length > 0, SIN_CAMBIOS)

/** Alta desde /portales/soporte: la prioridad la decide el servidor por tipo. */
export const ticketPublicoSchema = z.object({
  title:       z.string().trim().min(1, 'Escribe un título para tu solicitud').max(200, 'El título es demasiado largo'),
  description: texto(5000).default(''),
  type:        z.enum(['soporte', 'acceso', 'equipo', 'incidente'], { error: 'Selecciona el tipo de solicitud' }),
  sede:        z.enum(SEDES_REALES, { error: 'Selecciona tu sede' }),
})

/** Vincular varios equipos a un principal de una sola vez. */
export const vincularSchema = z.object({
  padre_id: idSchema,
  hijos: z.array(idSchema).min(1, 'Selecciona al menos un equipo').max(50, 'Demasiados equipos seleccionados'),
})

export const comentarioSchema = z.object({
  ticket_id: idSchema,
  message:   z.string().trim().min(1, 'El comentario no puede estar vacío').max(5000, 'El comentario es demasiado largo'),
})

// ─── Utilidad ───────────────────────────────────────────────
/** Primer mensaje de validación de un `safeParse`, listo para la interfaz. */
export function primerError(
  resultado: { success: boolean; error?: { issues: { message: string }[] } },
): string {
  return resultado.error?.issues[0]?.message ?? 'Los datos enviados no son válidos'
}

export type EmpleadoCrear  = z.infer<typeof empleadoCrearSchema>
export type EmpleadoEditar = z.infer<typeof empleadoEditarSchema>
export type EquipoCrear    = z.infer<typeof equipoCrearSchema>
export type EquipoEditar   = z.infer<typeof equipoEditarSchema>
export type LicenciaCrear  = z.infer<typeof licenciaCrearSchema>
export type LicenciaEditar = z.infer<typeof licenciaEditarSchema>
export type TicketCrear    = z.infer<typeof ticketCrearSchema>
export type TicketEditar   = z.infer<typeof ticketEditarSchema>
export type TicketPublico  = z.infer<typeof ticketPublicoSchema>
export type Comentario     = z.infer<typeof comentarioSchema>
export type Vincular       = z.infer<typeof vincularSchema>
