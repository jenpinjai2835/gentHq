let agents = {};
let feed = [];
let selected = "agent-1";

function relativeTime(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

function renderFeed() {
  document.querySelector("#activity-feed").innerHTML = feed.map(({ time, item }) => `<li><time>${relativeTime(time)}</time><span>${item}</span></li>`).join("");
}

function renderQueue() {
  const values = Object.values(agents);
  document.querySelector("#queue-count").textContent = String(values.length).padStart(2, "0");
  document.querySelector("#task-queue").innerHTML = values.map((agent, index) => `<li class="${agent.status === "WORKING" ? "queue-active" : ""}"><b>${String(index + 1).padStart(2, "0")}</b><span>${agent.task}</span><em>${agent.status}</em></li>`).join("");
}

function renderDesk(agent) {
  const desk = document.querySelector(`.desk[data-agent="${agent.id}"]`);
  if (!desk) return;
  desk.dataset.status = agent.status;
  desk.querySelector(".desk-task").textContent = agent.task;
  desk.querySelector(".desk-progress").style.setProperty("--progress", `${agent.progress}%`);
  desk.querySelector(".desk-progress").setAttribute("aria-label", `${agent.name} progress: ${agent.progress}%`);
}

function renderAgent() {
  const agent = agents[selected] || Object.values(agents)[0];
  if (!agent) return;
  selected = agent.id;
  document.querySelector("#agent-name").textContent = agent.name;
  document.querySelector("#agent-role").textContent = agent.role;
  document.querySelector("#agent-branch").textContent = agent.branch;
  document.querySelector("#task-title").textContent = agent.task;
  document.querySelector("#agent-status").textContent = agent.status;
  document.querySelector("#agent-status").className = `state ${agent.status === "PAUSED" ? "paused" : "working"}`;
  document.querySelector("#progress-bar").style.width = `${agent.progress}%`;
  document.querySelector("#progress-copy").textContent = `${agent.progress}% · ${agent.files} changed files · ${relativeTime(agent.lastUpdated)}`;
  document.querySelector("#elapsed").textContent = relativeTime(agent.lastUpdated);
  document.querySelector("#files").textContent = agent.files;
  document.querySelector("#checks").textContent = agent.checks;
  const avatar = document.querySelector("#agent-avatar");
  avatar.textContent = agent.avatar;
  avatar.className = `avatar ${agent.tone}`;
  document.querySelector("#pause-button").textContent = agent.status === "PAUSED" ? "RESUME" : "PAUSE";
  document.querySelectorAll(".desk").forEach((desk) => desk.classList.toggle("selected", desk.dataset.agent === selected));
  document.querySelector("#active-count").textContent = `${Object.values(agents).filter((item) => item.status === "WORKING").length} AGENTS ACTIVE`;
}

function renderRelease(snapshot) {
  const changed = Object.values(agents).filter((agent) => agent.checks === "DIRTY").length;
  document.querySelector("#release-dirty").textContent = String(changed);
  document.querySelector("#release-sync").textContent = relativeTime(snapshot.generatedAt);
}

async function sync() {
  const response = await fetch("/api/status", { cache: "no-store" });
  if (!response.ok) throw new Error("Agent status is unavailable");
  const snapshot = await response.json();
  agents = Object.fromEntries(snapshot.agents.map((agent) => [agent.id, agent]));
  feed = snapshot.feed;
  Object.values(agents).forEach(renderDesk);
  renderQueue();
  renderFeed();
  renderAgent();
  renderRelease(snapshot);
}

async function report(patch) {
  const response = await fetch(`/api/agents/${selected}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
  if (!response.ok) throw new Error("Status update failed");
  const snapshot = await response.json();
  agents = Object.fromEntries(snapshot.agents.map((agent) => [agent.id, agent]));
  feed = snapshot.feed;
  Object.values(agents).forEach(renderDesk);
  renderQueue();
  renderFeed();
  renderAgent();
  renderRelease(snapshot);
}

document.querySelectorAll(".desk").forEach((desk) => desk.addEventListener("click", () => { selected = desk.dataset.agent; renderAgent(); }));
document.querySelector("#pause-button").addEventListener("click", () => { const agent = agents[selected]; report({ status: agent.status === "PAUSED" ? "WORKING" : "PAUSED" }).catch(console.error); });
document.querySelector("#focus-button").addEventListener("click", () => { document.querySelector(`.desk[data-agent="${selected}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }); });
document.querySelector("#add-update").addEventListener("click", () => sync().catch(console.error));
setInterval(() => document.querySelector("#clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), 1000);
setInterval(() => sync().catch(console.error), 5000);
sync().catch((error) => { document.querySelector("#active-count").textContent = "SYNC OFFLINE"; console.error(error); });
