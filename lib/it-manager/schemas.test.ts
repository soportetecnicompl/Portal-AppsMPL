import { describe, it, expect } from 'vitest'
import {
  empleadoCrearSchema, empleadoEditarSchema,
  equipoCrearSchema, equipoEditarSchema,
  licenciaCrearSchema, licenciaEditarSchema, ticketEditarSchema, vincularSchema,
  ticketCrearSchema, ticketPublicoSchema, comentarioSchema,
  idSchema, primerError,
} from './schemas'

const empleadoOk = {
  first_name: 'Ana', last_name: 'López', email: 'ana@mpl.hn',
  sede: 'TGU', dept: 'Finanzas', status: 'active',
  start_date: '2026-01-15', end_date: null, id_usuario: 'alopez', notes: '',
}

const UUID = '3f4d2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f'

describe('empleadoCrearSchema', () => {
  it('acepta un empleado válido', () => {
    expect(empleadoCrearSchema.safeParse(empleadoOk).success).toBe(true)
  })

  it('recorta espacios', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '  Ana  ' })
    expect(r.success && r.data.first_name).toBe('Ana')
  })

  it('exige nombre y apellido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '' }).success).toBe(false)
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, last_name: '   ' }).success).toBe(false)
  })

  it('exige un correo válido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, email: 'no-es-correo' }).success).toBe(false)
  })

  it('rechaza sedes fuera del catálogo', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, sede: 'XYZ' }).success).toBe(false)
  })

  it('descarta campos que el cliente no debe poder escribir', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, id: 'inyectado', created_at: '1999-01-01' })
    expect(r.success).toBe(true)
    expect(r.success && 'id' in r.data).toBe(false)
    expect(r.success && 'created_at' in r.data).toBe(false)
  })

  it('acepta fechas vacías como null', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, start_date: '' })
    expect(r.success && r.data.start_date).toBeNull()
  })

  it('rechaza fechas con formato inválido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, start_date: '15/01/2026' }).success).toBe(false)
  })
})

/**
 * La capa organizacional de RRHH que vive en `employees`. Es la prueba de que el esquema DEJA
 * PASAR estas columnas: son una lista blanca, y mientras no estuvieran declaradas el formulario
 * de IT Manager las mandaba y `z.object()` las tiraba en silencio — el <select> de departamento
 * se movía y no guardaba nada.
 */
describe('empleadoCampos: la capa organizacional de RRHH', () => {
  // `empresa_id` NO va acá: a diferencia de las otras tres relaciones, el esquema de EDICIÓN la
  // descarta a propósito. Ver el describe 'empleadoEditarSchema descarta empresa_id' más abajo.
  const RELACIONES = ['departamento_id', 'puesto_id', 'jefe_id'] as const

  it.each(RELACIONES)('deja pasar %s cuando es un uuid', campo => {
    const r = empleadoEditarSchema.safeParse({ [campo]: UUID })
    expect(r.success && r.data[campo]).toBe(UUID)
  })

  it.each(RELACIONES)('guarda %s vacío como null, no como cadena', campo => {
    const r = empleadoEditarSchema.safeParse({ [campo]: '' })
    expect(r.success && r.data[campo]).toBeNull()
  })

  it.each(RELACIONES)('rechaza un %s que no es uuid', campo => {
    expect(empleadoEditarSchema.safeParse({ [campo]: 'no-es-uuid' }).success).toBe(false)
  })

  it('deja pasar tipo_contrato como texto', () => {
    const r = empleadoEditarSchema.safeParse({ tipo_contrato: 'indefinido' })
    expect(r.success && r.data.tipo_contrato).toBe('indefinido')
  })

  it('acota el largo de tipo_contrato', () => {
    expect(empleadoEditarSchema.safeParse({ tipo_contrato: 'x'.repeat(81) }).success).toBe(false)
  })

  /**
   * El corazón del bug que este cambio cierra, escrito como el formulario lo manda: `form` viaja
   * completo, así que si el esquema descarta una de estas columnas el usuario mueve el desplegable
   * y no pasa nada. Comparar el objeto ENTERO —y no campo por campo— es lo que hace que agregar un
   * campo al formulario sin agregarlo al esquema vuelva a fallar acá.
   *
   * `empresa_id` NO está en `delFormulario`: a diferencia de las otras tres relaciones, esa el
   * esquema de edición la descarta a propósito (ver el describe de más abajo). Meterla acá haría
   * que este test volviera a exigir que 'empresa_id' viaje en edición, que es justo el bug que se
   * cerró.
   */
  it('no descarta ninguna columna organizacional editable del formulario', () => {
    const delFormulario = {
      departamento_id: UUID, puesto_id: UUID, jefe_id: UUID,
      tipo_contrato: 'indefinido',
    }
    const r = empleadoEditarSchema.safeParse(delFormulario)
    expect(r.success && r.data).toEqual(delFormulario)
  })

  /**
   * Los `.default()` van en el `.extend` del esquema de alta, NUNCA en `empleadoCampos`: en zod 4
   * `.partial()` los conserva, y un `update` de una sola columna terminaría escribiendo null sobre
   * la empresa, el departamento, el puesto y la jefatura de la fila.
   */
  it('editar una sola columna no arrastra defaults de las organizacionales', () => {
    const r = empleadoEditarSchema.safeParse({ dept: 'TI' })
    expect(r.success && Object.keys(r.data)).toEqual(['dept'])
  })

  it('el alta sí las rellena con sus defaults', () => {
    const r = empleadoCrearSchema.safeParse(empleadoOk)
    expect(r.success && r.data.empresa_id).toBeNull()
    expect(r.success && r.data.departamento_id).toBeNull()
    expect(r.success && r.data.puesto_id).toBeNull()
    expect(r.success && r.data.jefe_id).toBeNull()
    expect(r.success && r.data.tipo_contrato).toBe('')
  })
})

