import { startFixtureServer } from "./fixture-server.js";

const server = await startFixtureServer(Number(process.env.FIXTURE_PORT || 8788));
console.log(`Fixture: ${server.baseUrl}/test-flow?scenario=success`);
