import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile as execFileCallback } from "node:child_process";

const execFile = promisify(execFileCallback);
const dashboardDir = path.dirname(fileURLToPath(import.meta.url));
// Agent HQ lives beside the Roblox workspace container in the current desktop
// layout (for example F:\AgentHQ and F:\Roblox). Keep the root overridable so
// moving the workspace does not silently turn every Git card into
// "unavailable" again.
const workspaceRoot = path.resolve(
  process.env.AGENT_HQ_WORKSPACE_ROOT || path.join(dashboardDir, "..", "Roblox")
);
const statusFile = path.resolve(process.env.STATUS_FILE_PATH || path.join(dashboardDir, "data", "agent-status.json"));
const snapshotFile = path.join(path.dirname(statusFile), "agent-snapshot.json");
const historyFile = path.join(path.dirname(statusFile), "task-history.json");
const remoteReceiver = process.env.AGENT_HQ_REMOTE_RECEIVER === "true";
const remoteSyncUrl = process.env.AGENT_HQ_REMOTE_URL?.replace(/\/$/, "");
const remoteSyncToken = process.env.AGENT_HQ_TOKEN;
const port = Number(process.env.PORT || 4173);

const agentConfig = [
  { id: "agent-1", name: "AGENT 1", role: "", avatar: "1", tone: "cyan", workspace: path.resolve(process.env.AGENT_HQ_AGENT_1_WORKSPACE || path.join(workspaceRoot, "PuchWall-qc-client")) },
  { id: "agent-2", name: "AGENT 2", role: "", avatar: "2", tone: "violet", workspace: path.resolve(process.env.AGENT_HQ_AGENT_2_WORKSPACE || path.join(workspaceRoot, "PuchWall-qc-automation")) },
  { id: "agent-3", name: "AGENT 3", role: "", avatar: "3", tone: "gold", workspace: path.resolve(process.env.AGENT_HQ_AGENT_3_WORKSPACE || path.join(workspaceRoot, "PuchWall-qc-release")) },
  { id: "agent-4", name: "CODEX", role: "COORDINATOR", avatar: "C", tone: "cyan", workspace: path.join(workspaceRoot, "PuchWall") }
];
const agentNameById = new Map(agentConfig.map((agent) => [agent.id, agent.name]));
const validStatuses = new Set(["WORKING", "WAITING", "READY", "PAUSED", "BLOCKED", "IDLE"]);
let mutationTail = Promise.resolve();

function withStateMutation(operation) {
  const result = mutationTail.then(operation, operation);
  mutationTail = result.catch(() => {});
  return result;
}

function normalizeStatus(status) {
  return status === "IDLE" ? "READY" : status;
}

function normalizeChecklist(value, fallbackProgress = 0) {
  const total = Math.max(1, Math.round(Number(value?.total) || 10));
  const fallbackCompleted = Math.round((Math.max(0, Math.min(100, Number(fallbackProgress) || 0)) / 100) * total);
  const completed = Math.min(total, Math.max(0, Math.round(Number(value?.completed ?? fallbackCompleted))));
  return { completed, total };
}

function emptyReport() {
  return { task: "", progress: 0, checklist: { completed: 0, total: 1 }, dependsOn: [], status: "READY", lastUpdated: new Date().toISOString() };
}

function dependencyIds(report) {
  return Array.isArray(report?.dependsOn) ? report.dependsOn.filter((agentId) => agentNameById.has(agentId)) : [];
}

function validateDependencies(agentId, dependencies) {
  if (!Array.isArray(dependencies)) throw new Error("dependsOn must be an array");
  const ids = [...new Set(dependencies.map(String))];
  if (ids.some((dependencyId) => !agentNameById.has(dependencyId))) throw new Error("dependsOn contains an unknown agent");
  if (ids.includes(agentId)) throw new Error("An agent cannot depend on itself");
  return ids;
}

function validateDependencyGraph(status) {
  const visiting = new Set();
  const visited = new Set();
  const visit = (agentId) => {
    if (visiting.has(agentId)) throw new Error("Dependency cycle detected");
    if (visited.has(agentId)) return;
    visiting.add(agentId);
    for (const dependencyId of dependencyIds(status.agents?.[agentId])) visit(dependencyId);
    visiting.delete(agentId);
    visited.add(agentId);
  };
  for (const { id } of agentConfig) visit(id);
}

function promoteUnblockedAgents(status) {
  const promoted = [];
  for (const config of agentConfig) {
    const report = status.agents?.[config.id];
    if (!report?.task || normalizeStatus(report.status) !== "WAITING") continue;
    const dependencies = dependencyIds(report);
    if (!dependencies.length) continue;
    const dependenciesReady = dependencies.every((agentId) => normalizeStatus(status.agents?.[agentId]?.status) === "READY");
    if (!dependenciesReady) continue;
    report.status = "WORKING";
    report.lastUpdated = new Date().toISOString();
    promoted.push(config.id);
  }
  return promoted;
}

