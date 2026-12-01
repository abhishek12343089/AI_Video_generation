import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const SkillFrontmatterSchema = z.object({
  name: z.string().min(1, 'Skill name is required in SKILL.md frontmatter'),
  description: z.string().min(1, 'Skill description is required in SKILL.md frontmatter')
});

/**
 * Parses YAML frontmatter from SKILL.md
 */
export function parseSkillMarkdown(rawContent) {
  const match = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: rawContent.trim() };
  }
  const yamlBlock = match[1];
  const body = match[2].trim();
  const frontmatter = {};
  for (const line of yamlBlock.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      frontmatter[key] = val;
    }
  }
  return { frontmatter, body };
}

/**
 * Validates a skill directory on disk (checks SKILL.md, scripts/, and styles/)
 */
export function validateSkillDirectory(skillDir) {
  const errors = [];
  const warnings = [];

  if (!fs.existsSync(skillDir) || !fs.statSync(skillDir).isDirectory()) {
    return { valid: false, errors: [`Skill directory does not exist: ${skillDir}`], warnings };
  }

  const skillMdPath = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillMdPath)) {
    errors.push('Missing required SKILL.md at root of skill folder');
    return { valid: false, errors, warnings };
  }

  const rawMd = fs.readFileSync(skillMdPath, 'utf8');
  const { frontmatter, body } = parseSkillMarkdown(rawMd);
  const fmResult = SkillFrontmatterSchema.safeParse(frontmatter);
  if (!fmResult.success) {
    for (const issue of fmResult.error.issues) {
      errors.push(`SKILL.md frontmatter error: ${issue.message}`);
    }
  }

  // Check scripts folder (for video skills like faceless-shorts)
  const scriptsDir = path.join(skillDir, 'scripts');
  const foundScripts = [];
  if (fs.existsSync(scriptsDir) && fs.statSync(scriptsDir).isDirectory()) {
    for (const file of ['voice.py', 'words.py', 'estimate.py', 'new_video.sh', 'setup.sh']) {
      if (fs.existsSync(path.join(scriptsDir, file))) {
        foundScripts.push(file);
      } else {
        warnings.push(`Optional/expected script missing: scripts/${file}`);
      }
    }
  }

  // Check styles folder
  const stylesDir = path.join(skillDir, 'styles');
  const styles = [];
  if (fs.existsSync(stylesDir) && fs.statSync(stylesDir).isDirectory()) {
    for (const entry of fs.readdirSync(stylesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const styleId = entry.name;
      const stylePath = path.join(stylesDir, styleId);
      const hasStyleMd = fs.existsSync(path.join(stylePath, 'STYLE.md'));
      const hasStyleSheet = fs.existsSync(path.join(stylePath, 'style-sheet.png'));
      const hasExample = fs.existsSync(path.join(stylePath, 'example', 'index.html'));
      const hasCapture = fs.existsSync(path.join(stylePath, 'example', 'tools', 'capture.mjs'));

      if (!hasStyleMd) errors.push(`Style '${styleId}' is missing STYLE.md`);
      if (!hasExample) warnings.push(`Style '${styleId}' is missing example/index.html`);

      styles.push({
        id: styleId,
        hasStyleMd,
        hasStyleSheet,
        hasExample,
        hasCapture,
        is3D: ['deep-dive', 'night-file', 'tall-tale'].includes(styleId) ||
              fs.existsSync(path.join(stylePath, 'example', 'vendor', 'three.module.js'))
      });
    }
  }

  return {
    valid: errors.length === 0,
    name: frontmatter.name || path.basename(skillDir),
    description: frontmatter.description || '',
    bodyLength: body.length,
    scripts: foundScripts,
    styles,
    errors,
    warnings
  };
}
