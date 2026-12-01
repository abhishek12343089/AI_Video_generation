import { ModelProvider } from './modelProvider.js';
import { ContextManager } from './contextManager.js';
import { ToolExecutor } from './toolExecutor.js';

const SYSTEM_PROMPT = `You are the Faceless Shorts AI Video-Generation Agent powered by Google Gemini.
You operate the "faceless-shorts" skill to create 1080x1920 vertical narrated shorts 100% in code (Canvas 2D & Three.js, Kokoro TTS, faster-whisper word timings, procedural NumPy audio mix, headless Chrome frame capture, and FFmpeg MP4 rendering).

Strictly follow the workflow defined in SKILL.md and the chosen style's STYLE.md:
1. READ SKILL & STYLE FIRST:
   - Call \`read_skill_instructions\` and \`read_style_guide\` for the selected style (\`deep-dive\`, \`night-file\`, \`inside-out\`, \`stick-story\`, \`paper-atlas\`, or \`tall-tale\`) before planning or writing code.
2. SCRIPT & PRODUCTION PLAN RULES:
   - Write conversational narration the way a friend explains something ("Well,", "where", "but", "so", "which means").
   - One line = one CUT (1.5-3.5s), not necessarily a full sentence. Split sentences across 2-3 lines at natural pauses.
   - Spell numbers out the way they are spoken ("thirty", "seven") in \`text\`.
   - Format \`caps\` with \`|\` separating 1-3 word chunks and \`*\` marking the ONE yellow highlight word per chunk (e.g. \`"What *happens | if you *hold | your *breath?"\`).
   - Always call \`save_production_plan\` with the complete script, shot list, new kit components, and verified factual sources.
3. BUILD, TIMING & ANIMATION CODE:
   - Call \`init_video_project\` to scaffold the project from \`styles/<styleId>/example\`.
   - Call \`write_project_file\` to write \`script.json\`.
   - Call \`generate_voice_and_timings\` to generate \`data/lines.json\` and \`data/words.json\`.
   - Write custom, topic-specific animation code in \`src/shots.js\` (and optional reusable helpers in \`src/core/kit.js\`) using \`cut(i)\` and \`Wd('word', lineIndex)\` so every reveal lands on the exact spoken word.
4. VERIFICATION, QA CONTACT SHEET & FINAL RENDER:
   - Run \`run_capture_tool\` with \`mode: "check"\` and verify it outputs \`CHECK OK\`. If any error occurs, fix \`src/shots.js\` and re-run \`check\`.
   - Run \`run_capture_tool\` with \`mode: "cues"\` and then \`run_audio_mix\` to build \`data/mix.wav\`.
   - Run \`run_capture_tool\` with \`mode: "sheet"\` (\`outputArg: "review/all.jpg"\`) and call \`inspect_rendered_frames\` to visually inspect the contact sheet against SKILL.md Section 4 QA rules.
   - Finally, run \`run_capture_tool\` with \`mode: "video"\` (\`outputArg: "renders/final.mp4"\`) and call \`complete_production\`.`;

/**
 * Runs the multi-turn agent reasoning and tool execution loop.
 * Supports two execution modes:
 * - mode = 'plan_only': Stops right after `save_production_plan` so the user can review & click "Build It?" in the UI.
 * - mode = 'full_build' or 'build_from_plan': Runs all the way through project init, voice/timing, shots.js codegen, QA contact sheet inspection, and final MP4 rendering.
 */
