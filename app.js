let agents = {};
let feed = [];
let selected = "agent-1";

function checklistFor(agent) {
  const total = Math.max(1, Math.round(Number(agent.checklist?.total) || 10));
  const completed = Math.min(total, Math.max(0, Math.round(Number(agent.checklist?.completed) || 0)));
  return { completed, total };
}

function renderProgressSegments(element, agent) {
  const { completed, total } = checklistFor(agent);
  element.className = `${element.id === "progress-bar" ? "progress-segments" : "desk-progress"} ${agent.status.toLowerCase()}`;
  element.style.setProperty("--steps", total);
  element.style.width = "100%";
  element.replaceChildren(...Array.from({ length: total }, (_, index) => {
    const segment = document.createElement("i");
    if (index < completed) segment.className = "done";
    return segment;
  }));
  element.setAttribute("aria-label", `${agent.name} checklist: ${completed} of ${total} complete`);
}

function relativeTime(value) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "unknown";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

function renderFeed() {
  const root = document.querySelector("#activity-feed");
  root.replaceChildren();
  if (!feed.length) {
    const row = document.createElement("li");
    const message = document.createElement("span");
    row.className = "empty-state";
    message.textContent = "ALL AGENTS READY — NO ACTIVE TASKS";
    row.append(message);
    root.append(row);
    return;
  }
  for (const { time, item } of feed) {
    const row = document.createElement("li");
    const stamp = document.createElement("time");
    const message = document.createElement("span");
    stamp.textContent = relativeTime(time);
    message.textContent = item;
    row.append(stamp, message);
    root.append(row);
  }
}

function renderQueue() {
  const values = Object.values(agents).filter((agent) => agent.task && ["WORKING", "WAITING", "PAUSED", "BLOCKED"].includes(agent.status));
  document.querySelector("#queue-count").textContent = String(values.length).padStart(2, "0");
  const root = document.querySelector("#task-queue");
  root.replaceChildren();
  if (!values.length) {
    const row = document.createElement("li");
    const message = document.createElement("span");
    row.className = "empty-state";
    message.textContent = "NO ACTIVE TASKS";
    row.append(message);
    root.append(row);
    return;
  }
  values.forEach((agent, index) => {
    const row = document.createElement("li");
    const number = document.createElement("b");
    const task = document.createElement("span");
    const status = document.createElement("em");
    number.textContent = String(index + 1).padStart(2, "0");
    task.textContent = agent.task;
    status.className = `queue-status ${agent.status.toLowerCase()}`;
    status.textContent = agent.status;
    row.append(number, task, status);
    root.append(row);
  });
}

function renderDesk(agent) {
  const desk = document.querySelector(`.desk[data-agent="${agent.id}"]`);
  if (!desk) return;
  desk.dataset.status = agent.status;
  const isWorking = agent.status === "WORKING";
  const task = desk.querySelector(".desk-task");
  task.textContent = isWorking ? agent.task : "";
  task.hidden = !isWorking || !agent.task;
  const status = desk.querySelector(".desk-status");
  status.className = `desk-status ${agent.status.toLowerCase()}`;
  status.querySelector("span").textContent = agent.status;
  const role = desk.querySelector("small");
  role.textContent = agent.role || "";
  role.hidden = !agent.role;
  const deskProgress = desk.querySelector(".desk-progress");
  renderProgressSegments(deskProgress, agent);
  deskProgress.hidden = !isWorking;
}

