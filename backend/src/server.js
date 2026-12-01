import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { SkillManager } from './skills/skillManager.js';
import { fileStore } from './storage/fileStore.js';
import { VideoQueueManager } from './queue/videoQueue.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, '../skills');
const PROJECTS_DIR = path.resolve(__dirname, '../projects');
const UPLOADS_DIR = path.resolve(__dirname, '../storage/uploads');

fs.mkdirSync(SKILLS_DIR, { recursive: true });
fs.mkdirSync(PROJECTS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const upload = multer({ dest: UPLOADS_DIR });
const skillManager = new SkillManager(SKILLS_DIR);
const queueManager = new VideoQueueManager({
  skillLoader: skillManager.loader,
  projectsRootDir: PROJECTS_DIR
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Serve generated projects (MP4 videos, review/all.jpg contact sheets, index.html live preview)
app.use('/projects', express.static(PROJECTS_DIR));

// 1. Health & Stack Info
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    llmProvider: process.env.LLM_PROVIDER || 'gemini',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    database: 'Local JSON FileStore (No MongoDB)',
    queueMode: queueManager.useRedis ? 'BullMQ + Redis' : 'In-Memory Event Queue (BullMQ compatible)',
    skillsInstalled: skillManager.listInstalledSkills().map((s) => s.id)
  });
});

// 2. Skills Management Routes
app.get('/api/skills', (_req, res) => {
  res.json({ skills: skillManager.listInstalledSkills() });
});

app.get('/api/skills/:skillName', (req, res) => {
  try {
    const info = skillManager.loader.loadSkillInstructions(req.params.skillName);
    res.json(info);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.get('/api/skills/:skillName/styles/:styleId/style-sheet.png', (req, res) => {
  try {
    const skillDir = skillManager.loader.getSkillPath(req.params.skillName);
    const imgPath = path.join(skillDir, 'styles', req.params.styleId, 'style-sheet.png');
    if (!fs.existsSync(imgPath)) return res.status(404).end();
    res.sendFile(imgPath);
  } catch {
    res.status(404).end();
  }
});

app.get('/api/skills/:skillName/styles/:styleId', (req, res) => {
  try {
    const guide = skillManager.loader.loadStyleGuide(req.params.skillName, req.params.styleId, true);
    res.json(guide);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/skills/upload', upload.single('skillZip'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No skillZip file uploaded' });
  try {
    const validation = skillManager.installFromZip(req.file.path);
    res.json({ status: 'installed', skill: validation });
  } catch (err) {
    res.status(400).json({ error: err.message });
  } finally {
    fs.rmSync(req.file.path, { force: true });
  }
});

// 3. Voices List
app.get('/api/voices', (_req, res) => {
  res.json({
    voices: [
      { id: 'am_michael', label: 'am_michael — US male, steady explainer (default)' },
      { id: 'af_heart', label: 'af_heart — US female, warm (best overall)' },
      { id: 'am_puck', label: 'am_puck — US male, lively, playful' },
      { id: 'am_fenrir', label: 'am_fenrir — US male, deeper' },
      { id: 'am_onyx', label: 'am_onyx — US male, low' },
      { id: 'af_bella', label: 'af_bella — US female, bright' },
      { id: 'af_nicole', label: 'af_nicole — US female, soft and close' },
      { id: 'bm_george', label: 'bm_george — UK male, documentary' },
      { id: 'bm_fable', label: 'bm_fable — UK male, storyteller' },
      { id: 'bf_emma', label: 'bf_emma — UK female, calm' }
    ]
  });
});

// 4. Projects & Agent Execution Routes
app.get('/api/projects', (_req, res) => {
  res.json({ projects: fileStore.listProjects() });
});

app.get('/api/projects/:projectId', (req, res) => {
  const project = fileStore.getProject(req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const conversation = fileStore.getConversation(req.params.projectId);
  res.json({ project, conversation });
});

// Step 1: Create Project & Run Agent Plan (or Full Build)
app.post('/api/videos/plan', async (req, res) => {
  try {
    const {
      topic,
      styleId = 'deep-dive',
      durationSec = 35,
      voice = 'am_michael',
      voiceMode = 'ai_voice',
      music = 'tension',
      mode = 'plan_only', // 'plan_only' or 'full_build'
      apiKey,
      model,
      provider = 'gemini'
    } = req.body;

    if (!topic || !topic.trim()) {
      return res.status(400).json({ error: 'Topic is required' });
    }

    const projectId = `proj_${Date.now()}`;
    const initialState = {
      projectId,
      topic: topic.trim(),
      styleId,
      durationSec: Number(durationSec) || 35,
      voice,
      voiceMode,
      music,
      stage: 'planning'
    };

    fileStore.saveProject({ id: projectId, ...initialState });

    const job = await queueManager.enqueueJob({
      projectId,
      userPrompt: topic.trim(),
      initialState,
      mode,
      apiKey,
      model,
      provider
    });

    res.json({
      projectId,
      jobId: job.id,
      status: 'queued',
      message: mode === 'plan_only'
        ? 'Agent started generating Section 2 Production Plan.'
        : 'Agent started full autonomous video production.'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Step 2: Approve Plan ("Build It!") -> Runs Build, QA Contact Sheet Inspection, and MP4 Render
app.post('/api/videos/:projectId/build', async (req, res) => {
  try {
    const { projectId } = req.params;
    const project = fileStore.getProject(projectId);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const { plan, apiKey, model, provider = 'gemini' } = req.body;
    const updatedPlan = plan || project.plan;
    if (!updatedPlan) {
      return res.status(400).json({ error: 'No production plan found on this project to build.' });
    }

    fileStore.saveProject({ id: projectId, plan: updatedPlan, stage: 'building' });

    const job = await queueManager.enqueueJob({
      projectId,
      userPrompt: project.topic,
      initialState: { ...project, plan: updatedPlan, stage: 'building' },
      mode: 'build_from_plan',
      apiKey,
      model,
      provider
    });

    res.json({
      projectId,
      jobId: job.id,
      status: 'building',
      message: 'Agent is now building the project, checking frames, mixing audio, and rendering MP4.'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. Job Status Endpoint
app.get('/api/jobs/:jobId', (req, res) => {
  const job = fileStore.getJob(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const project = fileStore.getProject(job.projectId);
  res.json({ job, project });
});

const PORT = Number(process.env.PORT || 4000);
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`\n🚀 Faceless Shorts Gemini Video Agent Backend running at http://localhost:${PORT}`);
    console.log(`📂 Installed skills: ${skillManager.listInstalledSkills().map((s) => s.id).join(', ')}`);
    console.log(`🗄️  Storage: Local JSON FileStore (backend/storage/db.json — zero MongoDB dependency)\n`);
  });
}

export { app, skillManager, queueManager };
