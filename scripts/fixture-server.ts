import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const fixturePath = fileURLToPath(new URL("../fixtures/test-flow/index.html", import.meta.url));

export async function startFixtureServer(port = 8788): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const html = await readFile(fixturePath, "utf8");
  const server = http.createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    if (request.url?.startsWith("/test-flow")) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    baseUrl: `http://127.0.0.1:${actualPort}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}

if (process.argv.some((argument) => argument.endsWith("scripts/fixture-server.ts"))) {
  const server = await startFixtureServer(Number(process.env.FIXTURE_PORT || 8788));
  console.log(`Fixture: ${server.baseUrl}/test-flow?scenario=success`);
}
