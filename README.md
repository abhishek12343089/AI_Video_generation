# Faceless Shorts — Gemini AI Video-Generation Agent (ERN Stack, Zero MongoDB)

A complete full-stack AI Video-Generation Agent built with **Google Gemini (`@google/genai`)**, **Node.js + Express**, and **React**, engineered around your uploaded `faceless-shorts` skill (`backend/skills/faceless-shorts/`) with **no MongoDB dependency** (uses `backend/src/storage/fileStore.js` + `backend/storage/db.json`).

---

## 1. Architecture & Module Responsibility Map

| Module | File Path | Responsibility |
| :--- | :--- | :--- |
| **`agentLoop.js`** | `backend/src/agent/agentLoop.js` | Runs the multi-turn Gemini reasoning loop (`plan_only`, `build_from_plan`, or `full_build`), dispatching tool calls and feeding tool outputs + contact sheet images back to Gemini. |
| **`modelProvider.js`** | `backend/src/agent/modelProvider.js` | Common LLM interface for **Google Gemini** (`@google/genai` SDK + native REST v1beta fallback) and optional GLM (`openai`), supporting Function Calling and Multimodal Vision QA. |
| **`contextManager.js`** | `backend/src/agent/contextManager.js` | Tracks conversation history, multimodal frame attachments, project state, and tool logs; persists directly to `fileStore.js`. |
| **`toolExecutor.js`** | `backend/src/agent/toolExecutor.js` | Validates tool arguments with **Zod** (`zod`) and executes skill tools via **Execa** (`execa`): `read_skill_instructions`, `read_style_guide`, `save_production_plan`, `init_video_project`, `write_project_file`, `read_project_file`, `generate_voice_and_timings`, `run_capture_tool`, `run_audio_mix`, `inspect_rendered_frames`, and `complete_production`. |
| **`skillManager.js`** | `backend/src/skills/skillManager.js` | Lists installed skills, validates skill structures, and installs new `.zip` skills. |
| **`skillLoader.js`** | `backend/src/skills/skillLoader.js` | Reads `SKILL.md`, `styles/<style>/STYLE.md`, `style-sheet.png`, and `styles/<style>/example/` code (`script.json`, `src/shots.js`, `src/core/kit.js`). |
| **`skillValidator.js`** | `backend/src/skills/skillValidator.js` | Validates `SKILL.md` YAML frontmatter, `scripts/`, and all 6 styles (`deep-dive`, `night-file`, `inside-out`, `stick-story`, `paper-atlas`, `tall-tale`). |
| **`videoQueue.js`** | `backend/src/queue/videoQueue.js` | **BullMQ + `ioredis`** background queue with automatic **In-Memory Event Queue fallback** when Redis is not running locally. |
| **`fileStore.js`** | `backend/src/storage/fileStore.js` | Zero-MongoDB JSON persistence (`backend/storage/db.json`) for projects, plans, conversations, and job logs. |

---

## 2. Quick Start on Windows (Git Bash / PowerShell)

### Step 1: One-Time Skill Environment Setup (Kokoro TTS + Faster-Whisper)
Open **Git Bash** in the project root and run the bundled skill setup:
```bash
bash backend/skills/faceless-shorts/scripts/setup.sh
bash backend/skills/faceless-shorts/scripts/selftest.sh
```
*(Note: Even before running `setup.sh`, the agent automatically falls back to `estimate.py` word timings if Kokoro/Whisper models aren't downloaded yet!)*

### Step 2: Configure Backend `.env`
```bash
cd backend
cp .env.example .env
```
Edit `backend/.env` and set your `GEMINI_API_KEY`:
```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
PORT=4000
USE_REDIS_QUEUE=false
```

### Step 3: Install & Run
```bash
# Install backend & run module self-test
cd backend
npm install
npm run selftest
npm run dev

# In a second terminal: start React studio
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173** in your browser!
