import { createServer } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile as execFileCallback } from "node:child_process";

const execFile = promisify(execFileCallback);
const dashboardDir = path.dirname(fileURLToPath(import.meta.url));
const studioDir = path.resolve(dashboardDir, "..", "..", "..");
const statusFile = path.resolve(process.env.STATUS_FILE_PATH || path.join(dashboardDir, "data", "agent-status.json"));
const snapshotFile = path.join(path.dirname(statusFile), "agent-snapshot.json");
const remoteReceiver = process.env.AGENT_HQ_REMOTE_RECEIVER === "true";
const remoteSyncUrl = process.env.AGENT_HQ_REMOTE_URL?.replace(/\/$/, "");
const remoteSyncToken = process.env.AGENT_HQ_TOKEN;
const port = Number(process.env.PORT || 4173);

const agentConfig = [
  { id: "agent-1", name: "AGENT 1", role: "UI ART SYSTEMS", avatar: "1", tone: "cyan", workspace: path.join(studioDir, "PuchWall-parallel") },
  { id: "agent-2", name: "AGENT 2", role: "ICON FORGE", avatar: "2", tone: "violet", workspace: path.join(studioDir, "PuchWall-agent-2") },
  { id: "agent-3", name: "AGENT 3", role: "COMMAND CENTER", avatar: "3", tone: "gold", workspace: path.join(studioDir, "PuchWall-agent-3") },
  { id: "agent-4", name: "CODEX", role: "COORDINATOR", avatar: "C", tone: "cyan" }
];

const mimeTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

