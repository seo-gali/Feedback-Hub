param([Parameter(Mandatory=$true)][string]$ArchivePath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($ArchivePath)
try {
  $entries = @()
  foreach ($entry in $archive.Entries) {
    $stream = $entry.Open()
    $memory = New-Object IO.MemoryStream
    try {
      $stream.CopyTo($memory)
      $entries += @{ path = $entry.FullName; bytes = [Convert]::ToBase64String($memory.ToArray()) }
    } finally { $memory.Dispose(); $stream.Dispose() }
  }
  [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
  [Console]::WriteLine((ConvertTo-Json -InputObject $entries -Compress))
} finally { $archive.Dispose() }
