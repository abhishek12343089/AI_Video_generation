const API_BASE = import.meta.env.VITE_API_BASE || '';

export async function fetchHealth() {
  const r = await fetch(`${API_BASE}/api/health`);
  return r.json();
}

export async function fetchSkills() {
  const r = await fetch(`${API_BASE}/api/skills`);
  return r.json();
}

export async function fetchVoices() {
  const r = await fetch(`${API_BASE}/api/voices`);
  return r.json();
}

export async function fetchProjects() {
  const r = await fetch(`${API_BASE}/api/projects`);
  return r.json();
}

export async function startVideoPlan(payload) {
  const r = await fetch(`${API_BASE}/api/videos/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to start video plan');
  }
  return r.json();
}

export async function triggerBuildFromPlan(projectId, payload) {
  const r = await fetch(`${API_BASE}/api/videos/${projectId}/build`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to start build');
  }
  return r.json();
}

export async function fetchJobStatus(jobId) {
  const r = await fetch(`${API_BASE}/api/jobs/${jobId}`);
  return r.json();
}