describe('empleadoEditarSchema', () => {
  it('acepta un cambio parcial', () => {
    const r = empleadoEditarSchema.safeParse({ dept: 'TI' })
    expect(r.success && r.data).toEqual({ dept: 'TI' })
  })

  it('rechaza un objeto vacío', () => {
    expect(empleadoEditarSchema.safeParse({}).success).toBe(false)
  })

  it('sigue validando los campos que sí vienen', () => {
    expect(empleadoEditarSchema.safeParse({ email: 'malo' }).success).toBe(false)
  })
})

/**
 * El traslado de empresa tiene su propio flujo (§8.2 del diseño de multiempresa): devuelve los
 * equipos, libera las licencias, reasigna departamento y puesto, reasigna a la gente que reporta
 * a la persona si es jefe, y resuelve sus vacaciones pendientes. Nada de eso corre si `empresa_id`
 * se cuela por un `update` de la ficha de IT Manager, así que este es el invariante que impide que
 * alguien "empareje" los dos esquemas creyendo que fue un olvido dejarla fuera de la edición.
 */
describe('empleadoEditarSchema descarta empresa_id: el traslado de empresa no es un update de ficha', () => {
  it('descarta empresa_id aunque venga en la entrada', () => {
    const r = empleadoEditarSchema.safeParse({ dept: 'TI', empresa_id: UUID })
    expect(r.success && 'empresa_id' in r.data).toBe(false)
    expect(r.success && r.data).toEqual({ dept: 'TI' })
  })

  it('empleadoCrearSchema sigue aceptando empresa_id: employees.empresa_id es NOT NULL', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, empresa_id: UUID })
    expect(r.success && r.data.empresa_id).toBe(UUID)
  })
})

// Regresión: en zod 4 `.partial()` conserva los `.default()`. Si los esquemas
// de edición llevaran defaults, editar un solo campo sobrescribiría el resto de
// la fila con valores en blanco.
describe('los esquemas de edición no inventan campos', () => {
  it('equipoEditarSchema devuelve solo lo enviado', () => {
    const r = equipoEditarSchema.safeParse({ status: 'maintenance' })
    expect(r.success && r.data).toEqual({ status: 'maintenance' })
  })

  it('licenciaEditarSchema devuelve solo lo enviado', () => {
    const r = licenciaEditarSchema.safeParse({ total_units: 5 })
    expect(r.success && r.data).toEqual({ total_units: 5 })
  })

  it('ticketEditarSchema devuelve solo lo enviado', () => {
    const r = ticketEditarSchema.safeParse({ status: 'resuelto' })
    expect(r.success && r.data).toEqual({ status: 'resuelto' })
  })

  it('los tres rechazan un objeto vacío', () => {
    expect(equipoEditarSchema.safeParse({}).success).toBe(false)
    expect(licenciaEditarSchema.safeParse({}).success).toBe(false)
    expect(ticketEditarSchema.safeParse({}).success).toBe(false)
  })
})

