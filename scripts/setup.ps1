$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $root
try {
  $node = (Get-Command node.exe -CommandType Application).Source
  if ((Get-FileHash -LiteralPath $node).Hash -ne 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e') { throw "Node.js 26.15.1 SHA-256 확인 실패" }
  $docker = 'D:\Program Files\DockSlate\libexec\docker.exe'
  $compose = 'D:\Program Files\DockSlate\libexec\cli-plugins\docker-compose.exe'
  if ((Get-FileHash -LiteralPath $docker).Hash -ne 'ef32a3d23b23502963bdad2f18c47c1eb31ac2f69ad8624cecd35d66dba9202e') { throw "Docker CLI SHA-256 확인 실패" }
  if ((Get-FileHash -LiteralPath $compose).Hash -ne '0c2d9245a5f61e8e3cc85009b8b4888fa82fded08239d28bd6da5ca818eda2b2') { throw "Compose SHA-256 확인 실패" }
  if ((Get-Command docker).CommandType -ne 'Application') { throw "Docker Context 확인 실패" }
  & $docker context show
  if ($LASTEXITCODE -ne 0) { throw "Docker Context 확인 실패" }
  & $docker info --format '{{.ServerVersion}}'
  if ($LASTEXITCODE -ne 0) { throw "DockSlate 엔진 연결 실패" }
  & $compose version
  if ($LASTEXITCODE -ne 0) { throw "DockSlate Docker Compose CLI 확인 실패" }
  pnpm install
  if ($LASTEXITCODE -ne 0) { throw "pnpm install 실패" }
  if (!(Test-Path ".env")) {
    $bytes = New-Object byte[] 48
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $secret = -join ($bytes | ForEach-Object { $_.ToString("x2") })
    $content = Get-Content -LiteralPath ".env.example" -Encoding UTF8 -Raw
    $content = $content.Replace("REPLACE_WITH_A_LOCAL_ONLY_LONG_RANDOM_SECRET", $secret)
    [System.IO.File]::WriteAllText((Join-Path $root ".env"), $content, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "로컬 .env 생성 및 피드백 연동 개발 비밀키 설정 완료"
  }
  pnpm run build
  if ($LASTEXITCODE -ne 0) { throw "빌드 실패" }
  & $compose up -d --wait postgres
  if ($LASTEXITCODE -ne 0) { throw "docker compose 실패" }
  pnpm run db:migrate
  if ($LASTEXITCODE -ne 0) { throw "DB migration 실패" }
  pnpm run verify
  if ($LASTEXITCODE -ne 0) { throw "구조 검증 실패" }
  Write-Host "기본 준비 완료. DB 실행 계정 분리와 pnpm run db:check 확인 후 pnpm run dev 실행"
} finally {
  Pop-Location
}