async function readStatus() {
  try {
    return JSON.parse(await readFile(statusFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const seed = { agents: Object.fromEntries(agentConfig.map((agent) => [agent.id, { task: "No task reported", progress: 0, status: "IDLE", lastUpdated: new Date().toISOString() }])) };
    await writeStatus(seed);
    return seed;
  }
}

async function writeStatus(status) {
  await mkdir(path.dirname(statusFile), { recursive: true });
  const temporary = `${statusFile}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(status, null, 2)}\n`, "utf8");
  await rename(temporary, statusFile);
}

async function readSnapshot() {
  return JSON.parse(await readFile(snapshotFile, "utf8"));
}

async function writeSnapshot(snapshot) {
  await mkdir(path.dirname(snapshotFile), { recursive: true });
  const temporary = `${snapshotFile}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  await rename(temporary, snapshotFile);
}

async function git(workspace, args) {
  const { stdout } = await execFile("git", ["-C", workspace, ...args], { windowsHide: true });
  return stdout.trim();
}

async function readGitState(workspace) {
  try {
    const [branch, porcelain, latest] = await Promise.all([
      git(workspace, ["branch", "--show-current"]),
      git(workspace, ["status", "--porcelain=v1"]),
      git(workspace, ["log", "-1", "--format=%ct%x1f%s"])
    ]);
    const [timestamp = "0", subject = "No commits"] = latest.split("\u001f");
    return { branch, changedFiles: porcelain ? porcelain.split(/\r?\n/).filter(Boolean).length : 0, commitAt: new Date(Number(timestamp) * 1000).toISOString(), subject };
  } catch {
    return { branch: "unavailable", changedFiles: 0, commitAt: null, subject: "Git status unavailable" };
  }
}

async function buildLocalSnapshot() {
  const status = await readStatus();
  const agents = await Promise.all(agentConfig.map(async (config) => {
    const report = status.agents?.[config.id] || {};
    const gitState = config.workspace ? await readGitState(config.workspace) : null;
    return {
      ...config,
      task: report.task || "No task reported",
      progress: Math.max(0, Math.min(100, Number(report.progress) || 0)),
      status: report.status || "IDLE",
      lastUpdated: report.lastUpdated || gitState?.commitAt || new Date().toISOString(),
      branch: gitState?.branch || "codex/coordinator",
      files: gitState ? String(gitState.changedFiles) : "—",
      checks: gitState ? (gitState.changedFiles ? "DIRTY" : "CLEAN") : "LIVE",
      gitSubject: gitState?.subject || "Coordinating this task"
    };
  }));
  const feed = agents
    .map((agent) => ({ time: agent.lastUpdated, item: `${agent.name}: ${agent.task} (${agent.files} changed file${agent.files === "1" ? "" : "s"})` }))
    .sort((left, right) => new Date(right.time) - new Date(left.time));
  return { generatedAt: new Date().toISOString(), agents, feed };
}

async function buildSnapshot() {
  if (!remoteReceiver) return buildLocalSnapshot();
  try {
    return await readSnapshot();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return buildLocalSnapshot();
  }
}

function authorized(request) {
  return Boolean(remoteSyncToken) && request.headers.authorization === `Bearer ${remoteSyncToken}`;
}

async function pushSnapshotToRemote() {
  if (remoteReceiver || !remoteSyncUrl || !remoteSyncToken) return;
  const snapshot = await buildLocalSnapshot();
  const response = await fetch(`${remoteSyncUrl}/api/snapshot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${remoteSyncToken}` },
    body: JSON.stringify(snapshot)
  });
  if (!response.ok) throw new Error(`Remote sync failed with ${response.status}`);
}

function send(response, status, contentType, body) {
  response.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" });
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
    if (Buffer.concat(chunks).length > 16_384) throw new Error("Request is too large");
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "127.0.0.1"}`);
    if (request.method === "GET" && url.pathname === "/health") return send(response, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true }));
    if (request.method === "GET" && url.pathname === "/api/status") return send(response, 200, "application/json; charset=utf-8", JSON.stringify(await buildSnapshot()));
    if (request.method === "POST" && url.pathname === "/api/snapshot") {
      if (!authorized(request)) return send(response, 401, "application/json; charset=utf-8", JSON.stringify({ error: "Unauthorized" }));
      const snapshot = await readJson(request);
      if (!Array.isArray(snapshot.agents) || !Array.isArray(snapshot.feed)) return send(response, 400, "application/json; charset=utf-8", JSON.stringify({ error: "Invalid snapshot" }));
      await writeSnapshot({ ...snapshot, generatedAt: new Date().toISOString() });
      return send(response, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true }));
    }
    if (request.method === "POST" && url.pathname.startsWith("/api/agents/")) {
      const agentId = url.pathname.split("/").at(-1);
      if (!agentConfig.some((agent) => agent.id === agentId)) return send(response, 404, "application/json; charset=utf-8", JSON.stringify({ error: "Unknown agent" }));
      if (remoteReceiver && !authorized(request)) return send(response, 401, "application/json; charset=utf-8", JSON.stringify({ error: "Unauthorized" }));
      const patch = await readJson(request);
      if (remoteReceiver) {
        const snapshot = await buildSnapshot();
        const agent = snapshot.agents.find((item) => item.id === agentId);
        if (!agent) return send(response, 404, "application/json; charset=utf-8", JSON.stringify({ error: "Unknown agent" }));
        if (typeof patch.task === "string" && patch.task.trim()) agent.task = patch.task.trim();
        if (Number.isFinite(Number(patch.progress))) agent.progress = Math.max(0, Math.min(100, Number(patch.progress)));
        if (["WORKING", "PAUSED", "BLOCKED", "IDLE"].includes(patch.status)) agent.status = patch.status;
        agent.lastUpdated = new Date().toISOString();
        snapshot.generatedAt = agent.lastUpdated;
        snapshot.feed = snapshot.agents.map((item) => ({ time: item.lastUpdated, item: `${item.name}: ${item.task} (${item.files} changed file${item.files === "1" ? "" : "s"})` })).sort((left, right) => new Date(right.time) - new Date(left.time));
        await writeSnapshot(snapshot);
        return send(response, 200, "application/json; charset=utf-8", JSON.stringify(snapshot));
      }
      const status = await readStatus();
      const current = status.agents?.[agentId] || {};
      const next = { ...current, lastUpdated: new Date().toISOString() };
      if (typeof patch.task === "string" && patch.task.trim()) next.task = patch.task.trim();
      if (Number.isFinite(Number(patch.progress))) next.progress = Math.max(0, Math.min(100, Number(patch.progress)));
      if (["WORKING", "PAUSED", "BLOCKED", "IDLE"].includes(patch.status)) next.status = patch.status;
      status.agents = { ...status.agents, [agentId]: next };
      await writeStatus(status);
      return send(response, 200, "application/json; charset=utf-8", JSON.stringify(await buildSnapshot()));
    }
    if (request.method !== "GET") return send(response, 405, "text/plain; charset=utf-8", "Method not allowed");
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const target = path.resolve(dashboardDir, `.${pathname}`);
    if (!target.startsWith(dashboardDir)) return send(response, 403, "text/plain; charset=utf-8", "Forbidden");
    const content = await readFile(target);
    return send(response, 200, mimeTypes[path.extname(target)] || "application/octet-stream", content);
  } catch (error) {
    return send(response, 500, "application/json; charset=utf-8", JSON.stringify({ error: error.message }));
  }
});

server.listen(port, "0.0.0.0", () => console.log(`Pixel Agent HQ is live on port ${port}`));

if (!remoteReceiver && remoteSyncUrl && remoteSyncToken) {
  pushSnapshotToRemote().catch(() => {});
  setInterval(() => pushSnapshotToRemote().catch(() => {}), 5000);
}
