# Pixel Agent HQ

Run the local dashboard from this directory:

```powershell
npm start
```

Open `http://127.0.0.1:4173`. The page refreshes every five seconds and reads the actual Git branch plus changed-file count from the three parallel worktrees.

For a Railway-hosted dashboard, start this local process with `AGENT_HQ_REMOTE_URL` and `AGENT_HQ_TOKEN` set. It securely pushes a live snapshot to the hosted dashboard every five seconds. The Railway service stores that snapshot on its mounted `/data` volume.

Each Agent reports its current task, progress, and state after a meaningful milestone:

```powershell
npm run report -- agent-1 --task "Inventory UI kit generation" --progress 70 --status WORKING
```

Valid states: `WORKING`, `PAUSED`, `BLOCKED`, `IDLE`.
