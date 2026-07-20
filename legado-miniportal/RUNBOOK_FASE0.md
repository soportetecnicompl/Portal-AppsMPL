# Runbook Fase 0 — pasos manuales (fuera de mi acceso)

Esto no lo puedo ejecutar yo: requiere entrar a la consola de Salesforce Setup y al panel de n8n con tus credenciales. Es la parte crítica antes de que Salesforce retire el flujo OAuth actual (Winter '27).

## 1. Rotar la API key de n8n (ya expuesta, hazlo primero)

1. Entra a `n8n.mplasesores.com` → ícono de usuario → **Settings** → **API**.
2. Revoca la API key actual y genera una nueva.
3. Guarda la nueva key en `.env` (ver `.env.example` en este proyecto) como `N8N_API_KEY=...`.
4. Nunca la vuelvas a pegar directo en un script — todos los scripts de `.claude/` ya se actualizaron para leerla de la variable de entorno.

## 2. Rotar la contraseña FTP de Hostinger

1. hPanel de Hostinger → **Archivos** → **Cuentas FTP** → usuario `u270753484.localizadoc.com` → cambiar contraseña.
2. Actualiza `.vscode/sftp.json` con la nueva contraseña (ese archivo ya quedó fuera del `.gitignore` para protegerlo a futuro).

## 3. Crear el Connected App con JWT Bearer Flow en Salesforce

Esto reemplaza el flujo username-password que Salesforce ya empezó a restringir (septiembre 2025) y que retira por completo en Winter '27.

1. Generar un certificado digital (una sola vez):
   ```
   openssl req -x509 -sha256 -nodes -days 3650 -newkey rsa:2048 -keyout mpl_jwt.key -out mpl_jwt.crt
   ```
   Guarda `mpl_jwt.key` (privada) y `mpl_jwt.crt` (pública) en un lugar seguro — nunca en el repo.

2. En Salesforce Setup → **App Manager** → **New Connected App**:
   - Habilita "Enable OAuth Settings".
   - Marca **"Use digital signatures"** y sube `mpl_jwt.crt`.
   - Callback URL: cualquier valor válido (no se usa en este flujo, ej. `https://login.salesforce.com/services/oauth2/callback`).
   - OAuth Scopes: `api`, `refresh_token`, `offline_access` (los mínimos necesarios).
   - Guarda y copia el **Consumer Key** que te genera.

3. Crea un **usuario de integración dedicado** (no el usuario personal de nadie), con un Perfil o Permission Set que solo dé acceso a los objetos que el portal necesita (Case, Poliza__c, la OT, Endoso, Cobros) — no Administrador del Sistema completo.

4. En **Manage Connected Apps** → Policies del Connected App: en "Permitted Users" selecciona "Admin approved users are pre-authorized" y asigna el perfil/permission set del usuario de integración.

## 4. Cambiar la credencial en n8n

1. En n8n → Credentials → **New** → busca "Salesforce JWT" (no "Salesforce OAuth2").
2. Client ID: el Consumer Key del paso 3.2.
3. Private Key: contenido completo de `mpl_jwt.key`.
4. Username: el correo del usuario de integración del paso 3.3.
5. Environment: **Production** (no marques Sandbox — hay un bug conocido en 2026 donde n8n fuerza `test.salesforce.com` como audiencia en modo sandbox y Salesforce ya no lo acepta tras el cambio de Spring '26).

6. En cada uno de estos workflows, reemplaza la credencial vieja por la nueva:
   - `Buscar Poliza Detalle1`
   - `Obtener Datos de Poliza`
   - `Crear Reclamo Final`
   - `Datos del Reclamo`

7. Ejecuta cada workflow manualmente una vez para confirmar que responde antes de dar por cerrada la migración.

## Checklist final

- [ ] API key de n8n rotada y en `.env`
- [ ] Contraseña FTP de Hostinger rotada
- [ ] Certificado digital generado y guardado fuera del repo
- [ ] Connected App JWT creado en Salesforce
- [ ] Usuario de integración creado con permisos acotados
- [ ] Credencial JWT nueva en n8n, probada en los 4 workflows
