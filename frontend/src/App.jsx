import React, { useState, useEffect } from 'react';
import {
  fetchHealth,
  fetchSkills,
  fetchVoices,
  fetchProjects,
  startVideoPlan,
  triggerBuildFromPlan,
  fetchJobStatus
} from './api.js';

const STYLE_CARDS = [
  { id: 'deep-dive', name: 'Deep Dive 3D', badge: '3D · Three.js', desc: 'Zack D. Films-style 3D body/science explainers with sunlit rooms, glowing cyan x-ray bodies, and vessel camera journeys.' },
  { id: 'inside-out', name: 'Inside Out 2D', badge: '2D · Canvas', desc: 'Flat 2D "What happens if...?" x-ray explainers with bold 1-3 word yellow-highlighted captions and punchy cuts.' },
  { id: 'night-file', name: 'Night File 3D', badge: '3D · Three.js', desc: 'Unsolved mysteries & true crime in dark 3D sets with single-light atmosphere, glowing red subject, and case-file inserts.' },
  { id: 'stick-story', name: 'Stick Story 2D', badge: '2D · Canvas', desc: '"What would you do if...?" survival steps with expressive stick figures, day/night rooms, and gold step cards.' },
  { id: 'paper-atlas', name: 'Paper Atlas 2D', badge: '2D · Cut Paper', desc: 'Historical events in layered cut paper: parchment maps, crimson routes, gold date ribbons, and period figures.' },
  { id: 'tall-tale', name: 'Tall Tale 3D', badge: '2.5D · Three.js', desc: 'Funny true stories with flat 2D cartoon people acting inside a sunny 3D small-town world with one-word captions.' }
];