function renderAgent() {
  const agent = agents[selected] || Object.values(agents)[0];
  if (!agent) return;
  selected = agent.id;
  document.querySelector("#agent-name").textContent = agent.name;
  const agentRole = document.querySelector("#agent-role");
  agentRole.textContent = agent.role || "";
  agentRole.hidden = !agent.role;
  document.querySelector("#agent-branch").textContent = agent.branch;
  document.querySelector("#task-title").textContent = agent.task || "READY FOR NEW TASK";
  const state = document.querySelector("#agent-status");
  state.textContent = agent.status;
  state.className = `state ${agent.status.toLowerCase()}`;
  const dependencyCopy = document.querySelector("#dependency-copy");
  const isWaitingForDependency = agent.status === "WAITING" && agent.waitingFor?.length;
  dependencyCopy.hidden = !isWaitingForDependency;
  dependencyCopy.textContent = isWaitingForDependency ? `WAITING FOR: ${agent.waitingFor.join(" + ")}` : "";
  const checklist = checklistFor(agent);
  const showProgress = agent.status === "WORKING";
  const track = document.querySelector(".progress-track");
  const progressCopy = document.querySelector("#progress-copy");
  track.hidden = !showProgress;
  progressCopy.hidden = !showProgress;
  renderProgressSegments(document.querySelector("#progress-bar"), agent);
  progressCopy.textContent = `${checklist.completed}/${checklist.total} checklist items · ${agent.files} changed files · ${relativeTime(agent.lastUpdated)}`;
  document.querySelector("#elapsed").textContent = relativeTime(agent.lastUpdated);
  document.querySelector("#files").textContent = agent.files;
  document.querySelector("#checks").textContent = agent.task ? `${checklist.completed}/${checklist.total}` : "—";
  const avatar = document.querySelector("#agent-avatar");
  avatar.textContent = agent.avatar;
  avatar.className = `avatar ${agent.tone}`;
  const statusButton = document.querySelector("#pause-button");
  statusButton.textContent = agent.status === "PAUSED" ? "RESUME" : agent.status === "WAITING" ? "START" : agent.status === "READY" ? "READY" : "PAUSE";
  statusButton.disabled = agent.status === "READY";
  document.querySelectorAll(".desk").forEach((desk) => desk.classList.toggle("selected", desk.dataset.agent === selected));
  document.querySelector("#active-count").textContent = `${Object.values(agents).filter((item) => item.status === "WORKING").length} AGENTS ACTIVE`;
}

function renderRelease(snapshot) {
  const changed = Object.values(agents).filter((agent) => agent.checks === "DIRTY").length;
  document.querySelector("#release-dirty").textContent = String(changed);
  document.querySelector("#release-sync").textContent = relativeTime(snapshot.generatedAt);
}

function applySnapshot(snapshot) {
  agents = Object.fromEntries(snapshot.agents.map((agent) => [agent.id, agent]));
  feed = Array.isArray(snapshot.feed) ? snapshot.feed : [];
  Object.values(agents).forEach(renderDesk);
  renderQueue();
  renderFeed();
  renderAgent();
  renderRelease(snapshot);
}

async function sync() {
  const response = await fetch("/api/status", { cache: "no-store" });
  if (!response.ok) throw new Error("Agent status is unavailable");
  applySnapshot(await response.json());
}

async function report(patch) {
  const response = await fetch(`/api/agents/${selected}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
  if (!response.ok) throw new Error("Status update failed");
  applySnapshot(await response.json());
}

document.querySelectorAll(".desk").forEach((desk) => desk.addEventListener("click", () => { selected = desk.dataset.agent; renderAgent(); }));
document.querySelector("#pause-button").addEventListener("click", () => {
  const agent = agents[selected];
  if (agent.status === "READY") return;
  report({ status: agent.status === "PAUSED" || agent.status === "WAITING" ? "WORKING" : "PAUSED" }).catch(console.error);
});
document.querySelector("#focus-button").addEventListener("click", () => { document.querySelector(`.desk[data-agent="${selected}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }); });
document.querySelector("#add-update").addEventListener("click", () => sync().catch(console.error));
setInterval(() => document.querySelector("#clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), 1000);
setInterval(() => sync().catch(console.error), 5000);
sync().catch((error) => { document.querySelector("#active-count").textContent = "SYNC OFFLINE"; console.error(error); });
