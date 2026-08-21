$ErrorActionPreference = "Stop"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js not found. Install Node.js 20 or later."
}
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  throw "pnpm not found. Enable Corepack or install pnpm."
}
if (-not (Test-Path -LiteralPath ".env")) {
  throw ".env not found. Create .env from .env.example and set AUTOMATION_API_TOKEN."
}
$required = @("IDVEXA_API_BASE", "AUTOMATION_API_TOKEN", "EXECUTOR_ID", "EXECUTOR_MODE", "AUTOMATION_DRY_RUN")
$content = Get-Content -Raw -LiteralPath ".env"
foreach ($name in $required) {
  if ($content -notmatch "(?m)^$name\s*=\s*.+") { throw ".env is missing required variable: $name" }
}
pnpm exec tsx src/index.ts
