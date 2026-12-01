import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execa } from 'execa';
import { z } from 'zod';

/**
 * Resolves the Python executable for the faceless-shorts skill across Windows & Unix
 */
function resolveSkillPython() {
  const facelessHome = process.env.FACELESS_HOME || path.join(os.homedir(), '.faceless-shorts');
  const candidates = [
    path.join(facelessHome, 'venv', 'Scripts', 'python.exe'), // Windows venv
    path.join(facelessHome, 'venv', 'bin', 'python'),          // Linux/macOS venv
    'python3',
    'python'
  ];
  for (const c of candidates) {
    if (c.includes(path.sep) && fs.existsSync(c)) {
      return c;
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * Runs a Python script with Windows UTF-8 mode (-X utf8, PYTHONUTF8=1, PYTHONIOENCODING=utf-8)
 * so Unicode arrows (→), middle dots (·), and UTF-8 JSON files never fail with cp1252 UnicodeEncodeError on Windows.
 */
async function runPython(pyArgs, options = {}) {
  const pyBin = resolveSkillPython();
  const env = {
    ...process.env,
    ...(options.env || {}),
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8'
  };
  return execa(pyBin, ['-X', 'utf8', ...pyArgs], {
    ...options,
    env
  });
}

/**
 * Pure Node.js implementation of estimate.py as an instant zero-dependency fallback
 */
function computeEstimatedTimingsInNode(projectDir, wps = 2.8) {
  const scriptPath = path.join(projectDir, 'script.json');
  const S = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
  const speed = Number(S.speed ?? 1.0);
  let t = Number(S.lead ?? 0.4);
  const lines = [];
  const words = [];

  for (let i = 0; i < (S.lines || []).length; i++) {
    const ln = S.lines[i];
    const toks = String(ln.text || '').trim().split(/\s+/).filter(Boolean);
    const letters = toks.map((w) => w.replace(/[^A-Za-z0-9]/g, '').length || 1);
    const base = toks.length / (wps * speed);
    const totalWeight = letters.reduce((acc, l) => acc + l + 2.5, 0) || 1;
    const unit = base / totalWeight;
    const start = t;

    for (let k = 0; k < toks.length; k++) {
      const w = toks[k];
      const l = letters[k];
      const d = (l + 2.5) * unit;
      words.push({
        w,
        line: i,
        s: Number(t.toFixed(3)),
        e: Number((t + d * 0.92).toFixed(3))
      });
      t += d;
      if (w.endsWith(',')) t += 0.16;
      else if (/[.?!]$/.test(w) && k < toks.length - 1) t += 0.32;
    }

    lines.push({
      i,
      text: ln.text,
      start: Number(start.toFixed(3)),
      end: Number(t.toFixed(3))
    });
    t += Number(ln.gap ?? S.gap ?? 0.32);
  }

  const dur = (lines.at(-1)?.end || 0) + Number(S.outro ?? 0.9);
  const dataDir = path.join(projectDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'lines.json'),
    JSON.stringify({ duration: Number(dur.toFixed(3)), estimated: true, lines }, null, 1),
    'utf8'
  );
  fs.writeFileSync(path.join(dataDir, 'words.json'), JSON.stringify(words, null, 1), 'utf8');
  return `estimated timing (Node fallback): ${lines.length} lines, ${words.length} words, ${dur.toFixed(2)} s -> data/lines.json, data/words.json`;
}

/**
 * Finds, validates (with Zod), and executes all tools requested by the Gemini agent.
 */
export class ToolExecutor {
  constructor({ skillLoader, projectsRootDir, onProgress }) {
    this.skillLoader = skillLoader;
    this.projectsRootDir = projectsRootDir;
    this.onProgress = onProgress || (() => {});
    fs.mkdirSync(this.projectsRootDir, { recursive: true });
    this._registerTools();
  }

  _registerTools() {
    this.tools = {
      read_skill_instructions: {
        description: 'Reads SKILL.md and lists all 6 visual styles available in the faceless-shorts skill.',
        zodSchema: z.object({
          skillName: z.string().default('faceless-shorts')
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            skillName: { type: 'STRING', description: 'Skill folder name, default faceless-shorts' }
          }
        },
        execute: async ({ skillName }) => {
          const data = this.skillLoader.loadSkillInstructions(skillName || 'faceless-shorts');
          return {
            name: data.name,
            description: data.description,
            styles: data.styles,
            instructions: data.instructions
          };
        }
      },

      read_style_guide: {
        description: 'Reads STYLE.md and the complete reference example code (script.json, src/shots.js, src/core/kit.js, timing.js) for a chosen style so you know the exact API and look rules.',
        zodSchema: z.object({
          styleId: z.enum(['deep-dive', 'night-file', 'inside-out', 'stick-story', 'paper-atlas', 'tall-tale']),
          includeExamples: z.boolean().default(true)
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            styleId: {
              type: 'STRING',
              description: 'One of: deep-dive, night-file, inside-out, stick-story, paper-atlas, tall-tale'
            },
            includeExamples: {
              type: 'BOOLEAN',
              description: 'Whether to include reference script.json, src/shots.js, and kit/engine files'
            }
          },
          required: ['styleId']
        },
        execute: async ({ styleId, includeExamples }, context) => {
          const guide = this.skillLoader.loadStyleGuide('faceless-shorts', styleId, includeExamples);
          context.updateState({ styleId });
          return {
            styleId,
            styleMd: guide.styleMd,
            exampleFiles: guide.exampleFiles
          };
        }
      },

      save_production_plan: {
        description: 'Saves the Section 2 Production Plan (title, narration lines with | and * caption chunks, shot list, new kit components, and fact-checked sources).',
        zodSchema: z.object({
          title: z.string().min(3),
          styleId: z.enum(['deep-dive', 'night-file', 'inside-out', 'stick-story', 'paper-atlas', 'tall-tale']),
          voice: z.string().default('am_michael'),
          music: z.string().default('bed'),
          lines: z.array(z.object({
            text: z.string().min(1),
            caps: z.string().min(1),
            gap: z.number().optional()
          })).min(3),
          shots: z.array(z.object({
            id: z.string(),
            lineIndex: z.number(),
            visualDescription: z.string(),
            motionAndCamera: z.string(),
            triggerWord: z.string().optional()
          })).min(3),
          newKitComponents: z.array(z.string()).default([]),
          sources: z.array(z.string()).min(1)
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: 'Video title' },
            styleId: { type: 'STRING', description: 'Selected style ID' },
            voice: { type: 'STRING', description: 'Kokoro voice ID, e.g., am_michael, af_heart' },
            music: { type: 'STRING', description: 'Music mode: bed, tension, or none' },
            lines: {
              type: 'ARRAY',
              description: 'Narration cuts. Each line has conversational text and caps with | chunk splits and * yellow words.',
              items: {
                type: 'OBJECT',
                properties: {
                  text: { type: 'STRING' },
                  caps: { type: 'STRING' },
                  gap: { type: 'NUMBER' }
                },
                required: ['text', 'caps']
              }
            },
            shots: {
              type: 'ARRAY',
              description: 'Shot list matching each narration cut',
              items: {
                type: 'OBJECT',
                properties: {
                  id: { type: 'STRING' },
                  lineIndex: { type: 'NUMBER' },
                  visualDescription: { type: 'STRING' },
                  motionAndCamera: { type: 'STRING' },
                  triggerWord: { type: 'STRING' }
                },
                required: ['id', 'lineIndex', 'visualDescription', 'motionAndCamera']
              }
            },
            newKitComponents: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'New custom drawing/3D helper components to add to the kit'
            },
            sources: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'Reliable factual sources verifying the script claims'
            }
          },
          required: ['title', 'styleId', 'lines', 'shots', 'sources']
        },
        execute: async (planArgs, context) => {
          context.updateState({
            styleId: planArgs.styleId,
            voice: planArgs.voice || context.getState().voice,
            music: planArgs.music || context.getState().music,
            plan: planArgs
          });
          return {
            status: 'plan_saved',
            lineCount: planArgs.lines.length,
            shotCount: planArgs.shots.length,
            message: 'Production plan saved successfully.'
          };
        }
      },

      init_video_project: {
        description: 'Creates a new video project directory from styles/<styleId>/example (equivalent to bash scripts/new_video.sh <style> <short-name>).',
        zodSchema: z.object({
          styleId: z.enum(['deep-dive', 'night-file', 'inside-out', 'stick-story', 'paper-atlas', 'tall-tale']),
          shortName: z.string().regex(/^[a-z0-9-_]+$/i, 'Use alphanumeric, dash, or underscore for shortName')
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            styleId: { type: 'STRING', description: 'Style ID to copy example template from' },
            shortName: { type: 'STRING', description: 'Slug name for the project folder' }
          },
          required: ['styleId', 'shortName']
        },
        execute: async ({ styleId, shortName }, context) => {
          const skillDir = this.skillLoader.getSkillPath('faceless-shorts');
          const srcExample = path.join(skillDir, 'styles', styleId, 'example');
          if (!fs.existsSync(srcExample)) {
            throw new Error(`Style example template not found at ${srcExample}`);
          }

          const safeSlug = shortName.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
          const projectDir = path.join(this.projectsRootDir, `${safeSlug}_${context.projectId}`);

          if (fs.existsSync(projectDir)) {
            fs.rmSync(projectDir, { recursive: true, force: true });
          }

          fs.cpSync(srcExample, projectDir, { recursive: true });
          fs.mkdirSync(path.join(projectDir, 'renders'), { recursive: true });
          fs.mkdirSync(path.join(projectDir, 'review'), { recursive: true });

          // Remove stale audio from template so fresh voice/mix are generated
          for (const stale of ['data/narration.wav', 'data/mix.wav']) {
            const p = path.join(projectDir, stale);
            if (fs.existsSync(p)) fs.rmSync(p, { force: true });
          }

          context.updateState({
            styleId,
            projectDir,
            stage: 'building'
          });

          return {
            status: 'initialized',
            projectDir,
            styleId,
            message: `Project initialized at ${projectDir}. Next: write script.json, run generate_voice_and_timings, then write src/shots.js.`
          };
        }
      },

      write_project_file: {
        description: 'Writes a file inside the initialized video project directory (such as script.json, src/shots.js, or src/core/kit.js).',
        zodSchema: z.object({
          relativePath: z.enum(['script.json', 'src/shots.js', 'src/core/kit.js', 'src/core/sets.js']),
          content: z.string().min(1)
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            relativePath: {
              type: 'STRING',
              description: 'Relative path inside the project: script.json, src/shots.js, src/core/kit.js, or src/core/sets.js'
            },
            content: {
              type: 'STRING',
              description: 'Complete file content to write'
            }
          },
          required: ['relativePath', 'content']
        },
        execute: async ({ relativePath, content }, context) => {
          const projectDir = context.getState().projectDir;
          if (!projectDir || !fs.existsSync(projectDir)) {
            throw new Error('Call init_video_project before writing project files.');
          }

          if (relativePath === 'script.json') {
            try {
              JSON.parse(content);
            } catch (e) {
              throw new Error(`Invalid JSON in script.json: ${e.message}`);
            }
          }

          const targetPath = path.resolve(projectDir, relativePath);
          if (!targetPath.startsWith(path.resolve(projectDir))) {
            throw new Error('Path traversal outside projectDir is not allowed');
          }

          fs.mkdirSync(path.dirname(targetPath), { recursive: true });
          fs.writeFileSync(targetPath, content, 'utf8');

          if (relativePath === 'script.json') {
            context.updateState({ artifacts: { scriptJson: JSON.parse(content) } });
          } else if (relativePath === 'src/shots.js') {
            context.updateState({ artifacts: { shotsJs: content } });
          }

          return {
            status: 'written',
            relativePath,
            bytes: Buffer.byteLength(content, 'utf8')
          };
        }
      },

      read_project_file: {
        description: 'Reads a file from the initialized video project (such as data/lines.json, data/words.json, script.json, src/shots.js, or src/core/kit.js).',
        zodSchema: z.object({
          relativePath: z.string().min(1)
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            relativePath: {
              type: 'STRING',
              description: 'Relative file path inside the project directory (e.g. data/lines.json, data/words.json, src/shots.js)'
            }
          },
          required: ['relativePath']
        },
        execute: async ({ relativePath }, context) => {
          const projectDir = context.getState().projectDir;
          if (!projectDir) throw new Error('Project is not initialized yet.');
          const targetPath = path.resolve(projectDir, relativePath);
          if (!targetPath.startsWith(path.resolve(projectDir)) || !fs.existsSync(targetPath)) {
            throw new Error(`File not found: ${relativePath}`);
          }
          return {
            relativePath,
            content: fs.readFileSync(targetPath, 'utf8')
          };
        }
      },

      generate_voice_and_timings: {
        description: 'Executes the skill Python scripts (voice.py + words.py for AI voice, or estimate.py for captions-only / fallback) to produce data/narration.wav, data/lines.json, and data/words.json.',
        zodSchema: z.object({
          mode: z.enum(['ai_voice', 'captions_only', 'own_recording']).default('ai_voice'),
          audioFilePath: z.string().optional()
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: {
              type: 'STRING',
              description: 'ai_voice (Kokoro + Whisper), captions_only (estimate.py), or own_recording (words.py --audio)'
            },
            audioFilePath: {
              type: 'STRING',
              description: 'Optional user audio path when mode is own_recording'
            }
          }
        },
        execute: async ({ mode, audioFilePath }, context) => {
          const projectDir = context.getState().projectDir;
          if (!projectDir) throw new Error('Call init_video_project and write script.json first.');

          const skillDir = this.skillLoader.getSkillPath('faceless-shorts');
          const scriptsDir = path.join(skillDir, 'scripts');
          const logs = [];
          let usedFallback = false;

          const runEstimateWithFallback = async () => {
            try {
              const { stdout, stderr } = await runPython([path.join(scriptsDir, 'estimate.py'), projectDir]);
              logs.push(stdout, stderr);
            } catch (pyErr) {
              const nodeMsg = computeEstimatedTimingsInNode(projectDir);
              logs.push(nodeMsg);
            }
          };

          if (mode === 'captions_only') {
            await runEstimateWithFallback();
          } else if (mode === 'own_recording' && audioFilePath) {
            const { stdout, stderr } = await runPython([path.join(scriptsDir, 'words.py'), projectDir, '--audio', audioFilePath]);
            logs.push(stdout, stderr);
          } else {
            try {
              const vOut = await runPython([path.join(scriptsDir, 'voice.py'), projectDir], { timeout: 180000 });
              logs.push(vOut.stdout);
              const wOut = await runPython([path.join(scriptsDir, 'words.py'), projectDir], { timeout: 180000 });
              logs.push(wOut.stdout);
            } catch (voiceErr) {
              usedFallback = true;
              logs.push(`Kokoro/Whisper unavailable (${voiceErr.stderr || voiceErr.shortMessage || voiceErr.message}); falling back to estimate.py word timings.`);
              await runEstimateWithFallback();
            }
          }

          const linesJson = JSON.parse(fs.readFileSync(path.join(projectDir, 'data', 'lines.json'), 'utf8'));
          const wordsJson = JSON.parse(fs.readFileSync(path.join(projectDir, 'data', 'words.json'), 'utf8'));

          return {
            status: 'timings_ready',
            usedEstimatedFallback: usedFallback,
            durationSec: linesJson.duration,
            lines: linesJson.lines,
            wordCount: wordsJson.length,
            sampleWords: wordsJson.slice(0, 40),
            logs: logs.filter(Boolean).join('\n')
          };
        }
      },

      run_capture_tool: {
        description: 'Runs node tools/capture.mjs inside the project folder (modes: check, cues, sheet, frames, video). Always run check first, then cues, then sheet for QA, then video.',
        zodSchema: z.object({
          mode: z.enum(['check', 'cues', 'sheet', 'frames', 'video']),
          outputArg: z.string().optional(),
          extraArgs: z.array(z.string()).default([]),
          draft: z.boolean().default(false)
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: {
              type: 'STRING',
              description: 'One of: check, cues, sheet, frames, video'
            },
            outputArg: {
              type: 'STRING',
              description: 'Optional output path relative to project (e.g., review/all.jpg for sheet, renders/final.mp4 for video, review/frames for frames)'
            },
            extraArgs: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'Optional extra arguments (e.g., ["0.5", "10"] for sheet step/cols, or ["1.2,4.5"] for frames timestamps)'
            },
            draft: {
              type: 'BOOLEAN',
              description: 'Pass --draft for fast preview video encoding'
            }
          },
          required: ['mode']
        },
        execute: async ({ mode, outputArg, extraArgs = [], draft = false }, context) => {
          const state = context.getState();
          const projectDir = state.projectDir;
          if (!projectDir) throw new Error('Project is not initialized.');

          const is3D = ['deep-dive', 'night-file', 'tall-tale'].includes(state.styleId);
          const env = { ...process.env };
          if (process.env.CHROME_PATH) env.CHROME = process.env.CHROME_PATH;
          if (is3D && (process.env.SOFTWARE_GL === '1' || !process.env.DISPLAY)) {
            env.SOFTWARE_GL = '1';
            env.QS = env.QS || '&res=0.6&aa=0&shadow=1024';
            env.FPS = env.FPS || '24';
          }

          const cliArgs = ['tools/capture.mjs', mode];
          if (outputArg) cliArgs.push(outputArg);
          cliArgs.push(...extraArgs);
          if (draft) cliArgs.push('--draft');

          const { stdout, stderr, exitCode } = await execa('node', cliArgs, {
            cwd: projectDir,
            env,
            reject: false,
            timeout: 600000
          });

          const combinedOut = [stdout, stderr].filter(Boolean).join('\n').trim();
          const projectFolder = path.basename(projectDir);

          if (mode === 'sheet') {
            const relSheet = outputArg || 'review/all.jpg';
            const sheetUrl = `/projects/${projectFolder}/${relSheet}`;
            context.updateState({
              stage: 'qa',
              artifacts: { contactSheetUrl: sheetUrl }
            });
          } else if (mode === 'video') {
            const relVideo = outputArg || 'renders/video.mp4';
            const videoUrl = `/projects/${projectFolder}/${relVideo}`;
            context.updateState({
              artifacts: { videoUrl }
            });
          }

          return {
            mode,
            exitCode,
            checkPassed: mode === 'check' ? combinedOut.includes('CHECK OK') : undefined,
            output: combinedOut
          };
        }
      },

      run_audio_mix: {
        description: 'Runs python tools/mix.py . to combine narration.wav, procedural sound cues (data/cues.json), and ducked background music into data/mix.wav.',
        zodSchema: z.object({}),
        parameters: {
          type: 'OBJECT',
          properties: {}
        },
        execute: async (_args, context) => {
          const projectDir = context.getState().projectDir;
          if (!projectDir) throw new Error('Project is not initialized.');

          const { stdout, stderr } = await runPython(['tools/mix.py', '.'], {
            cwd: projectDir,
            timeout: 120000
          });

          return {
            status: 'mix_created',
            output: [stdout, stderr].filter(Boolean).join('\n').trim()
          };
        }
      },

      inspect_rendered_frames: {
        description: 'Loads rendered contact sheet (review/all.jpg) or specific frame JPEGs into Gemini Vision so you can visually inspect every shot for collisions, caption legibility, and visual mode rules before final delivery.',
        zodSchema: z.object({
          relativeImagePaths: z.array(z.string()).default(['review/all.jpg']),
          qaChecklistNotes: z.string().optional()
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            relativeImagePaths: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: 'List of relative JPEG paths inside the project (e.g. ["review/all.jpg"])'
            },
            qaChecklistNotes: {
              type: 'STRING',
              description: 'Initial notes on what you are checking'
            }
          }
        },
        execute: async ({ relativeImagePaths = ['review/all.jpg'], qaChecklistNotes }, context) => {
          const projectDir = context.getState().projectDir;
          if (!projectDir) throw new Error('Project is not initialized.');

          const inlineImages = [];
          const loadedFiles = [];
          for (const rel of relativeImagePaths.slice(0, 3)) {
            const full = path.resolve(projectDir, rel);
            if (full.startsWith(path.resolve(projectDir)) && fs.existsSync(full)) {
              const base64Data = fs.readFileSync(full).toString('base64');
              inlineImages.push({
                mimeType: full.endsWith('.png') ? 'image/png' : 'image/jpeg',
                base64Data
              });
              loadedFiles.push(rel);
            }
          }

          if (qaChecklistNotes) {
            context.updateState({
              qaNotes: [...(context.getState().qaNotes || []), qaChecklistNotes]
            });
          }

          return {
            __inlineImages: inlineImages,
            status: 'frames_attached_for_visual_qa',
            loadedFiles,
            instruction: 'Inspect the attached contact sheet/frames against SKILL.md Section 4 QA rules (1 visual mode per shot, no collisions with y 1250-1550 captions, 1 yellow word per chunk). If any shot has issues, rewrite src/shots.js and re-check; otherwise proceed to render the final MP4.'
          };
        }
      },

      complete_production: {
        description: 'Marks the video production complete and packages final metadata (MP4 path, cover frame, title, caption, hashtags, and QA summary).',
        zodSchema: z.object({
          title: z.string(),
          caption: z.string(),
          hashtags: z.array(z.string()),
          qaSummary: z.string(),
          videoRelativePath: z.string().default('renders/video.mp4')
        }),
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: 'Final YouTube Short / Reel title' },
            caption: { type: 'STRING', description: 'Social post caption' },
            hashtags: { type: 'ARRAY', items: { type: 'STRING' }, description: '5 to 8 hashtags' },
            qaSummary: { type: 'STRING', description: 'Summary of QA checks performed and any fixes applied' },
            videoRelativePath: { type: 'STRING', description: 'Relative path to the final MP4 inside the project' }
          },
          required: ['title', 'caption', 'hashtags', 'qaSummary']
        },
        execute: async ({ title, caption, hashtags, qaSummary, videoRelativePath = 'renders/video.mp4' }, context) => {
          const state = context.getState();
          const projectFolder = state.projectDir ? path.basename(state.projectDir) : '';
          const videoUrl = projectFolder ? `/projects/${projectFolder}/${videoRelativePath}` : state.artifacts?.videoUrl;

          context.updateState({
            stage: 'completed',
            qaPassed: true,
            qaNotes: [...(state.qaNotes || []), qaSummary],
            artifacts: {
              videoUrl,
              finalMetadata: { title, caption, hashtags, qaSummary }
            }
          });

          return {
            status: 'completed',
            videoUrl,
            title,
            caption,
            hashtags,
            qaSummary
          };
        }
      }
    };
  }

  getToolDeclarations() {
    return Object.entries(this.tools).map(([name, def]) => ({
      name,
      description: def.description,
      parameters: def.parameters
    }));
  }

  async executeTool(name, rawArgs, context) {
    const tool = this.tools[name];
    if (!tool) {
      return {
        response: { error: `Unknown tool '${name}'. Available tools: ${Object.keys(this.tools).join(', ')}` },
        inlineImages: []
      };
    }

    const parsed = tool.zodSchema.safeParse(rawArgs || {});
    if (!parsed.success) {
      const errorMsg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      context.logToolExecution({ tool: name, args: rawArgs, status: 'zod_error', error: errorMsg });
      return {
        response: { error: `Invalid tool arguments for ${name}: ${errorMsg}` },
        inlineImages: []
      };
    }

    this.onProgress({ type: 'tool_start', tool: name, args: parsed.data });

    try {
      const result = await tool.execute(parsed.data, context);
      const inlineImages = result?.__inlineImages || [];
      const cleanResult = { ...result };
      delete cleanResult.__inlineImages;

      context.logToolExecution({ tool: name, args: parsed.data, status: 'success' });
      this.onProgress({ type: 'tool_complete', tool: name, result: cleanResult });

      return {
        response: cleanResult,
        inlineImages
      };
    } catch (err) {
      const errMsg = [err.shortMessage || err.message, err.stderr].filter(Boolean).join('\n');
      context.logToolExecution({ tool: name, args: parsed.data, status: 'error', error: errMsg });
      this.onProgress({ type: 'tool_error', tool: name, error: errMsg });
      return {
        response: { error: errMsg },
        inlineImages: []
      };
    }
  }
}