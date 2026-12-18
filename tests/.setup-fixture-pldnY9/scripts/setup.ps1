$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location $root
try {
  node -e "if (process.versions.node.split('.')[0] !== '24') { console.error('Node.js 24가 필요합니다.'); process.exit(1); }"
  if ($LASTEXITCODE -ne 0) { throw "Node.js 24 확인 실패" }
  docker context show
  if ($LASTEXITCODE -ne 0) { throw "Docker Context 확인 실패" }
  docker info --format '{{.ServerVersion}}'
  if ($LASTEXITCODE -ne 0) { throw "DockSlate 엔진 연결 실패: DockSlate에서 엔진 준비 상태 확인" }
  docker compose version
  if ($LASTEXITCODE -ne 0) { throw "DockSlate Docker Compose CLI 확인 실패" }
  npm install --package-lock=false --cache .local/npm-cache
  if ($LASTEXITCODE -ne 0) { throw "npm install 실패" }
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
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "빌드 실패" }
  docker compose up -d --wait postgres
  if ($LASTEXITCODE -ne 0) { throw "docker compose 실패" }
  npm run db:migrate
  if ($LASTEXITCODE -ne 0) { throw "DB migration 실패" }
  npm run verify
  if ($LASTEXITCODE -ne 0) { throw "구조 검증 실패" }
  Write-Host "기본 준비 완료. DB 실행 계정 분리와 npm run db:check 확인 후 npm run dev 실행"
} finally {
  Pop-Location
}
