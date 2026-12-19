$ErrorActionPreference = 'Stop'
$workspaceRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$tempRoot = if ($env:HUB_TEST_TEMP) { $env:HUB_TEST_TEMP } else { '.local' }
$fixtureRoot = Join-Path (Join-Path $workspaceRoot $tempRoot) ('hash-verifier-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
$fixtureResource = Join-Path $fixtureRoot 'resource.txt'
$fixtureManifest = Join-Path $fixtureRoot 'manifest.json'
[IO.File]::WriteAllText($fixtureResource, 'test-only-original', [Text.UTF8Encoding]::new($false))
$resource = @{path=$fixtureResource;size_bytes=(Get-Item -LiteralPath $fixtureResource).Length;sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $fixtureResource).Hash}
$manifest = @{schema_version=1;resources=@($resource)} | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText($fixtureManifest, $manifest, [Text.UTF8Encoding]::new($false))
$expectedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $fixtureManifest).Hash
$verifier = Join-Path $workspaceRoot 'scripts/verify-external-resources.ps1'
& $verifier -ManifestPath $fixtureManifest -ExpectedManifestSha256 $expectedHash

[IO.File]::WriteAllText($fixtureResource, 'test-only-modified', [Text.UTF8Encoding]::new($false))
$rejectedResource = $false
try { & $verifier -ManifestPath $fixtureManifest -ExpectedManifestSha256 $expectedHash }
catch {
  if ($_.Exception.Message -notlike 'External resource hash mismatch:*') { throw }
  $rejectedResource = $true
}
if (!$rejectedResource) { throw 'Modified resource was accepted' }

[IO.File]::WriteAllText($fixtureManifest, '{}', [Text.UTF8Encoding]::new($false))
$rejectedManifest = $false
try { & $verifier -ManifestPath $fixtureManifest -ExpectedManifestSha256 $expectedHash }
catch {
  if ($_.Exception.Message -ne 'External resource manifest hash mismatch') { throw }
  $rejectedManifest = $true
}
if (!$rejectedManifest) { throw 'Modified manifest was accepted' }
Write-Output 'External resource verifier self-checks passed: 3'
