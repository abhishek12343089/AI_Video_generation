import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { validateSkillDirectory } from './skillValidator.js';
import { SkillLoader } from './skillLoader.js';

export class SkillManager {
  constructor(skillsRootDir) {
    this.skillsRootDir = skillsRootDir;
    fs.mkdirSync(this.skillsRootDir, { recursive: true });
    this.loader = new SkillLoader(this.skillsRootDir);
  }

  /**
   * Lists all installed skills and their validation status
   */
  listInstalledSkills() {
    if (!fs.existsSync(this.skillsRootDir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(this.skillsRootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(this.skillsRootDir, entry.name);
      const validation = validateSkillDirectory(skillDir);
      const styles = this.loader.listStyles(entry.name);
      results.push({
        id: entry.name,
        ...validation,
        styles
      });
    }
    return results;
  }

  /**
   * Installs a skill from an uploaded .zip file
   */
  installFromZip(zipFilePath) {
    const zip = new AdmZip(zipFilePath);
    const tempExtractDir = path.join(this.skillsRootDir, `_tmp_${Date.now()}`);
    fs.mkdirSync(tempExtractDir, { recursive: true });

    try {
      zip.extractAllTo(tempExtractDir, true);

      // Determine whether the zip had a top-level folder (e.g., faceless-shorts/SKILL.md)
      let candidateDir = tempExtractDir;
      if (!fs.existsSync(path.join(candidateDir, 'SKILL.md'))) {
        const subdirs = fs.readdirSync(tempExtractDir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('__MACOSX') && !d.name.startsWith('.'));
        if (subdirs.length === 1 && fs.existsSync(path.join(tempExtractDir, subdirs[0].name, 'SKILL.md'))) {
          candidateDir = path.join(tempExtractDir, subdirs[0].name);
        }
      }

      const validation = validateSkillDirectory(candidateDir);
      if (!validation.valid) {
        throw new Error(`Invalid skill archive: ${validation.errors.join('; ')}`);
      }

      const targetDir = path.join(this.skillsRootDir, validation.name);
      if (fs.existsSync(targetDir)) {
        fs.rmSync(targetDir, { recursive: true, force: true });
      }
      fs.cpSync(candidateDir, targetDir, { recursive: true });
      return validateSkillDirectory(targetDir);
    } finally {
      fs.rmSync(tempExtractDir, { recursive: true, force: true });
    }
  }
}