function reportHistoryEntry(agentId, report, event, task = report?.task) {
  const agent = agentConfig.find((item) => item.id === agentId);
  const text = typeof task === "string" ? task.trim() : "";
  if (!agent || !text) return null;
  return { time: report?.lastUpdated || new Date().toISOString(), item: `${agent.name}: ${event} — ${text}` };
}

function mergeHistory(history, entries) {
  return [...entries.filter(Boolean), ...history].slice(0, 40);
}

function activeState(status) {
  return ["WORKING", "WAITING", "PAUSED", "BLOCKED"].includes(normalizeStatus(status));
}

async function atomicWriteJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, file);
}

async function readStatus() {
  try {
    return JSON.parse(await readFile(statusFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { agents: Object.fromEntries(agentConfig.map((agent) => [agent.id, emptyReport()])) };
  }
}

async function writeStatus(status) {
  await atomicWriteJson(statusFile, status);
}

async function readHistory() {
  try {
    return JSON.parse(await readFile(historyFile, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeHistory(history) {
  await atomicWriteJson(historyFile, history.slice(0, 40));
}

async function readSnapshot() {
  return JSON.parse(await readFile(snapshotFile, "utf8"));
}

async function writeSnapshot(snapshot) {
  await atomicWriteJson(snapshotFile, snapshot);
}

function applyPatch(status, agentId, patch) {
  const current = { ...emptyReport(), ...(status.agents?.[agentId] || {}) };
  const next = { ...current, lastUpdated: new Date().toISOString() };
  const taskWasCleared = patch.clearTask === true || patch.task === "";

  if (taskWasCleared) {
    next.task = "";
    next.progress = 0;
    next.checklist = { completed: 0, total: 1 };
    next.dependsOn = [];
    next.status = "READY";
  } else {
    if (typeof patch.task === "string") next.task = patch.task.trim();
    if (patch.checklist && typeof patch.checklist === "object") next.checklist = normalizeChecklist(patch.checklist, next.progress);
    if (Number.isFinite(Number(patch.progress))) {
      next.progress = Math.max(0, Math.min(100, Number(patch.progress)));
      if (!patch.checklist) {
        const total = Math.max(1, Number(next.checklist?.total) || 10);
        next.checklist = normalizeChecklist({ total, completed: Math.round((next.progress / 100) * total) }, next.progress);
      }
    }
    if (Array.isArray(patch.dependsOn)) next.dependsOn = validateDependencies(agentId, patch.dependsOn);
    if (patch.status !== undefined) {
      if (!validStatuses.has(patch.status)) throw new Error("Invalid status");
      next.status = normalizeStatus(patch.status);
    }
  }

  status.agents = { ...status.agents, [agentId]: next };
  validateDependencyGraph(status);
  return { current, next, taskWasCleared };
}

function transitionHistory(agentId, current, next, taskWasCleared) {
  if (taskWasCleared && current.task) return reportHistoryEntry(agentId, next, "Cleared", current.task);
  if (normalizeStatus(current.status) !== normalizeStatus(next.status)) {
    const event = next.status === "READY" ? "Completed" : next.status === "WAITING" ? "Waiting for dependency" : next.status === "WORKING" ? "Started" : next.status;
    return reportHistoryEntry(agentId, next, event);
  }
  if (current.task !== next.task && next.task) return reportHistoryEntry(agentId, next, "Assigned");
  return null;
}

async function mutateLocalAgent(agentId, patch) {
  return withStateMutation(async () => {
    const [status, history] = await Promise.all([readStatus(), readHistory()]);
    const { current, next, taskWasCleared } = applyPatch(status, agentId, patch);
    const promoted = promoteUnblockedAgents(status);
    const entries = [transitionHistory(agentId, current, next, taskWasCleared)];
    for (const promotedId of promoted) entries.push(reportHistoryEntry(promotedId, status.agents[promotedId], "Dependency cleared — started"));
    await writeStatus(status);
    if (entries.some(Boolean)) await writeHistory(mergeHistory(history, entries));
    return buildLocalSnapshot();
  });
}

function snapshotToStatus(snapshot) {
  return {
    agents: Object.fromEntries(agentConfig.map((config) => {
      const agent = snapshot.agents.find((item) => item.id === config.id) || {};
      return [config.id, {
        task: typeof agent.task === "string" ? agent.task : "",
        progress: agent.progress,
        checklist: agent.checklist,
        dependsOn: dependencyIds(agent),
        status: normalizeStatus(agent.status || "READY"),
        lastUpdated: agent.lastUpdated
      }];
    }))
  };
}

function applyStatusToSnapshot(snapshot, status) {
  snapshot.agents = snapshot.agents.map((agent) => {
    const report = status.agents[agent.id] || emptyReport();
    const checklist = normalizeChecklist(report.checklist, report.progress);
    const dependencies = dependencyIds(report);
    return {
      ...agent,
      task: report.task,
      progress: Math.round((checklist.completed / checklist.total) * 100),
      checklist,
      dependsOn: dependencies,
      waitingFor: dependencies.filter((id) => normalizeStatus(status.agents[id]?.status) !== "READY").map((id) => agentNameById.get(id)),
      status: normalizeStatus(report.status),
      lastUpdated: report.lastUpdated
    };
  });
  return snapshot;
}

async function mutateRemoteAgent(agentId, patch) {
  return withStateMutation(async () => {
    const snapshot = await readSnapshot();
    const status = snapshotToStatus(snapshot);
    const history = Array.isArray(snapshot.feed) ? snapshot.feed : [];
    const { current, next, taskWasCleared } = applyPatch(status, agentId, patch);
    const promoted = promoteUnblockedAgents(status);
    const entries = [transitionHistory(agentId, current, next, taskWasCleared)];
    for (const promotedId of promoted) entries.push(reportHistoryEntry(promotedId, status.agents[promotedId], "Dependency cleared — started"));
    applyStatusToSnapshot(snapshot, status);
    snapshot.feed = mergeHistory(history, entries);
    snapshot.generatedAt = new Date().toISOString();
    await writeSnapshot(snapshot);
    return snapshot;
  });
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
  const [status, history] = await Promise.all([readStatus(), readHistory()]);
  const agents = await Promise.all(agentConfig.map(async (config) => {
    const report = { ...emptyReport(), ...(status.agents?.[config.id] || {}) };
    const gitState = config.workspace ? await readGitState(config.workspace) : null;
    const checklist = normalizeChecklist(report.checklist, report.progress);
    const dependencies = dependencyIds(report);
    return {
      ...config,
      task: typeof report.task === "string" ? report.task.trim() : "",
      dependsOn: dependencies,
      waitingFor: dependencies.filter((agentId) => normalizeStatus(status.agents?.[agentId]?.status) !== "READY").map((agentId) => agentNameById.get(agentId)),
      progress: Math.round((checklist.completed / checklist.total) * 100),
      checklist,
      status: normalizeStatus(report.status || "READY"),
      lastUpdated: report.lastUpdated || gitState?.commitAt || new Date().toISOString(),
      branch: gitState?.branch || "codex/coordinator",
      files: gitState ? String(gitState.changedFiles) : "—",
      checks: gitState ? (gitState.changedFiles ? "DIRTY" : "CLEAN") : "LIVE",
      gitSubject: gitState?.subject || "Coordinating this task"
    };
  }));
  return { generatedAt: new Date().toISOString(), agents, feed: history };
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

const mimeTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

function send(response, status, contentType, body) {
  response.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" });
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > 16_384) throw new Error("Request is too large");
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
      await withStateMutation(() => writeSnapshot({ ...snapshot, generatedAt: new Date().toISOString() }));
      return send(response, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true }));
    }

    if (request.method === "POST" && url.pathname.startsWith("/api/agents/")) {
      const agentId = url.pathname.split("/").at(-1);
      if (!agentConfig.some((agent) => agent.id === agentId)) return send(response, 404, "application/json; charset=utf-8", JSON.stringify({ error: "Unknown agent" }));
      if (remoteReceiver && !authorized(request)) return send(response, 401, "application/json; charset=utf-8", JSON.stringify({ error: "Unauthorized" }));
      const patch = await readJson(request);
      const snapshot = remoteReceiver ? await mutateRemoteAgent(agentId, patch) : await mutateLocalAgent(agentId, patch);
      return send(response, 200, "application/json; charset=utf-8", JSON.stringify(snapshot));
    }

    if (request.method !== "GET") return send(response, 405, "text/plain; charset=utf-8", "Method not allowed");
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const target = path.resolve(dashboardDir, `.${pathname}`);
    if (!target.startsWith(dashboardDir)) return send(response, 403, "text/plain; charset=utf-8", "Forbidden");
    const content = await readFile(target);
    return send(response, 200, mimeTypes[path.extname(target)] || "application/octet-stream", content);
  } catch (error) {
    const status = /unknown agent|Invalid status|dependsOn|Dependency/.test(error.message) ? 400 : 500;
    return send(response, status, "application/json; charset=utf-8", JSON.stringify({ error: error.message }));
  }
});

server.listen(port, "0.0.0.0", () => console.log(`Pixel Agent HQ is live on port ${port}`));

if (!remoteReceiver && remoteSyncUrl && remoteSyncToken) {
  pushSnapshotToRemote().catch(() => {});
  setInterval(() => pushSnapshotToRemote().catch(() => {}), 5000);
}