describe('equipoCrearSchema', () => {
  const equipoOk = {
    type: 'laptop', brand: 'Dell', model: 'Latitude', serie: 'SN1',
    purchase_date: '2026-02-01', purchase_price: 950, status: 'available',
    assigned_to_id: null, assigned_date: null, anydesk: '', it_tag: '', notes: '',
  }

  it('acepta un equipo válido', () => {
    expect(equipoCrearSchema.safeParse(equipoOk).success).toBe(true)
  })

  it('exige marca', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, brand: '' }).success).toBe(false)
  })

  it('rechaza precios negativos', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, purchase_price: -1 }).success).toBe(false)
  })

  it('rechaza tipos y estados fuera del catálogo', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, type: 'tostadora' }).success).toBe(false)
    expect(equipoCrearSchema.safeParse({ ...equipoOk, status: 'perdido' }).success).toBe(false)
  })
})

describe('condición del equipo', () => {
  const base = { type: 'laptop', brand: 'Dell' }

  it('crear acepta condición válida y null, rechaza una fuera del catálogo', () => {
    expect(equipoCrearSchema.safeParse({ ...base, condicion: 'usada' }).success).toBe(true)
    expect(equipoCrearSchema.safeParse({ ...base, condicion: null }).success).toBe(true)
    expect(equipoCrearSchema.safeParse({ ...base, condicion: 'rota' }).success).toBe(false)
  })

  it('crear da null por defecto', () => {
    const r = equipoCrearSchema.safeParse(base)
    expect(r.success && r.data.condicion).toBeNull()
  })

  it('editar acepta { condicion } solo', () => {
    const r = equipoEditarSchema.safeParse({ condicion: 'nueva' })
    expect(r.success && r.data).toEqual({ condicion: 'nueva' })
  })
})

describe('licenciaCrearSchema', () => {
  const licOk = {
    name: 'Zoom', provider: 'Zoom', plan: 'Pro',
    cost_per_unit: 15, billing_cycle: 'monthly', total_units: 10,
    renewal_date: '2026-12', payment_method: 'Tarjeta', notes: '',
  }

  it('acepta una licencia válida', () => {
    expect(licenciaCrearSchema.safeParse(licOk).success).toBe(true)
  })

  it('exige nombre', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, name: '' }).success).toBe(false)
  })

  it('exige al menos una unidad', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, total_units: 0 }).success).toBe(false)
  })

  it('rechaza unidades no enteras', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, total_units: 2.5 }).success).toBe(false)
  })

  it('acepta renewal_date vacío pero rechaza formatos que no sean AAAA-MM', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '' }).success).toBe(true)
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '2026-12-01' }).success).toBe(false)
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '2026-13' }).success).toBe(false)
  })

  it('la licencia acepta un SKU de Google y la cadena vacía se guarda como null', () => {
    const conSku = licenciaCrearSchema.safeParse({ name: 'Workspace', google_sku_id: '1010020020' })
    expect(conSku.success && conSku.data.google_sku_id).toBe('1010020020')

    const vacio = licenciaCrearSchema.safeParse({ name: 'Adobe', google_sku_id: '' })
    expect(vacio.success && vacio.data.google_sku_id).toBeNull()

    const ausente = licenciaCrearSchema.safeParse({ name: 'Adobe' })
    expect(ausente.success && ausente.data.google_sku_id).toBeNull()
  })

  // La regla de este archivo: el esquema de edición NO rellena lo que no se mandó.
  it('editar sin tocar el SKU no lo pisa', () => {
    const r = licenciaEditarSchema.safeParse({ name: 'Otro nombre' })
    expect(r.success && 'google_sku_id' in r.data).toBe(false)
  })
})

