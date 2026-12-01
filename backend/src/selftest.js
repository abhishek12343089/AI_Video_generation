import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkillManager } from './skills/skillManager.js';
import { ContextManager } from './agent/contextManager.js';
import { ToolExecutor } from './agent/toolExecutor.js';
import { ModelProvider } from './agent/modelProvider.js';
import { fileStore } from './storage/fileStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, '../skills');
const PROJECTS_DIR = path.resolve(__dirname, '../projects');

async function runSelfTest() {
  console.log('=== 1. Validating Installed faceless-shorts Skill ===');
  const skillManager = new SkillManager(SKILLS_DIR);
  const skills = skillManager.listInstalledSkills();
  if (!skills.length || !skills[0].valid) {
    throw new Error('faceless-shorts skill failed validation: ' + JSON.stringify(skills));
  }
  console.log(`✔ Skill "${skills[0].name}" valid with ${skills[0].styles.length} styles:`, skills[0].styles.map((s) => s.id).join(', '));

  console.log('\n=== 2. Testing SkillLoader (SKILL.md + STYLE.md + example code) ===');
  const styleGuide = skillManager.loader.loadStyleGuide('faceless-shorts', 'inside-out', true);
  console.log(`✔ Loaded inside-out STYLE.md (${styleGuide.styleMd.length} chars) & example files:`, Object.keys(styleGuide.exampleFiles).join(', '));

  console.log('\n=== 3. Testing ContextManager & Zero-MongoDB FileStore ===');
  const ctx = new ContextManager('test_proj_01', {
    topic: 'What happens if you swallow gum?',
    styleId: 'inside-out'
  });
  ctx.updateState({ stage: 'planning' });
  const stored = fileStore.getProject('test_proj_01');
  if (!stored || stored.topic !== 'What happens if you swallow gum?') {
    throw new Error('FileStore failed to persist project');
  }
  console.log('✔ ContextManager & FileStore persisted project state cleanly.');

  console.log('\n=== 4. Testing ToolExecutor + Zod Validation + Project Scaffolding + Estimate Timings ===');
  const executor = new ToolExecutor({
    skillLoader: skillManager.loader,
    projectsRootDir: PROJECTS_DIR
  });

  const initRes = await executor.executeTool('init_video_project', {
    styleId: 'inside-out',
    shortName: 'swallow-gum-test'
  }, ctx);
  if (initRes.response.status !== 'initialized') {
    throw new Error('init_video_project failed: ' + JSON.stringify(initRes.response));
  }
  console.log('✔ init_video_project created:', initRes.response.projectDir);

  const timingRes = await executor.executeTool('generate_voice_and_timings', {
    mode: 'captions_only'
  }, ctx);
  if (timingRes.response.status !== 'timings_ready') {
    throw new Error('generate_voice_and_timings failed: ' + JSON.stringify(timingRes.response));
  }
  console.log(`✔ generate_voice_and_timings computed ${timingRes.response.wordCount} word timings (${timingRes.response.durationSec}s).`);

  // Clean up test project
  fileStore.deleteProject('test_proj_01');

  console.log('\n=== 5. Testing ModelProvider Interface ===');
  const mp = new ModelProvider({ provider: 'gemini', geminiApiKey: 'test_key', model: 'gemini-2.5-flash' });
  console.log(`✔ ModelProvider initialized (provider=${mp.provider}, model=${mp.geminiModel}, tools=${executor.getToolDeclarations().length}).`);

  console.log('\n✅ ALL AGENT MODULES & SKILL WORKFLOW CHECKS PASSED!');
}

runSelfTest().catch((err) => {
  console.error('❌ Self-test failed:', err);
  process.exit(1);
});
