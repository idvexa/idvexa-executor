$ErrorActionPreference = "Stop"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js 未找到，请先安装 Node.js 20 或更高版本。"
}
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  throw "pnpm 未找到，请先启用 Corepack 或安装 pnpm。"
}
if (-not (Test-Path -LiteralPath ".env")) {
  throw ".env 未找到，请复制 .env.example 为 .env 并填写 AUTOMATION_API_TOKEN。"
}
$required = @("IDVEXA_API_BASE", "AUTOMATION_API_TOKEN", "EXECUTOR_ID", "EXECUTOR_MODE", "AUTOMATION_DRY_RUN")
$content = Get-Content -Raw -LiteralPath ".env"
foreach ($name in $required) {
  if ($content -notmatch "(?m)^$name\s*=\s*.+") { throw ".env 缺少必要变量：$name" }
}
pnpm exec tsx src/index.ts