describe('ticketCrearSchema', () => {
  const tOk = { title: 'No enciende', description: 'detalle', type: 'soporte', priority: 'alta' }

  it('acepta un ticket válido', () => {
    expect(ticketCrearSchema.safeParse(tOk).success).toBe(true)
  })

  it('exige título', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, title: '   ' }).success).toBe(false)
  })

  it('limita el largo del título', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, title: 'x'.repeat(201) }).success).toBe(false)
  })

  it('convierte cadenas vacías de relaciones en null', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, employee_id: '', asset_id: '', license_id: '' })
    expect(r.success && r.data.employee_id).toBeNull()
  })

  it('rechaza un employee_id que no sea uuid', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, employee_id: '123' }).success).toBe(false)
  })

  it('no permite que el cliente fije el estado', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, status: 'resuelto' })
    expect(r.success && 'status' in r.data).toBe(false)
  })

  it('no permite que el cliente fije created_by ni created_by_email', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, created_by: 'Otro', created_by_email: 'otro@mpl.hn' })
    expect(r.success && 'created_by' in r.data).toBe(false)
    expect(r.success && 'created_by_email' in r.data).toBe(false)
  })
})

describe('ticketPublicoSchema', () => {
  it('exige sede del catálogo', () => {
    const base = { title: 'Internet caído', description: '', type: 'soporte', sede: 'TGU' }
    expect(ticketPublicoSchema.safeParse(base).success).toBe(true)
    expect(ticketPublicoSchema.safeParse({ ...base, sede: 'XX' }).success).toBe(false)
  })

  it('no acepta prioridad del cliente: la decide el servidor', () => {
    const r = ticketPublicoSchema.safeParse({ title: 't', description: '', type: 'soporte', sede: 'TGU', priority: 'critica' })
    expect(r.success && 'priority' in r.data).toBe(false)
  })
})

describe('comentarioSchema', () => {
  it('exige mensaje no vacío', () => {
    expect(comentarioSchema.safeParse({ ticket_id: UUID, message: '' }).success).toBe(false)
  })

  it('acepta un comentario válido', () => {
    expect(comentarioSchema.safeParse({ ticket_id: UUID, message: 'Ya se revisó' }).success).toBe(true)
  })
})

describe('idSchema', () => {
  it('exige uuid', () => {
    expect(idSchema.safeParse(UUID).success).toBe(true)
    expect(idSchema.safeParse('123').success).toBe(false)
  })
})

describe('primerError', () => {
  it('devuelve el primer mensaje de validación', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '' })
    expect(primerError(r)).toBe('El nombre es requerido')
  })

  it('devuelve un genérico si no hay issues', () => {
    expect(primerError({ success: true })).toBe('Los datos enviados no son válidos')
  })
})

describe('vincularSchema', () => {
  const UUID_2 = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d'

  it('acepta un padre y varios hijos', () => {
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: [UUID_2] }).success).toBe(true)
  })

  it('exige al menos un hijo', () => {
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: [] }).success).toBe(false)
  })

  it('rechaza ids que no sean uuid', () => {
    expect(vincularSchema.safeParse({ padre_id: '123', hijos: [UUID_2] }).success).toBe(false)
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: ['123'] }).success).toBe(false)
  })
})

describe('parent_id en los esquemas de equipo', () => {
  const equipoOk = {
    type: 'monitor', brand: 'Dell', model: 'P2419', serie: 'M1',
    purchase_date: null, purchase_price: 0, status: 'available',
    assigned_to_id: null, assigned_date: null, anydesk: '', it_tag: '', notes: '',
  }

  it('acepta un parent_id uuid al crear', () => {
    const r = equipoCrearSchema.safeParse({ ...equipoOk, parent_id: UUID })
    expect(r.success && r.data.parent_id).toBe(UUID)
  })

  it('la cadena vacía se guarda como null', () => {
    const r = equipoCrearSchema.safeParse({ ...equipoOk, parent_id: '' })
    expect(r.success && r.data.parent_id).toBeNull()
  })

  it('sin parent_id queda null', () => {
    const r = equipoCrearSchema.safeParse(equipoOk)
    expect(r.success && r.data.parent_id).toBeNull()
  })

  it('editar solo el parent_id no inventa los demás campos', () => {
    const r = equipoEditarSchema.safeParse({ parent_id: UUID })
    expect(r.success && r.data).toEqual({ parent_id: UUID })
  })
})
