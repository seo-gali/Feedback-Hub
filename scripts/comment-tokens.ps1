$ErrorActionPreference = 'Stop'
$paths = [Console]::In.ReadToEnd() | ConvertFrom-Json
$result = New-Object 'System.Collections.Generic.List[object]'
foreach ($path in $paths) {
  $tokens = $null; $parseErrors = $null
  $null = [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$parseErrors)
  if ($parseErrors.Count) { throw ('PowerShell parse failed: ' + $path) }
  foreach ($token in $tokens) {
    if ($token.Kind -eq [System.Management.Automation.Language.TokenKind]::Comment) {
      $result.Add([pscustomobject]@{file=$path;start=$token.Extent.StartOffset;end=$token.Extent.EndOffset})
    }
  }
}
[Console]::Write((ConvertTo-Json -InputObject @($result.ToArray()) -Compress))
