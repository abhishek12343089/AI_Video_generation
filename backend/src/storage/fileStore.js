import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORAGE_DIR = path.resolve(__dirname, '../../storage');
const DB_FILE = path.join(STORAGE_DIR, 'db.json');

const DEFAULT_DB = {
  projects: {},
  jobs: {},
  conversations: {},
  settings: {
    defaultProvider: process.env.LLM_PROVIDER || 'gemini',
    defaultModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    defaultVoice: 'am_michael'
  }
};

class FileStore {
  constructor() {
    fs.mkdirSync(STORAGE_DIR, { recursive: true });
    if (!fs.existsSync(DB_FILE)) {
      this._write(DEFAULT_DB);
    }
  }

  _read() {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      return { ...DEFAULT_DB, ...JSON.parse(raw) };
    } catch {
      return structuredClone(DEFAULT_DB);
    }
  }

  _write(data) {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
  }

  // --- Projects ---
  listProjects() {
    const db = this._read();
    return Object.values(db.projects).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  getProject(projectId) {
    const db = this._read();
    return db.projects[projectId] || null;
  }

  saveProject(project) {
    const db = this._read();
    const now = Date.now();
    const existing = db.projects[project.id] || { createdAt: now };
    const updated = {
      ...existing,
      ...project,
      updatedAt: now
    };
    db.projects[project.id] = updated;
    this._write(db);
    return updated;
  }

  deleteProject(projectId) {
    const db = this._read();
    delete db.projects[projectId];
    delete db.conversations[projectId];
    this._write(db);
  }

  // --- Jobs ---
  getJob(jobId) {
    const db = this._read();
    return db.jobs[jobId] || null;
  }

  saveJob(job) {
    const db = this._read();
    const now = Date.now();
    const existing = db.jobs[job.id] || { createdAt: now };
    const updated = { ...existing, ...job, updatedAt: now };
    db.jobs[job.id] = updated;
    this._write(db);
    return updated;
  }

  listJobs() {
    const db = this._read();
    return Object.values(db.jobs).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  // --- Conversations / Context ---
  getConversation(projectId) {
    const db = this._read();
    return db.conversations[projectId] || null;
  }

  saveConversation(projectId, state) {
    const db = this._read();
    db.conversations[projectId] = {
      ...state,
      updatedAt: Date.now()
    };
    this._write(db);
    return db.conversations[projectId];
  }
}

export const fileStore = new FileStore();
