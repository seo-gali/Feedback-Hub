param(
  [Parameter(Mandatory = $true)][string]$ManifestPath,
  [Parameter(Mandatory = $true)][string]$ExpectedManifestSha256
)
$ErrorActionPreference = 'Stop'
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $ManifestPath).Hash -ne $ExpectedManifestSha256) {
  throw 'External resource manifest hash mismatch'
}
$manifest = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.schema_version -ne 1 -or !$manifest.resources.Count) { throw 'Invalid external resource manifest' }
foreach ($resource in $manifest.resources) {
  $resourcePath = if ([IO.Path]::IsPathRooted($resource.path)) { $resource.path } else { Join-Path $workspaceRoot $resource.path }
  if ((Get-Item -LiteralPath $resourcePath).Length -ne $resource.size_bytes -or
      (Get-FileHash -Algorithm SHA256 -LiteralPath $resourcePath).Hash -ne $resource.sha256) {
    throw ('External resource hash mismatch: ' + $resource.path)
  }
}
Write-Output ('External resource hashes verified: ' + $manifest.resources.Count + ' files')
