# Agent HQ Adoption Guide

คู่มือนี้ใช้สำหรับนำ Pixel Agent HQ ไปประยุกต์กับ Project อื่น โดยยังคง
ความสามารถหลักดังนี้:

- แสดง Agent ที่กำลังทำงานจริงและสถานะล่าสุด
- แบ่งงานเป็น checklist และแสดง progress แบบ segmented bar
- รองรับงานที่ต้องรอ Agent ตัวอื่นผ่าน dependency
- เก็บ Task History แยกจาก Mission Queue
- รับรายงานพร้อมกันจากหลาย Agent โดยไม่ทำข้อมูลหาย
- อ่าน branch และจำนวนไฟล์ที่เปลี่ยนจาก Git worktree ของแต่ละ Agent

## 1. Architecture

```mermaid
flowchart LR
    A["Agent / Coordinator"] -->|"report CLI or HTTP POST"| B["Agent HQ server"]
    B --> C["Serialized state mutation queue"]
    C --> D["agent-status.json"]
    C --> E["task-history.json"]
    B --> F["Git worktree status"]
    D --> G["GET /api/status"]
    E --> G
    F --> G
    G --> H["Browser dashboard"]
```

`server.mjs` เป็นทั้ง static web server และ status API ส่วน `app.js`
refresh snapshot ทุก 5 วินาทีแล้ว render สถานะบนหน้าเว็บ

การเปลี่ยน state ทั้งหมดถูกจัดลำดับผ่าน mutation queue เดียว จึงรองรับ Agent
หลายตัวรายงานพร้อมกันภายใน process เดียวได้โดยไม่เกิด read-modify-write race

## 2. Prerequisites

- Node.js 18 ขึ้นไป
- Git
- Project หลักและ Git worktree ของ Agent แต่ละตัว
- Port สำหรับ Agent HQ ค่าเริ่มต้นคือ `4173`

ตรวจสอบ Node.js:

```powershell
node --version
npm --version
```

## 3. Files to copy

คัดลอกไฟล์และ directory ต่อไปนี้ไปยัง directory สำหรับ Agent HQ ของ Project:

```text
agent-command-center/
├── assets/
├── data/
│   └── agent-status.json
├── docs/
│   └── AGENT_HQ_ADOPTION_GUIDE.md
├── scripts/
│   ├── report-status.mjs
│   └── test-concurrent-reports.mjs
├── .gitignore
├── app.js
├── index.html
├── package.json
├── railway.json
├── README.md
├── server.mjs
└── styles.css
```

ไม่ควรคัดลอกหรือ commit ไฟล์ runtime เหล่านี้:

```text
data/agent-snapshot.json
data/task-history.json
```

`agent-status.json` ควรเป็น seed แบบไม่มีงานค้าง:

