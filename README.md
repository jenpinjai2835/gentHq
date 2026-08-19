# Pixel Agent HQ

For a complete guide to adapting this dashboard to another repository, see
[Agent HQ Adoption Guide](docs/AGENT_HQ_ADOPTION_GUIDE.md).

Run the local dashboard from this directory:

```powershell
npm start
```

To keep it running without an extra terminal window:

```powershell
npm run start:hidden
```

Open `http://127.0.0.1:4173`. The page refreshes every five seconds and reads the actual Git branch plus changed-file count from the three parallel worktrees.

By default the server resolves Punch Wall worktrees from the sibling `Roblox`
directory (for example `F:\AgentHQ` -> `F:\Roblox`). If the workspace is moved,
set `AGENT_HQ_WORKSPACE_ROOT` to the directory containing `PuchWall`,
and the agent worktrees before starting the server. Individual worktrees can be
overridden with `AGENT_HQ_AGENT_1_WORKSPACE`,
`AGENT_HQ_AGENT_2_WORKSPACE`, and `AGENT_HQ_AGENT_3_WORKSPACE`.

For a Railway-hosted dashboard, start this local process with `AGENT_HQ_REMOTE_URL` and `AGENT_HQ_TOKEN` set. It securely pushes a live snapshot to the hosted dashboard every five seconds. The Railway service stores that snapshot on its mounted `/data` volume.

Each Agent reports its current task, checklist, dependency, and state after a meaningful milestone. The CLI sends its update through the dashboard API, so simultaneous reports are serialized safely, history is retained, and dependency transitions are applied exactly once.

```powershell
npm run report -- agent-1 -- --task "Inventory UI kit generation" --checklist-done 4 --checklist-total 6 --status WORKING
```

Use a task count for the segmented progress bar. `--progress 40` remains supported for compatibility and is mapped to the agent's current checklist size. To put a task in the dependency queue:

```powershell
npm run report -- agent-3 -- --task "Integrate approved UI" --depends-on agent-1,agent-2 --status WAITING
```

When an agent has fully finished, mark it ready; this starts any dependent waiting agent automatically:

```powershell
npm run report -- agent-1 -- --checklist-done 6 --checklist-total 6 --status READY
```

To remove an old task completely (it will disappear from Mission Queue):

```powershell
npm run report -- agent-1 -- --clear-task
```

Run the isolated regression check for concurrent reports, dependency promotion, and task clearing:

```powershell
npm run test:concurrency
```

Valid states: `WORKING` (in progress), `WAITING` (blocked by a dependency), `READY` (finished and available), `PAUSED`, and `BLOCKED`. (`IDLE` is accepted for compatibility and displayed as `READY`.)
