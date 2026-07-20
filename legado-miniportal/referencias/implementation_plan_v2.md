# MPL MiniPortal → Portal Dual (Interno + Cliente)

## Contexto

Actualmente el MiniPortal es un sitio estático (HTML + JS + Tailwind CDN) que consulta Salesforce vía webhooks de N8N. Funciona como herramienta **interna** para el personal de MPL, donde cualquiera puede buscar pólizas por identidad sin autenticación.

Se necesita mantener esa funcionalidad **interna** y agregar un **Portal del Cliente** donde los asegurados puedan:
- Autenticarse con su cuenta
- Ver sus pólizas y reclamos (solo los suyos)
- Crear nuevos reclamos médicos
- Actualizar su información de perfil

> [!IMPORTANT]
> **Decisión clave**: Ambos portales viven en el **mismo codebase** y proyecto Next.js, diferenciados por **roles y rutas**.

---

## Arquitectura General

```mermaid
graph TB
    subgraph "MPL Portal - Next.js App"
        subgraph "Público"
            LOGIN[Login / Registro]
        end

        subgraph "Portal del Cliente (rol: cliente)"
            CD[Dashboard - Mis Pólizas]
            CR[Crear Reclamo]
            CH[Historial de Reclamos]
            CP[Mi Perfil]
        end

        subgraph "Portal Interno (rol: admin/agente)"
            IB[Buscar por Identidad]
            IP[Ver Pólizas de Cualquier Cliente]
            IR[Crear Reclamo por Cualquier Cliente]
            AU[Gestión de Usuarios]
            AD[Dashboard Admin - Métricas]
        end
    end

    subgraph "Supabase"
        AUTH[Auth - Email/Password]
        DB[(PostgreSQL + RLS)]
    end

    subgraph "Integraciones Existentes"
        N8N[N8N Webhooks]
        SF[Salesforce]
    end

    LOGIN --> AUTH
    CD --> N8N
    IB --> N8N
    N8N --> SF
    CR --> N8N
    IR --> N8N
    AU --> DB
    CD --> DB
    CP --> DB
```

---

## Roles y Permisos

| Capacidad | `cliente` | `agente` | `admin` |
|-----------|:---------:|:--------:|:-------:|
| Ver **sus propias** pólizas y reclamos | ✅ | ✅ | ✅ |
| Crear reclamos para **sí mismo** | ✅ | ✅ | ✅ |
| Buscar pólizas por **cualquier identidad** | ❌ | ✅ | ✅ |
| Crear reclamos para **cualquier cliente** | ❌ | ✅ | ✅ |
| Actualizar **su propio perfil** | ✅ | ✅ | ✅ |
| **Gestionar usuarios** (aprobar, bloquear, asignar SF ID) | ❌ | ❌ | ✅ |
| Ver **métricas y dashboards admin** | ❌ | ❌ | ✅ |

> [!NOTE]
> El rol `agente` es el equivalente al uso actual del MiniPortal — el personal interno que busca y gestiona reclamos para cualquier cliente. El rol `admin` hereda todo lo del agente + gestión de usuarios.

---

## Flujos de Usuario

### Flujo del Cliente

```mermaid
sequenceDiagram
    actor C as Cliente
    participant App as Frontend
    participant Auth as Supabase Auth
    participant DB as Supabase DB
    participant N8N as N8N Webhook
    participant SF as Salesforce

    C->>App: Registro (nombre, email, identidad, teléfono, contraseña)
    App->>Auth: Crear cuenta
    Auth->>C: Email de verificación
    C->>Auth: Confirma email
    App->>DB: Crear perfil en 'usuarios'
    App->>N8N: POST /validar-identidad {identidad}
    N8N->>SF: Buscar Account por identidad
    
    alt Existe en SF
        N8N-->>App: {existe: true, sf_account_id}
        App->>DB: Actualizar perfil: sf_account_id, estado='verificado'
        App-->>C: ✅ Acceso al Dashboard
    else No existe en SF
        N8N-->>App: {existe: false}
        App->>DB: estado='pendiente'
        App-->>C: ⏳ "Cuenta pendiente de verificación"
    end

    Note over C,App: Después del login...
    C->>App: Accede a Dashboard
    App->>DB: Obtener perfil (sf_account_id)
    App->>N8N: POST /consultar-polizas-auth {sf_account_id, jwt}
    N8N-->>App: Pólizas + reclamos del cliente
    App-->>C: Dashboard con sus pólizas (sin búsqueda manual)
```

### Flujo del Agente Interno

```mermaid
sequenceDiagram
    actor A as Agente MPL
    participant App as Frontend
    participant Auth as Supabase Auth
    participant N8N as N8N

    A->>App: Login (email + password)
    App->>Auth: Autenticar
    Auth-->>App: JWT (rol=agente)
    App-->>A: Vista Interna - Buscador por Identidad

    A->>App: Busca identidad "0801-1990-12345"
    App->>N8N: POST /consultar-polizas {identidad, jwt}
    N8N-->>App: Pólizas del cliente buscado
    App-->>A: Resultados (igual que el MiniPortal actual)
    
    A->>App: Crea reclamo para un paciente
    App->>N8N: POST /reclamo-gastos-medicos (form + jwt)
    N8N-->>App: Reclamo procesado
```

