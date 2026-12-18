$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if(!(Test-Path .run/services.json)){Write-Host 'No tracked Orbital services.';return}
$services=Get-Content -Raw .run/services.json | ConvertFrom-Json
foreach($service in $services){
 $proc=Get-Process -Id $service.id -ErrorAction SilentlyContinue
 if($proc -and $proc.StartTime.ToUniversalTime().Ticks.ToString() -eq $service.started -and $proc.ProcessName -in @('node','python')){
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($proc.Id)" | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -like '*uvicorn*backend.main:app*' } | ForEach-Object {Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue}
  if(!$proc.HasExited){Stop-Process -InputObject $proc -ErrorAction SilentlyContinue}
 }
}
Remove-Item -LiteralPath .run/services.json
Write-Host 'Orbital services stopped. Data and reports preserved.'