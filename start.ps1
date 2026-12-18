param([int]$ApiPort=8000,[int]$UiPort=3000)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$python=Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$node=(Get-Command node.exe -ErrorAction Stop).Source
$vite=Join-Path $PSScriptRoot 'frontend\node_modules\vite\bin\vite.js'
if (!(Test-Path 'frontend\node_modules\swagger-ui-dist\swagger-ui-bundle.js')) {throw 'Run npm.cmd --prefix frontend ci first.'}
if (!(Test-Path $python) -or !(Test-Path $vite)) {throw 'Install the virtual environment and run npm.cmd ci in frontend first. See README.md.'}
if (Test-Path .run/services.json) {throw 'Service record exists. Run .\stop.ps1 before restarting.'}
New-Item -ItemType Directory -Force .run | Out-Null
foreach ($port in $ApiPort,$UiPort) {
 if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw "Port $port is in use. No process was stopped."}
}
& $python -c 'import fastapi, uvicorn, reportlab, rasterio, xarray, scipy'
if($LASTEXITCODE){throw 'Incomplete environment. Install requirements.txt.'}
& $python -m pipeline.prepare
if($LASTEXITCODE -or !(Get-ChildItem -Path data/analysis/*/meta.json -ErrorAction SilentlyContinue)){throw 'No prepared satellite data. Check NetCDF pairs or run ingestion first.'}
$services=@()
function Wait-OrbitalUrl($url, $process) {
 for($i=0;$i -lt 60;$i++){
  if($process.HasExited){throw "Service exited before $url was ready. Check .run logs."}
  try{$res=Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
   if($res.StatusCode -eq 200){return}
  }catch{}
  Start-Sleep -Milliseconds 500
 }
 throw "Startup timed out for $url. See .run logs."
}
try{
 $api=Start-Process -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -FilePath $python -ArgumentList '-m','uvicorn','backend.main:app','--host','127.0.0.1','--port',$ApiPort -RedirectStandardOutput '.run\api.log' -RedirectStandardError '.run\api.err' -PassThru
 $services+=@{id=$api.Id;started=$api.StartTime.ToUniversalTime().Ticks.ToString()}
 ConvertTo-Json -InputObject $services | Set-Content .run/services.json
 Wait-OrbitalUrl "http://127.0.0.1:$ApiPort/api/health" $api
 $env:ORBITAL_API_PORT=$ApiPort
 $ui=Start-Process -WindowStyle Hidden -WorkingDirectory (Join-Path $PSScriptRoot 'frontend') -FilePath $node -ArgumentList 'node_modules/vite/bin/vite.js','--port',$UiPort -RedirectStandardOutput '.run\ui.log' -RedirectStandardError '.run\ui.err' -PassThru
 $services+=@{id=$ui.Id;started=$ui.StartTime.ToUniversalTime().Ticks.ToString()}
 ConvertTo-Json -InputObject $services | Set-Content .run/services.json
 Wait-OrbitalUrl "http://127.0.0.1:$UiPort" $ui
 Wait-OrbitalUrl "http://127.0.0.1:$UiPort/api/health" $ui
 'ORBITAL AGRI INTELLIGENCE'
 "http://localhost:$UiPort"
 "http://localhost:$ApiPort/api/health"
 "http://localhost:$ApiPort/docs"
}catch{
 & "$PSScriptRoot\stop.ps1"
 throw
}