---

## Estructura de Páginas y Rutas

```
/                               → Redirect a /login o /dashboard según estado de sesión
/login                          → Login (email + password)
/registro                       → Registro de cliente nuevo
/verificar-email                → Pantalla post-registro "revisa tu email"
/cuenta-pendiente               → Pantalla para cuentas sin vincular a SF

── Portal del Cliente ──
/dashboard                      → Mis Pólizas (carga automática por sf_account_id)
/dashboard/reclamo/nuevo        → Formulario de nuevo reclamo
/dashboard/reclamo/exito        → Confirmación post-envío
/dashboard/perfil               → Ver y editar info personal

── Portal Interno (agente + admin) ──
/interno                        → Buscador por identidad (como MiniPortal actual)
/interno/resultados             → Pólizas del cliente buscado
/interno/reclamo/nuevo          → Crear reclamo para cualquier cliente

── Panel Admin ──
/admin                          → Dashboard con métricas
/admin/usuarios                 → Lista de usuarios (filtros por estado/rol)
/admin/usuarios/[id]            → Detalle/edición de usuario
```

### Protección de Rutas (Middleware Next.js)

```
/dashboard/*     → Requiere: sesión activa + estado='verificado'
/interno/*       → Requiere: sesión activa + rol IN ('agente', 'admin')  
/admin/*         → Requiere: sesión activa + rol = 'admin'
```

---

## Modelo de Base de Datos (Supabase)

```mermaid
erDiagram
    usuarios {
        uuid id PK "= auth.users.id"
        text nombre_completo
        text email "unique"
        text identidad "unique, nullable para agentes"
        text telefono
        text direccion "nullable"
        text sf_account_id "nullable - ID de Salesforce"
        enum estado "pendiente | verificado | bloqueado"
        enum rol "cliente | agente | admin"
        text avatar_url "nullable"
        timestamp created_at
        timestamp updated_at
        timestamp last_login
    }

    sesiones_log {
        uuid id PK
        uuid user_id FK
        text ip_address
        text user_agent
        text accion "login | logout | busqueda | reclamo"
        jsonb metadata "detalles extra"
        timestamp created_at
    }

    usuarios ||--o{ sesiones_log : "genera"
```

### Row Level Security

```sql
-- Los clientes solo ven su propio perfil
CREATE POLICY "clientes_su_perfil" ON usuarios
    FOR SELECT USING (auth.uid() = id);

-- Clientes pueden actualizar solo su propio perfil (campos limitados)
CREATE POLICY "clientes_editan_perfil" ON usuarios
    FOR UPDATE USING (auth.uid() = id)
    WITH CHECK (
        -- Solo pueden cambiar estos campos, no rol ni estado
        rol = (SELECT rol FROM usuarios WHERE id = auth.uid())
        AND estado = (SELECT estado FROM usuarios WHERE id = auth.uid())
    );

-- Admins ven y modifican todo
CREATE POLICY "admins_acceso_total" ON usuarios
    FOR ALL USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid()) = 'admin'
    );

-- Agentes pueden ver todos los perfiles (lectura)
CREATE POLICY "agentes_lectura" ON usuarios
    FOR SELECT USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid()) IN ('agente', 'admin')
    );
```

---

## Diseño de UI

### Portal del Cliente — Dashboard

El dashboard del cliente será una vista limpia y personal:

- **Header**: Saludo personalizado ("Hola, Juan"), avatar, botón de perfil/logout
- **Tarjetas de pólizas**: Cargadas automáticamente por su `sf_account_id` (sin buscador)
- **Cada póliza muestra**: Aseguradora, número, estado, vencimiento, dependientes, botón "Nuevo Reclamo"
- **Historial de reclamos**: Tabla dentro de cada póliza (igual que ahora)
- **Sección de Perfil**: Formulario para editar nombre, teléfono, dirección, foto

### Portal Interno — Buscador

Mantiene la experiencia actual del MiniPortal:

- **Buscador por identidad**: Campo + botón "Consultar"
- **Resultados**: Idénticos a los actuales (tarjetas de pólizas con dependientes, historial, botones de reclamo)
- **Diferencia visual**: Badge "Modo Interno" en la navbar, colores ligeramente diferentes para distinguir contexto

### Navbar Adaptativa

```
┌─────────────────────────────────────────────────┐
│  MPL Asesores                                   │
│  Portal de Reclamos         [Perfil ▼] [Salir]  │
│                                                  │
│  [Cliente ve: Dashboard | Perfil]               │
│  [Agente ve: Buscador | Dashboard]              │
│  [Admin ve: Buscador | Dashboard | Admin]       │
└─────────────────────────────────────────────────┘
```

---

## Cambios en N8N

### Nuevo: `POST /validar-identidad`
- Recibe: `{ identidad: string }`
- Busca Account en Salesforce por identidad
- Retorna: `{ existe: boolean, sf_account_id?: string, nombre?: string }`

