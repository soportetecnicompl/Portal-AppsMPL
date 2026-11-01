# npm run pruebas:db:abrir-red — quita la regla que puso pruebas:db:cerrar-red.
#
# SOLO lo corre una persona, a mano, en PowerShell COMO ADMINISTRADOR. Quita únicamente la regla con
# este nombre exacto; no toca ninguna otra regla ni la configuración del firewall.

$ErrorActionPreference = 'Stop'
$NOMBRE = 'MPL Portal - pruebas locales - bloquear Supabase 55320-55329'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host ''
  Write-Host 'ERROR: esto necesita PowerShell COMO ADMINISTRADOR.' -ForegroundColor Red
  Write-Host 'Abrí "Windows PowerShell" con clic derecho > "Ejecutar como administrador", andá a la'
  Write-Host 'carpeta del repo y volvé a correr: npm run pruebas:db:abrir-red'
  Write-Host ''
  exit 1
}

if (Get-NetFirewallRule -DisplayName $NOMBRE -ErrorAction SilentlyContinue) {
  Remove-NetFirewallRule -DisplayName $NOMBRE
  Write-Host "Regla quitada: $NOMBRE" -ForegroundColor Green
} else {
  Write-Host "No había ninguna regla llamada: $NOMBRE"
}
