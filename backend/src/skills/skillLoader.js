import fs from 'node:fs';
import path from 'node:path';
import { parseSkillMarkdown } from './skillValidator.js';

export class SkillLoader {
  constructor(skillsRootDir) {
    this.skillsRootDir = skillsRootDir;
  }

  getSkillPath(skillName = 'faceless-shorts') {
    const p = path.join(this.skillsRootDir, skillName);
    if (!fs.existsSync(p)) {
      throw new Error(`Skill '${skillName}' not found in ${this.skillsRootDir}`);
    }
    return p;
  }

  /**
   * Reads SKILL.md and returns parsed frontmatter, markdown instructions, and available styles
   */
  loadSkillInstructions(skillName = 'faceless-shorts') {
    const skillDir = this.getSkillPath(skillName);
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    const raw = fs.readFileSync(skillMdPath, 'utf8');
    const { frontmatter, body } = parseSkillMarkdown(raw);
    const styles = this.listStyles(skillName);

    return {
      name: frontmatter.name || skillName,
      description: frontmatter.description || '',
      skillDir,
      instructions: body,
      styles
    };
  }

  /**
   * Lists all available visual styles inside styles/<styleId>
   */
  listStyles(skillName = 'faceless-shorts') {
    const skillDir = this.getSkillPath(skillName);
    const stylesDir = path.join(skillDir, 'styles');
    if (!fs.existsSync(stylesDir)) return [];

    const out = [];
    for (const entry of fs.readdirSync(stylesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const styleId = entry.name;
      const styleDir = path.join(stylesDir, styleId);
      const styleMdPath = path.join(styleDir, 'STYLE.md');
      let title = styleId;
      let summary = '';
      if (fs.existsSync(styleMdPath)) {
        const lines = fs.readFileSync(styleMdPath, 'utf8').split(/\r?\n/);
        const h1 = lines.find((l) => l.startsWith('# '));
        if (h1) title = h1.replace(/^#\s+/, '').trim();
        const descLines = lines.slice(1, 6).filter((l) => l.trim() && !l.startsWith('#'));
        summary = descLines.join(' ').slice(0, 260);
      }
      const is3D = fs.existsSync(path.join(styleDir, 'example', 'vendor', 'three.module.js'));
      out.push({
        id: styleId,
        title,
        summary,
        is3D,
        styleSheetUrl: `/api/skills/${skillName}/styles/${styleId}/style-sheet.png`
      });
    }
    return out;
  }

  /**
   * Reads STYLE.md and key reference files from styles/<styleId>/example/
   * so the LLM knows the exact component kit, timing helpers, and shot structure.
   */
  loadStyleGuide(skillName = 'faceless-shorts', styleId = 'inside-out', includeExamples = true) {
    const skillDir = this.getSkillPath(skillName);
    const styleDir = path.join(skillDir, 'styles', styleId);
    if (!fs.existsSync(styleDir)) {
      throw new Error(`Style '${styleId}' does not exist in skill '${skillName}'`);
    }

    const styleMdPath = path.join(styleDir, 'STYLE.md');
    const styleMd = fs.existsSync(styleMdPath) ? fs.readFileSync(styleMdPath, 'utf8') : '';

    const exampleDir = path.join(styleDir, 'example');
    const exampleFiles = {};

    if (includeExamples && fs.existsSync(exampleDir)) {
      const candidates = [
        'script.json',
        'src/shots.js',
        'src/core/kit.js',
        'src/core/sets.js',
        'src/core/human.js',
        'src/core/look2d.js',
        'src/core/lib.js',
        'src/core/timing.js'
      ];
      for (const rel of candidates) {
        const full = path.join(exampleDir, rel);
        if (fs.existsSync(full)) {
          exampleFiles[rel] = fs.readFileSync(full, 'utf8');
        }
      }
    }

    return {
      skillName,
      styleId,
      styleDir,
      exampleDir,
      styleMd,
      exampleFiles
    };
  }
}