### Modificación: `POST /consultar-polizas`
- Agregar validación de JWT token (header `Authorization: Bearer ...`)
- Nuevo modo: recibir `sf_account_id` directamente (para clientes autenticados)
- Mantener modo legacy: recibir `identidad` (para uso interno con JWT de agente/admin)

### Modificación: `POST /reclamo-gastos-medicos`
- Agregar validación de JWT token
- Sin cambios funcionales

---

## Stack Tecnológico

| Componente | Tecnología | Justificación |
|-----------|-----------|---------------|
| **Framework** | Next.js 14 (App Router) | SSR, middleware para protección de rutas, API routes |
| **Estilos** | Tailwind CSS 3 (CDN → instalado) | Mantenemos diseño actual, ahora compilado |
| **Auth + DB** | Supabase | Auth integrada, PostgreSQL, RLS, gratis hasta 50K MAU |
| **Integraciones** | N8N (existente) | Reutilizamos webhooks de SF con validación JWT |
| **Despliegue** | Hostinger | Según requisito del usuario |

> [!WARNING]
> ### Consideración sobre Hostinger
> Next.js requiere un entorno Node.js para funcionar (server-side rendering, middleware, API routes). Hostinger ofrece hosting Node.js en sus planes **VPS** y **Cloud**, pero **NO** en planes de hosting compartido estándar.
> 
> **Opciones:**
> 1. **Hostinger VPS/Cloud**: Instalar Node.js y desplegar con PM2 o Docker
> 2. **Next.js Static Export**: Exportar como sitio estático (`output: 'export'`), pierde SSR y middleware pero funciona en hosting compartido. En este caso, la protección de rutas se haría 100% del lado del cliente.
> 3. **Vercel (gratis)** como alternativa: Despliegue zero-config para Next.js, con dominio personalizado
>
> **Necesito saber qué plan de Hostinger tienes actualmentepara determinar la mejor ruta.**

---

## Fases de Implementación

### Fase 1: Fundación del Proyecto (2-3 días)
- Crear proyecto Next.js 14 con Tailwind CSS
- Configurar estructura de carpetas (`/app/dashboard`, `/app/interno`, `/app/admin`)
- Configurar Supabase (proyecto, tablas, RLS policies)
- Migrar el diseño visual actual (navbar, cards, formularios) a componentes React
- Implementar layout base con navbar adaptativa por rol

### Fase 2: Autenticación + Registro (2-3 días)
- Páginas de Login y Registro
- Integración con Supabase Auth (email + password)
- Verificación de email
- Flujo de vinculación con Salesforce (webhook `/validar-identidad`)
- Pantalla de "cuenta pendiente" para usuarios no encontrados en SF
- Middleware de protección de rutas

### Fase 3: Portal del Cliente (3-4 días)
- Dashboard con carga automática de pólizas (por `sf_account_id`)
- Tarjetas de pólizas con dependientes y estado
- Historial de reclamos por póliza (con vista de detalle expandible)
- Formulario de nuevo reclamo (migrar lógica actual + drag & drop de archivos)
- Página de confirmación de reclamo enviado
- **Página de Perfil**: ver y editar nombre, teléfono, dirección

### Fase 4: Portal Interno — Migración del MiniPortal (2 días)
- Migrar la vista actual de búsqueda por identidad a `/interno`
- Misma funcionalidad que el MiniPortal actual pero con autenticación
- Badge visual "Modo Interno" para distinguir contexto
- Protección: solo accesible para roles `agente` y `admin`

### Fase 5: Panel Admin (2-3 días)
- Dashboard con métricas (usuarios registrados, pendientes, reclamos del mes)
- Lista de usuarios con filtros (por estado, rol, fecha)
- Detalle de usuario: asignar SF ID manualmente, cambiar estado, cambiar rol
- Historial de actividad (log de sesiones)

### Fase 6: Securización y Testing (1-2 días)
- Validación JWT en webhooks de N8N
- Testing end-to-end de todos los flujos
- Pruebas de seguridad (acceso cruzado, inyección, etc.)
- Deploy final en Hostinger

**Estimación total: 12-17 días**

---

## Decisiones Pendientes

> [!IMPORTANT]
> ### Necesito tu input en estos puntos:

1. **Plan de Hostinger**: ¿Tienes VPS/Cloud o hosting compartido? Esto determina si podemos usar Next.js con SSR o necesitamos static export (o cambiar a Vercel).

2. **Supabase**: ¿Ya tienes cuenta de Supabase o creamos una nueva? (Plan gratuito: 50K MAU, 500MB DB, 1GB storage).

3. **Registro abierto o por invitación**: ¿Cualquier persona puede registrarse como cliente, o solo personas que MPL invite?

4. **Dominio**: ¿Usarás un subdominio como `portal.mplasesores.com` o el dominio actual?

5. **Notificaciones**: ¿Quieres recibir alertas (Slack/email) cuando un cliente se registra y queda pendiente de aprobación?