export default function App() {
  const [health, setHealth] = useState(null);
  const [voices, setVoices] = useState([]);
  const [projects, setProjects] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const [activeJob, setActiveJob] = useState(null);

  // Intake Form State (SKILL.md Section 1)
  const [topic, setTopic] = useState('What happens if you crack your knuckles?');
  const [styleId, setStyleId] = useState('deep-dive');
  const [durationSec, setDurationSec] = useState(35);
  const [voice, setVoice] = useState('am_michael');
  const [voiceMode, setVoiceMode] = useState('ai_voice');
  const [music, setMusic] = useState('tension');
  const [autoBuild, setAutoBuild] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => {});
    fetchVoices().then((d) => setVoices(d.voices || [])).catch(() => {});
    refreshProjects();
  }, []);

  const refreshProjects = async () => {
    try {
      const data = await fetchProjects();
      setProjects(data.projects || []);
    } catch {}
  };

  // Poll active job status
  useEffect(() => {
    if (!activeJob?.id || ['completed', 'failed'].includes(activeJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const { job, project } = await fetchJobStatus(activeJob.id);
        if (job) setActiveJob(job);
        if (project) setActiveProject(project);
        if (job?.status === 'completed' || job?.status === 'failed') {
          setLoading(false);
          refreshProjects();
        }
      } catch {}
    }, 1800);
    return () => clearInterval(timer);
  }, [activeJob?.id, activeJob?.status]);

  const handleStartAgent = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await startVideoPlan({
        topic,
        styleId,
        durationSec,
        voice,
        voiceMode,
        music,
        mode: autoBuild ? 'full_build' : 'plan_only',
        apiKey: apiKey || undefined,
        model
      });
      setActiveJob({ id: res.jobId, status: 'queued', projectId: res.projectId });
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const handleApproveAndBuild = async () => {
    if (!activeProject?.id) return;
    setError('');
    setLoading(true);
    try {
      const res = await triggerBuildFromPlan(activeProject.id, {
        plan: activeProject.plan,
        apiKey: apiKey || undefined,
        model
      });
      setActiveJob({ id: res.jobId, status: 'building', projectId: activeProject.id });
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur px-6 py-4 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-amber-400 text-slate-950">SKILL AGENT</span>
            <h1 className="text-xl font-bold tracking-tight">Faceless Shorts · Gemini AI Video Agent</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Gemini Function Calling + Custom Agent Loop + Zod + Execa + Canvas/Three.js + Kokoro/Whisper + FFmpeg (Zero MongoDB)
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700">
            LLM: <strong className="text-emerald-400">{health?.geminiModel || model}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700">
            Store: <strong className="text-sky-400">JSON FileStore</strong>
          </span>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-w-[1600px] w-full mx-auto">
        {/* Left Column: Intake & Style Selector (5 cols) */}
        <section className="lg:col-span-5 space-y-6">
          <form onSubmit={handleStartAgent} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-amber-400">
              1. Intake & Skill Configuration
            </h2>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Video Topic / Hook Question</label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. What happens if you swallow gum?"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm focus:border-amber-400 focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">Select Visual Style (from SKILL.md)</label>
              <div className="grid grid-cols-2 gap-2.5">
                {STYLE_CARDS.map((sc) => (
                  <button
                    type="button"
                    key={sc.id}
                    onClick={() => setStyleId(sc.id)}
                    className={`text-left p-3 rounded-lg border transition ${
                      styleId === sc.id
                        ? 'bg-amber-400/10 border-amber-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs">{sc.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{sc.badge}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{sc.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kokoro Voice</label>
                <select
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Voiceover Mode</label>
                <select
                  value={voiceMode}
                  onChange={(e) => setVoiceMode(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs"
                >
                  <option value="ai_voice">Local Kokoro AI Voice + Whisper</option>
                  <option value="captions_only">Captions-Only (estimate.py)</option>
                  <option value="own_recording">Own Recording (words.py --audio)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Procedural Music Bed</label>
                <select
                  value={music}
                  onChange={(e) => setMusic(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs"
                >
                  <option value="tension">Tension (Low Drone + Minor Pulse)</option>
                  <option value="bed">Upbeat Pluck Arpeggio Bed</option>
                  <option value="none">No Music (Voice + SFX only)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Target Length (sec)</label>
                <input
                  type="number"
                  min={20}
                  max={60}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Gemini Model</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Gemini API Key (optional if in .env)</label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Uses backend/.env if blank"
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBuild}
                onChange={(e) => setAutoBuild(e.target.checked)}
                className="rounded border-slate-700"
              />
              Skip "Build It?" confirmation and run full build + render automatically
            </label>

            {error && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-300 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-bold text-sm transition"
            >
              {loading ? 'Agent Running...' : autoBuild ? 'Run Full Agent Build → MP4' : 'Generate Section 2 Production Plan'}
            </button>
          </form>

          {/* Recent Projects List (from FileStore) */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Saved Projects (JSON FileStore)
            </h3>
            {projects.length === 0 ? (
              <p className="text-xs text-slate-500">No projects yet. Start a plan above!</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActiveProject(p)}
                    className={`w-full text-left p-3 rounded-lg border text-xs flex items-center justify-between ${
                      activeProject?.id === p.id
                        ? 'bg-slate-800 border-amber-400/60'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-slate-200">{p.plan?.title || p.topic}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Style: {p.styleId} · Stage: <span className="text-amber-400">{p.stage}</span>
                      </div>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">{p.id}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Section 2 Plan Approval, Live Tool Execution Log, Contact Sheet QA, & MP4 Player (7 cols) */}
        <section className="lg:col-span-7 space-y-6">
          {/* Style Sheet Preview Banner */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
            <div>
              <span className="text-xs uppercase font-semibold text-amber-400">Active Style Sheet Reference</span>
              <h3 className="text-sm font-bold mt-0.5">
                {STYLE_CARDS.find((s) => s.id === (activeProject?.styleId || styleId))?.name}
              </h3>
              <p className="text-xs text-slate-400">
                Agent reads <code>styles/{activeProject?.styleId || styleId}/STYLE.md</code> &amp; <code>example/src/shots.js</code>
              </p>
            </div>
            <a
              href={`/api/skills/faceless-shorts/styles/${activeProject?.styleId || styleId}/style-sheet.png`}
              target="_blank"
              rel="noreferrer"
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700"
            >
              View style-sheet.png ↗
            </a>
          </div>

          {/* Section 2: Production Plan Card ("Build it?") */}
          {activeProject?.plan && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    2. Production Plan (SKILL.md Section 2)
                  </span>
                  <h3 className="text-lg font-bold text-white mt-0.5">{activeProject.plan.title}</h3>
                </div>
                {activeProject.stage === 'awaiting_approval' && (
                  <button
                    onClick={handleApproveAndBuild}
                    disabled={loading}
                    className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs shadow-lg"
                  >
                    Build It! (Run Voice, Shots.js, QA &amp; FFmpeg)
                  </button>
                )}
              </div>

              {/* Narration Cuts & Word-Synced Captions */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase">Narration Cuts &amp; Caption Chunks (* = Yellow Keyword)</h4>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {(activeProject.plan.lines || []).map((ln, idx) => (
                    <div key={idx} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs flex flex-col gap-1">
                      <div className="text-slate-200">
                        <span className="text-amber-400 font-mono mr-2">Cut {idx}:</span>
                        {ln.text}
                      </div>
                      <div className="text-[11px] font-mono text-amber-300/90">
                        Caps: {ln.caps}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Shot List */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-400 uppercase">Shot List &amp; Word Triggers</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
                  {(activeProject.plan.shots || []).map((sh, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                      <div className="flex items-center justify-between font-semibold text-sky-400">
                        <span>{sh.id} (Line {sh.lineIndex})</span>
                        {sh.triggerWord && <span className="text-[10px] bg-slate-800 px-1.5 py-0.5 rounded">Wd('{sh.triggerWord}')</span>}
                      </div>
                      <p className="text-slate-300 mt-1">{sh.visualDescription}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{sh.motionAndCamera}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Verified Sources */}
              {activeProject.plan.sources?.length > 0 && (
                <div className="text-xs text-slate-400 border-t border-slate-800 pt-3">
                  <strong className="text-slate-300">Verified Sources:</strong>{' '}
                  {activeProject.plan.sources.join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* Section 4 & 5: QA Contact Sheet & Final Rendered Video */}
          {(activeProject?.artifacts?.contactSheetUrl || activeProject?.artifacts?.videoUrl) && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                4. Visual QA Contact Sheet &amp; Rendered MP4 Output
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeProject.artifacts.contactSheetUrl && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-300">QA Contact Sheet (review/all.jpg)</div>
                    <img
                      src={activeProject.artifacts.contactSheetUrl}
                      alt="QA Contact Sheet"
                      className="rounded-lg border border-slate-800 w-full object-contain bg-black"
                    />
                  </div>
                )}
                {activeProject.artifacts.videoUrl && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-emerald-400">Final Rendered Short (1080x1920 MP4)</div>
                    <video
                      src={activeProject.artifacts.videoUrl}
                      controls
                      className="rounded-lg border border-slate-800 w-full max-h-[420px] bg-black"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Agent Tool Execution Log */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Agent Loop &amp; Tool Execution Trace
              </h3>
              {activeJob && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300">
                  Job Status: {activeJob.status}
                </span>
              )}
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 font-mono text-xs space-y-1.5 max-h-72 overflow-y-auto">
              {(activeProject?.toolLogs || activeJob?.progressEvents || []).length === 0 ? (
                <div className="text-slate-500">Tool calls (read_style_guide, save_production_plan, init_video_project, generate_voice_and_timings, run_capture_tool, inspect_rendered_frames) will stream here...</div>
              ) : (
                (activeProject?.toolLogs || []).map((log, i) => (
                  <div key={i} className="flex items-center justify-between py-1 border-b border-slate-900">
                    <div>
                      <span className="text-amber-400 font-semibold">{log.tool}</span>
                      <span className="text-slate-500 ml-2">
                        {log.args?.styleId || log.args?.mode || log.args?.relativePath || ''}
                      </span>
                    </div>
                    <span className={log.status === 'success' ? 'text-emerald-400' : 'text-rose-400'}>
                      {log.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
