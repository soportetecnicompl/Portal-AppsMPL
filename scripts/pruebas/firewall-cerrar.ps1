# npm run pruebas:db:cerrar-red — bloquea la ENTRADA desde la red a los puertos de Supabase local.
#
# SOLO lo corre una persona, a mano, en PowerShell COMO ADMINISTRADOR. Ningún otro script lo llama.
#
# La CLI de Supabase publica los puertos de la pila local (API 55321, Postgres 55322 con
# postgres/postgres, Studio 55323, ...) en TODAS las interfaces, así que otro equipo de la red local
# podría llegar a ellos. Esta regla bloquea la entrada TCP a 55320-55329. Windows no filtra el
# tráfico de loopback, así que desde esta misma máquina (127.0.0.1 / localhost) todo sigue andando.
# Una regla de bloqueo gana sobre las de permitir que agregue Docker Desktop.
#
# Para quitarla: npm run pruebas:db:abrir-red

$ErrorActionPreference = 'Stop'
$NOMBRE = 'MPL Portal - pruebas locales - bloquear Supabase 55320-55329'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host ''
  Write-Host 'ERROR: esto necesita PowerShell COMO ADMINISTRADOR.' -ForegroundColor Red
  Write-Host 'Abrí "Windows PowerShell" con clic derecho > "Ejecutar como administrador", andá a la'
  Write-Host 'carpeta del repo y volvé a correr: npm run pruebas:db:cerrar-red'
  Write-Host ''
  exit 1
}

# Idempotente: si ya existe, se reemplaza en vez de duplicarla.
Get-NetFirewallRule -DisplayName $NOMBRE -ErrorAction SilentlyContinue | Remove-NetFirewallRule

New-NetFirewallRule -DisplayName $NOMBRE `
  -Description 'Acceso de pruebas SOLO LOCAL del portal MPL (docs/pruebas-local.md). Bloquea la entrada desde la red a la pila local de Supabase.' `
  -Direction Inbound -Action Block -Protocol TCP -LocalPort 55320-55329 -Profile Any | Out-Null

Write-Host ''
Write-Host "Regla creada: $NOMBRE" -ForegroundColor Green
Write-Host 'La entrada TCP a 55320-55329 desde otros equipos queda bloqueada. Desde esta máquina sigue andando.'
Write-Host 'Para quitarla: npm run pruebas:db:abrir-red'
Write-Host ''
