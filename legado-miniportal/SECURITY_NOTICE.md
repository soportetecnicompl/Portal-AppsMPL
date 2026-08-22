# Aviso de seguridad — 2026-07-07

> ## ✅ RESUELTO — 2026-08-21
> Ambas credenciales fueron **rotadas** por el equipo (confirmado 2026-08-21): la API key de n8n se regeneró y la contraseña FTP de Hostinger se cambió. Las credenciales expuestas quedaron invalidadas. Este aviso se conserva como registro histórico.

Durante la planificación del proyecto se encontraron dos credenciales en texto plano dentro de este proyecto. Ya se redactaron del código donde fue posible, pero **las dos credenciales reales deben rotarse cuanto antes**, porque ya estuvieron expuestas (incluyendo en esta conversación) y redactarlas del código no invalida la credencial original.

## 1. API key de n8n — ✅ rotada (2026-08-21) · ya limpiada del código

Estaba hardcodeada en 13 archivos dentro de `.claude/*.js` y en `.claude/settings.local.json`. Se reemplazó por `process.env.N8N_API_KEY` en los scripts, y por un placeholder en el archivo de settings.

**Acción pendiente (manual, no puedo hacerla yo):**
1. Entra a tu instancia n8n (`n8n.mplasesores.com`) → Settings → API → regenera/revoca la API key actual.
2. Copia `.env.example` a `.env` en la raíz del proyecto y pon ahí la nueva key: `N8N_API_KEY=tu_nueva_key`.
3. Los scripts en `.claude/` ahora requieren esa variable para ejecutarse (`node --env-file=.env .claude/algun-script.js` o exportando la variable antes de correrlos).

## 2. Contraseña FTP de Hostinger — ✅ rotada (2026-08-21)

`.vscode/sftp.json` tiene la contraseña del usuario FTP `u270753484.localizadoc.com` en texto plano. No pude editar ese archivo directamente (está protegido en esta sesión), así que queda pendiente por tu parte:

**Acción pendiente (manual, urgente):**
1. Entra al hPanel de Hostinger → Archivos → Cuentas FTP → cambia la contraseña de ese usuario.
2. Actualiza el campo `"password"` en `.vscode/sftp.json` con la nueva contraseña.
3. Ese archivo ya quedó excluido en el nuevo `.gitignore` del proyecto, para que si en algún momento se inicializa git aquí, no se suba por accidente.

## Contexto

Ninguno de estos dos archivos estaba bajo control de versiones (no hay repositorio git en esta carpeta), así que el riesgo no es de historial de git, sino de que las credenciales vivieran en texto plano en disco. Aun así, ambas deben rotarse — no basta con borrarlas del archivo.