```json
{
  "agents": {
    "agent-1": {
      "task": "",
      "progress": 0,
      "checklist": { "completed": 0, "total": 1 },
      "dependsOn": [],
      "status": "READY",
      "lastUpdated": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

## 4. Configure agents and worktrees

แก้ `agentConfig` ด้านบนของ `server.mjs` ให้ตรงกับ Project ใหม่:

```js
const agentConfig = [
  {
    id: "agent-1",
    name: "AGENT 1",
    role: "",
    avatar: "1",
    tone: "cyan",
    workspace: "D:\\Projects\\MyGame-agent-1"
  },
  {
    id: "agent-2",
    name: "AGENT 2",
    role: "",
    avatar: "2",
    tone: "violet",
    workspace: "D:\\Projects\\MyGame-agent-2"
  },
  {
    id: "agent-3",
    name: "AGENT 3",
    role: "",
    avatar: "3",
    tone: "gold",
    workspace: "D:\\Projects\\MyGame-agent-3"
  },
  {
    id: "agent-4",
    name: "CODEX",
    role: "COORDINATOR",
    avatar: "C",
    tone: "cyan"
  }
];
```

ข้อกำหนด:

- `id` ต้องไม่ซ้ำและควรใช้รูปแบบ `agent-N`
- `workspace` ต้องชี้ไปยัง Git worktree ที่มีอยู่จริง
- Worker ที่ทำงานแทนกันได้ควรตั้ง `role: ""`
- Coordinator ไม่จำเป็นต้องมี `workspace`
- Agent ID ใน `data/agent-status.json` ต้องตรงกับ `agentConfig`

หน้า map ปัจจุบันมี desk แบบ static จำนวน 4 จุดใน `index.html`
หากเพิ่ม Agent มากกว่า 4 ตัว ต้องเพิ่ม `.desk` ใน `index.html`, ตำแหน่งใน
`styles.css` และ sprite ใน `assets/` ด้วย

## 5. Customize project identity

แก้ข้อความต่อไปนี้ใน `index.html`:

- Project name บน `.eyebrow`
- ชื่อ dashboard
- ชื่อ Integration Gate หรือ branch หลัก

เปลี่ยนภาพได้ที่:

```text
assets/command-center-room.png
assets/agent-1.png
assets/agent-2.png
assets/agent-3.png
assets/agent-4.png
```

ภาพ character ควรเป็น PNG พื้นหลังโปร่งใส ส่วน background ควรมีพื้นที่โล่ง
ตรงตำแหน่ง desk เพื่อไม่ให้ข้อความและ progress bar อ่านยาก

## 6. Start locally

จาก directory ของ Agent HQ:

```powershell
npm start
```

เปิด:

```text
http://127.0.0.1:4173
```

หากต้องการใช้ port อื่น:

```powershell
$env:PORT = "4180"
npm start
```

หากต้องการเก็บ status นอก repository:

```powershell
$env:STATUS_FILE_PATH = "D:\AgentHQData\agent-status.json"
npm start
```

ไฟล์ snapshot และ history จะอยู่ใน directory เดียวกับ `STATUS_FILE_PATH`

## 7. Status contract

| Status | สี | ความหมาย | Task text | Progress bar |
| --- | --- | --- | --- | --- |
| `WORKING` | เหลือง | กำลังทำงาน | แสดง | แสดง |
| `WAITING` | ม่วงคล้ำ | รอ dependency | ไม่แสดงบน map | ไม่แสดง |
| `READY` | เขียว | เสร็จและพร้อมรับงาน | ไม่แสดงบน map | ไม่แสดง |
| `PAUSED` | เทา | หยุดงานชั่วคราว | ไม่แสดงบน map | ไม่แสดง |
| `BLOCKED` | แดง | ต้องมีการแก้ blocker | ไม่แสดงบน map | ไม่แสดง |

กฎสำคัญ:

- Mission Queue แสดงเฉพาะงานสถานะ active
- งาน `READY` ไม่อยู่ใน Mission Queue แต่ completion ยังอยู่ใน Task History
- Progress ใช้ `checklist.completed / checklist.total` เป็น source of truth
- `GET /api/status` เป็น read-only และห้ามเปลี่ยน state

## 8. Report work from an agent

ตั้งงานใหม่:

```powershell
npm run report -- agent-1 -- --task "Implement inventory navigation" --checklist-done 0 --checklist-total 4 --status WORKING
```

อัปเดต milestone:

```powershell
npm run report -- agent-1 -- --checklist-done 2 --checklist-total 4 --status WORKING
```

ทำงานเสร็จ:

```powershell
npm run report -- agent-1 -- --checklist-done 4 --checklist-total 4 --status READY
```

ล้าง task เก่าออกจาก current state โดยยังเก็บ History:

```powershell
npm run report -- agent-1 -- --clear-task
```

ตัว `--` ชุดที่สองก่อน flag จำเป็นสำหรับ PowerShell/npm บาง version เพื่อให้
flag ถูกส่งต่อถึง `report-status.mjs`

กำหนด URL เมื่อ reporter อยู่คนละ environment:

```powershell
$env:AGENT_HQ_URL = "http://127.0.0.1:4173"
npm run report -- agent-1 -- --task "Run smoke tests" --checklist-done 1 --checklist-total 3 --status WORKING
```

## 9. Dependency workflow

ตัวอย่าง Agent 3 ต้องรอ Agent 1 และ Agent 2:

```powershell
npm run report -- agent-3 -- --task "Integrate completed modules" --checklist-done 0 --checklist-total 3 --depends-on agent-1,agent-2 --status WAITING
```

Agent HQ จะเปลี่ยน Agent 3 จาก `WAITING` เป็น `WORKING` อัตโนมัติเมื่อ Agent 1
และ Agent 2 เป็น `READY` ครบทุกตัว

ระบบจะ reject:

- unknown Agent ID
- dependency ที่ชี้หาตัวเอง
- dependency graph ที่เป็น cycle

ใช้ `WAITING` เมื่อรู้ว่ารอ Agent ไหนอยู่ ใช้ `BLOCKED` เมื่อจำเป็นต้องรอ
human decision หรือ external change ที่ระบบ dependency ติดตามไม่ได้

## 10. Direct API integration

อ่าน snapshot:

```http
GET /api/status
```

รายงาน Agent:

```http
POST /api/agents/agent-1
Content-Type: application/json
```

ตัวอย่าง body:

```json
{
  "task": "Implement inventory navigation",
  "checklist": {
    "completed": 2,
    "total": 4
  },
  "dependsOn": [],
  "status": "WORKING"
}
```

ล้างงาน:

```json
{
  "clearTask": true
}
```

API response เป็น dashboard snapshot ล่าสุดซึ่งประกอบด้วย `agents`, `feed`
และ `generatedAt`

## 11. Add Agent HQ rules to another Project

เพิ่มกติกานี้ใน `AGENTS.md` หรือ development workflow ของ Project ใหม่:

```md
## Agent HQ reporting

