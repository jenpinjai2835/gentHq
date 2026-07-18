import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dashboardDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const statusFile = path.join(dashboardDir, "data", "agent-status.json");
const [agentId, ...argumentsList] = process.argv.slice(2);
const allowedAgents = new Set(["agent-1", "agent-2", "agent-3", "agent-4"]);

if (!allowedAgents.has(agentId)) {
  console.error("Usage: npm run report -- <agent-1|agent-2|agent-3|agent-4> --task \"Task\" --progress 50 --status WORKING");
  process.exit(1);
}

const patch = {};
for (let index = 0; index < argumentsList.length; index += 2) {
  const flag = argumentsList[index];
  const value = argumentsList[index + 1];
  if (flag === "--task" && value) patch.task = value;
  if (flag === "--progress" && Number.isFinite(Number(value))) patch.progress = Math.max(0, Math.min(100, Number(value)));
  if (flag === "--status" && ["WORKING", "PAUSED", "BLOCKED", "IDLE"].includes(value)) patch.status = value;
}

const status = JSON.parse(await readFile(statusFile, "utf8"));
status.agents[agentId] = { ...status.agents[agentId], ...patch, lastUpdated: new Date().toISOString() };
const temporary = `${statusFile}.${process.pid}.tmp`;
await writeFile(temporary, `${JSON.stringify(status, null, 2)}\n`, "utf8");
await rename(temporary, statusFile);
console.log(`Reported ${agentId}: ${JSON.stringify(status.agents[agentId])}`);
