import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dashboardDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempDir = await mkdtemp(path.join(tmpdir(), "pixel-agent-hq-test-"));
const port = 46000 + Math.floor(Math.random() * 1000);
const baseUrl = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server.mjs"], {
  cwd: dashboardDir,
  env: { ...process.env, PORT: String(port), STATUS_FILE_PATH: path.join(tempDir, "agent-status.json") },
  stdio: "ignore",
  windowsHide: true
});

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Test server did not start");
}

async function report(agentId, patch) {
  const response = await fetch(`${baseUrl}/api/agents/${agentId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch)
  });
  const body = await response.json();
  assert.equal(response.status, 200, body.error);
  return body;
}

try {
  await waitForServer();
  await Promise.all([
    report("agent-1", { task: "Concurrent UI audit", checklist: { completed: 1, total: 3 }, status: "WORKING" }),
    report("agent-2", { task: "Concurrent system audit", checklist: { completed: 1, total: 3 }, status: "WORKING" })
  ]);

  await report("agent-3", { task: "Dependent verification", dependsOn: ["agent-1"], status: "WAITING" });
  let snapshot = await (await fetch(`${baseUrl}/api/status`)).json();
  assert.equal(snapshot.agents.find((agent) => agent.id === "agent-1").status, "WORKING");
  assert.equal(snapshot.agents.find((agent) => agent.id === "agent-2").status, "WORKING");
  assert.equal(snapshot.agents.find((agent) => agent.id === "agent-3").status, "WAITING");

  await report("agent-1", { checklist: { completed: 3, total: 3 }, status: "READY" });
  snapshot = await (await fetch(`${baseUrl}/api/status`)).json();
  assert.equal(snapshot.agents.find((agent) => agent.id === "agent-3").status, "WORKING");

  await report("agent-3", { clearTask: true });
  snapshot = await (await fetch(`${baseUrl}/api/status`)).json();
  const cleared = snapshot.agents.find((agent) => agent.id === "agent-3");
  assert.equal(cleared.status, "READY");
  assert.equal(cleared.task, "");
  console.log("Concurrent reporting, dependency transition, and task clearing passed.");
} finally {
  child.kill();
  await rm(tempDir, { recursive: true, force: true });
}