- Report WORKING immediately after accepting a task.
- Give every task a checklist total and update completed items only after
  verifiable milestones.
- Use WAITING with explicit agent IDs for known dependencies.
- Use BLOCKED only for a human decision or external-state blocker.
- Report READY only when implementation and required verification are complete.
- Clear the current task only after the handoff has been recorded.
- Never edit agent-status.json directly while Agent HQ is running.
```

Reporter ต้องใช้ CLI หรือ `POST /api/agents/:id` เท่านั้น ไม่ควรเขียน
`agent-status.json` โดยตรง เพราะจะข้าม validation, dependency transition และ
Task History

## 12. Optional remote/Railway mode

Agent HQ รองรับ topology ที่ local process ส่ง snapshot ไปยัง remote receiver:

Local sender:

```powershell
$env:AGENT_HQ_REMOTE_URL = "https://your-agent-hq.example.com"
$env:AGENT_HQ_TOKEN = "replace-with-a-long-random-token"
npm start
```

Remote receiver:

```text
AGENT_HQ_REMOTE_RECEIVER=true
AGENT_HQ_TOKEN=<same token>
STATUS_FILE_PATH=/data/agent-status.json
```

ข้อควรระวัง:

- อย่า commit token
- ใช้ HTTPS
- mount persistent volume สำหรับ `/data`
- จำกัดผู้ที่เข้าถึง dashboard หากข้อมูล task เป็นข้อมูลภายใน
- `/api/snapshot` และ remote agent updates ต้องใช้ Bearer token

สำหรับ local-only mode ไม่ต้องกำหนด remote environment variables

## 13. Validation

ตรวจ syntax:

```powershell
node --check server.mjs
node --check app.js
node --check scripts\report-status.mjs
```

ตรวจ concurrent reports, dependency transition และ task clearing:

```powershell
npm run test:concurrency
```

Visual acceptance checklist:

- ทุก Agent ที่ไม่มีงานเป็น `READY`
- `0 AGENTS ACTIVE` เมื่อไม่มีงาน
- Mission Queue เป็น `00` และแสดง `NO ACTIVE TASKS`
- READY ไม่มี task text หรือ progress bar บน map
- WORKING แสดง task description และ segmented progress
- WAITING แสดงสีม่วงและชื่อ dependency ใน Focused Desk
- Task History ยังคงอยู่หลังล้าง current task
- Browser console ไม่มี error

## 14. Troubleshooting

### `SYNC OFFLINE`

ตรวจว่า server ทำงานและ port ถูกต้อง:

```powershell
Invoke-RestMethod http://127.0.0.1:4173/health
```

### Git branch แสดง `unavailable`

ตรวจว่า `workspace` ใน `agentConfig` เป็น Git worktree ที่ถูกต้อง:

```powershell
git -C "D:\Projects\MyGame-agent-1" status
```

### Reporter ไม่ได้รับ flag

ใช้ตัวคั่นสองตำแหน่ง:

```powershell
npm run report -- agent-1 -- --status READY
```

หรือเรียก script โดยตรง:

```powershell
node scripts\report-status.mjs agent-1 --status READY
```

### Agent ค้างที่ WAITING

ตรวจ `waitingFor` จาก:

```powershell
Invoke-RestMethod http://127.0.0.1:4173/api/status |
  ConvertTo-Json -Depth 8
```

Agent จะเริ่มทำงานเมื่อ dependency ทุกตัวเป็น `READY`

### Port ถูกใช้งาน

```powershell
Get-NetTCPConnection -LocalPort 4173 -State Listen |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

อย่าหยุด process จนกว่าจะยืนยันว่าเป็น Agent HQ process ที่ต้องการ

## 15. Adoption definition of done

ถือว่านำ Agent HQ ไปใช้กับ Project ใหม่เสร็จเมื่อ:

1. `agentConfig` ชี้ไปยัง worktree จริงครบทุกตัว
2. Agent ID ใน status seed และหน้า map ตรงกัน
3. Agent ทุกตัวรายงานผ่าน API/CLI ได้
4. concurrent regression test ผ่าน
5. dependency เปลี่ยน `WAITING` เป็น `WORKING` ได้
6. READY ซ่อน task และ progress จาก map
7. Mission Queue ไม่มีงานเสร็จค้าง
8. Task History ถูกเก็บนอก Git
9. token และ runtime data ไม่ถูก commit
10. Coordinator ตรวจ UI ผ่าน browser จริงแล้ว
