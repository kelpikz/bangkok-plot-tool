param([ValidateSet('bma','bmr','overture')][string]$Area)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$exe = Join-Path $root 'data/go-pmtiles/pmtiles.exe'
$download = Join-Path $root "data/tiles/$Area"
New-Item -ItemType Directory -Force $download | Out-Null
$bbox = '100.3279,13.4939,100.9385,13.9551'
$url = 'https://build.protomaps.com/20261207.pmtiles'
$options = @('--maxzoom=15')
if ($Area -eq 'bmr') { $bbox = '99.85,13.40,101.00,14.35' }
if ($Area -eq 'overture') {
    $url = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-11-18.0/buildings.pmtiles'
    $options = @()
}
$archive = Join-Path $download "$Area.pmtiles"
"$exe extract $url $archive --bbox=$bbox $options"
$stopwatch = [Diagnostics.Stopwatch]::StartNew()
& $exe extract $url $archive "--bbox=$bbox" @options 2>&1 |
    ForEach-Object { "$_" } | Tee-Object -FilePath (Join-Path $download 'extract.log')
$code = $LASTEXITCODE
$stopwatch.Stop()
$bytes = if (Test-Path -LiteralPath $archive) { (Get-Item -LiteralPath $archive).Length } else { 0 }
@{url=$url; bbox=$bbox; options=$options; seconds=$stopwatch.Elapsed.TotalSeconds; bytes=$bytes; exit_code=$code} |
    ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $download 'extract.json')
if ($code -ne 0) { exit $code }
& $exe show $archive | Tee-Object -FilePath (Join-Path $download 'show.txt')
exit $LASTEXITCODE
