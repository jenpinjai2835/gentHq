const [agentId, ...argumentsList] = process.argv.slice(2);
const allowedAgents = new Set(["agent-1", "agent-2", "agent-3", "agent-4"]);
const validStatuses = new Set(["WORKING", "WAITING", "READY", "PAUSED", "BLOCKED", "IDLE"]);
const dashboardUrl = (process.env.AGENT_HQ_URL || "http://127.0.0.1:4173").replace(/\/$/, "");

function usage() {
  console.error("Usage: npm run report -- <agent-1|agent-2|agent-3|agent-4> [--task \"Task\" | --clear-task] [--checklist-done 2 --checklist-total 5 | --progress 40] [--depends-on agent-1,agent-2] --status WORKING");
}

if (!allowedAgents.has(agentId)) {
  usage();
  process.exit(1);
}

const patch = {};
const checklist = {};
for (let index = 0; index < argumentsList.length; index += 1) {
  const flag = argumentsList[index];
  const value = argumentsList[index + 1];
  if (flag === "--clear-task") {
    patch.clearTask = true;
    continue;
  }
  if (flag === "--task") {
    if (!value) throw new Error("--task needs text");
    patch.task = value;
    index += 1;
    continue;
  }
  if (flag === "--progress") {
    if (!Number.isFinite(Number(value))) throw new Error("--progress needs a number");
    patch.progress = Math.max(0, Math.min(100, Number(value)));
    index += 1;
    continue;
  }
  if (flag === "--checklist-done") {
    if (!Number.isFinite(Number(value))) throw new Error("--checklist-done needs a number");
    checklist.completed = Math.max(0, Math.round(Number(value)));
    index += 1;
    continue;
  }
  if (flag === "--checklist-total") {
    if (!Number.isFinite(Number(value))) throw new Error("--checklist-total needs a number");
    checklist.total = Math.max(1, Math.round(Number(value)));
    index += 1;
    continue;
  }
  if (flag === "--depends-on") {
    if (!value) throw new Error("--depends-on needs one or more agent IDs");
    patch.dependsOn = value.split(",").map((id) => id.trim()).filter(Boolean);
    index += 1;
    continue;
  }
  if (flag === "--status") {
    if (!validStatuses.has(value)) throw new Error("Invalid status");
    patch.status = value;
    index += 1;
    continue;
  }
  throw new Error(`Unknown flag: ${flag}`);
}

if (Object.keys(checklist).length) patch.checklist = checklist;
if (!Object.keys(patch).length) {
  usage();
  process.exit(1);
}

const response = await fetch(`${dashboardUrl}/api/agents/${agentId}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(patch)
});
const result = await response.json().catch(() => ({}));
if (!response.ok) throw new Error(result.error || `Agent HQ returned ${response.status}`);
const agent = result.agents?.find((item) => item.id === agentId);
console.log(`Reported ${agentId}: ${JSON.stringify(agent)}`);
