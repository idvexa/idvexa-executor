# IDVexa Browser Executor V1

Windows 本地 CLI 执行器。它通过 HTTPS 连接 IDVexa Automation API，领取明确标记为 `test` 的 Automation Job，并在本地 Playwright 浏览器中运行安全测试页面。V1 不执行真实 Apple Account 注册，不访问真实 Apple 页面，不处理 CAPTCHA、短信验证码、2FA、密码、恢复密钥或付款信息。

## 安全边界

- 启动必须满足 `EXECUTOR_MODE=test` 和 `AUTOMATION_DRY_RUN=true`，否则启动直接失败并显示 `SAFETY_GUARD_FAILED`。
- 服务端 Claim 也按 `executor_mode=test` 筛选，Executor 还会再次校验 Job 标记和可选的 `TEST_ORDER_IDS`。
- 浏览器默认只允许 `127.0.0.1` 和 `localhost`，服务器返回的任意 URL 不会被直接导航。
- 不读取用户平时的 Chrome Profile，使用 `.runtime/browser-profile` 专用目录。
- `.env`、Token、浏览器缓存、截图和日志都被 Git 忽略；Token 不写入日志、截图或错误信息。
- CAPTCHA、SMS、2FA、password、security verification 和 identity verification 统一停止自动操作，进入 `waiting_customer`。
- 未知页面、非法 URL、无法安全判断的异常进入 `needs_human`。
- 单个 Executor 同时只处理一个 Job，Lease 丢失后不再继续操作，也不再写回状态。

## 安装

需要 Node.js 20+、pnpm 和 Windows PowerShell：

```powershell
pnpm install
pnpm exec playwright install chromium
```

复制 `.env.example` 为 `.env`，填写本地 Executor ID 和高敏感的 `AUTOMATION_API_TOKEN`。不要把真实 Token 写入 Git。

## 本地 Fixture

启动确定性的本地测试页面：

```powershell
pnpm fixture
```

默认地址为 `http://127.0.0.1:8788/test-flow?scenario=success`。页面支持 `success`、`waiting_customer`、`unexpected` 三种场景，也可以用页面按钮手动切换为未知页面或客户操作状态。

## 启动 Executor

V1 默认显示浏览器窗口：

```powershell
pnpm start
```

也可以使用启动脚本：

```powershell
.\scripts\start-executor.ps1
```

CLI 只输出连接状态、Executor ID、Job、步骤和错误摘要。它会持续轮询，按 `POLL_INTERVAL_MS` 等待；Ctrl+C 会停止轮询、停止 Heartbeat 并关闭专用浏览器。

## 测试订单

生产环境不要让 Executor 猜测哪一单是测试单。由管理员在 IDVexa 后台将明确的测试订单标记为 `automation_test`，并使对应 Job 的 `executor_mode=test`；之后可把该订单 ID 写入 `TEST_ORDER_IDS` 做 Executor 端第二层白名单。V1 只接受同时满足服务端和本地守卫的测试 Job。

测试订单仍然只使用 `AUTOMATION_DRY_RUN=true` 和本地 fixture，不打开真实 Apple 页面。

## 测试

```powershell
pnpm typecheck
pnpm build
pnpm unit
pnpm integration
pnpm e2e
```

这些测试覆盖配置安全守卫、白名单导航、页面分类、Fixture + Playwright、API Client、Heartbeat、success、waiting_customer 和 needs_human 流程。生产真实 API E2E 只能在已经明确标记的测试订单上手动运行，默认测试不会调用生产写操作。

## 状态和故障

- `waiting_customer`：需要客户本人完成安全操作，Executor 停止浏览器操作；网站 Resume 后，下一轮可以重新 Claim。
- `needs_human`：未知页面、非法导航或无法安全判断，交由管理员处理。
- `retry_wait`：网络暂时错误或执行器内部暂时错误，Automation Core 使用有限退避。
- `BROWSER_CRASH`：本地记录浏览器崩溃；Job 仍有 Lease 时通过受控错误上报重试，不会永久占锁。
- `LEASE_LOST`：停止当前 Flow，不再调用 Progress、Complete 或 Fail。

日志仅保存在本地终端；调试截图只有 `DEBUG_SCREENSHOTS=true` 时才启用，输出目录为 `.runtime/screenshots`，V1 默认关闭。