export async function runAgentLoop({
  projectId,
  userPrompt,
  initialState = {},
  mode = 'plan_only', // 'plan_only' | 'build_from_plan' | 'full_build'
  skillLoader,
  projectsRootDir,
  apiKey,
  model,
  provider,
  maxTurns = 18,
  onProgress = () => {}
}) {
  const context = new ContextManager(projectId, initialState);
  const modelProvider = new ModelProvider({
    provider,
    geminiApiKey: apiKey,
    model
  });
  const toolExecutor = new ToolExecutor({
    skillLoader,
    projectsRootDir,
    onProgress
  });

  const state = context.getState();

  if (mode === 'plan_only') {
    context.updateState({ stage: 'planning' });
    context.addUserMessage(
      `Create a Faceless Short production plan for topic: "${userPrompt || state.topic}".
` +
      `Style: ${state.styleId} | Target Duration: ~${state.durationSec}s | Voice: ${state.voice} | Voice Mode: ${state.voiceMode} | Music: ${state.music}.
` +
      `Steps:
1. Call read_style_guide for "${state.styleId}".
` +
      `2. Design the narration cuts, word-synced captions, shot list, and factual sources.
` +
      `3. Call save_production_plan and then present a concise summary asking "Build it?". Do NOT call init_video_project yet.`
    );
  } else if (mode === 'build_from_plan') {
    context.updateState({ stage: 'building' });
    const planJson = JSON.stringify(state.plan, null, 2);
    context.addUserMessage(
      `The user approved the production plan! Now execute Section 3 (Build), Section 4 (QA), and Section 5 (Deliver) from SKILL.md.
` +
      `Approved Plan:
${planJson}

` +
      `Execute these steps in order:
` +
      `1. Call read_style_guide for "${state.styleId}" if you need the exact kit.js / engine.js API reference.
` +
      `2. Call init_video_project with styleId="${state.styleId}" and a clean slug shortName.
` +
      `3. Call write_project_file to write script.json.
` +
      `4. Call generate_voice_and_timings with mode="${state.voiceMode}".
` +
      `5. Write topic-specific animation code to src/shots.js using cut(i) and Wd(word, lineIndex) matching the generated word timings.
` +
      `6. Call run_capture_tool(mode="check"). Fix any errors in src/shots.js until CHECK OK.
` +
      `7. Call run_capture_tool(mode="cues") and run_audio_mix.
` +
      `8. Call run_capture_tool(mode="sheet", outputArg="review/all.jpg") and inspect_rendered_frames.
` +
      `9. Call run_capture_tool(mode="video", outputArg="renders/final.mp4") and complete_production.`
    );
  } else {
    context.updateState({ stage: 'planning' });
    context.addUserMessage(
      `Create and build a complete Faceless Short for topic: "${userPrompt || state.topic}".
` +
      `Style: ${state.styleId} | Duration: ~${state.durationSec}s | Voice: ${state.voice} | Voice Mode: ${state.voiceMode} | Music: ${state.music}.
` +
      `Run the entire workflow from reading STYLE.md and saving the production plan through building, checking, mixing audio, inspecting the QA contact sheet, rendering renders/final.mp4, and calling complete_production.`
    );
  }

  const toolDeclarations = toolExecutor.getToolDeclarations();
  let lastText = '';

  for (let turn = 1; turn <= maxTurns; turn++) {
    onProgress({ type: 'agent_turn', turn, maxTurns, stage: context.getState().stage });

    const response = await modelProvider.generateTurn({
      systemInstruction: SYSTEM_PROMPT,
      contents: context.messages,
      toolDeclarations
    });

    context.addModelTurn(response.rawParts);
    if (response.text) {
      lastText = response.text;
      onProgress({ type: 'agent_message', text: response.text });
    }

    // If the LLM emitted no tool calls, we have reached the end of the turn loop
    if (!response.functionCalls || response.functionCalls.length === 0) {
      break;
    }

    const functionResponses = [];
    const attachedImages = [];
    let shouldPauseForPlanApproval = false;
    let isCompleted = false;

    for (const call of response.functionCalls) {
      const execResult = await toolExecutor.executeTool(call.name, call.args, context);
      functionResponses.push({
        name: call.name,
        response: execResult.response
      });
      if (execResult.inlineImages?.length) {
        attachedImages.push(...execResult.inlineImages);
      }

      if (mode === 'plan_only' && call.name === 'save_production_plan' && !execResult.response?.error) {
        shouldPauseForPlanApproval = true;
      }
      if (call.name === 'complete_production' && !execResult.response?.error) {
        isCompleted = true;
      }
    }

    context.addToolResponseTurn(functionResponses, attachedImages);

    if (shouldPauseForPlanApproval) {
      context.updateState({ stage: 'awaiting_approval' });
      onProgress({ type: 'plan_ready', plan: context.getState().plan });
      break;
    }

    if (isCompleted) {
      context.updateState({ stage: 'completed' });
      onProgress({ type: 'production_completed', state: context.getState() });
      break;
    }
  }

  return {
    projectId,
    lastText,
    state: context.getState(),
    toolLogs: context.toolLogs
  };
}
