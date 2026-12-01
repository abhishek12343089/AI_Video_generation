import { fileStore } from '../storage/fileStore.js';

/**
 * Maintains conversation history, project state, and tool execution results
 * without requiring MongoDB.
 */
export class ContextManager {
  constructor(projectId, initialProjectState = {}) {
    this.projectId = projectId;
    const saved = fileStore.getConversation(projectId);

    this.messages = saved?.messages || [];
    this.toolLogs = saved?.toolLogs || [];
    this.projectState = {
      projectId,
      skillName: 'faceless-shorts',
      styleId: 'deep-dive',
      topic: '',
      durationSec: 35,
      voice: 'am_michael',
      voiceMode: 'ai_voice', // 'ai_voice' | 'own_recording' | 'captions_only'
      music: 'bed',          // 'bed' | 'tension' | 'none'
      stage: 'intake',       // 'intake' | 'planning' | 'awaiting_approval' | 'building' | 'qa' | 'completed' | 'failed'
      plan: null,
      projectDir: null,
      qaPassed: false,
      qaNotes: [],
      artifacts: {
        scriptJson: null,
        shotsJs: null,
        contactSheetUrl: null,
        videoUrl: null,
        coverFrameUrl: null
      },
      ...(saved?.projectState || {}),
      ...initialProjectState
    };
  }

  getState() {
    return this.projectState;
  }

  updateState(patch) {
    this.projectState = {
      ...this.projectState,
      ...patch,
      artifacts: {
        ...(this.projectState.artifacts || {}),
        ...(patch.artifacts || {})
      }
    };
    this.persist();
    return this.projectState;
  }

  addUserMessage(text, inlineImages = []) {
    const parts = [{ text }];
    for (const img of inlineImages) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType || 'image/jpeg',
          data: img.base64Data
        }
      });
    }
    this.messages.push({ role: 'user', parts });
    this.persist();
  }

  addModelTurn(parts) {
    this.messages.push({ role: 'model', parts });
    this.persist();
  }

  addToolResponseTurn(functionResponses, inlineImages = []) {
    const parts = functionResponses.map((fr) => ({
      functionResponse: {
        name: fr.name,
        response: fr.response
      }
    }));
    // If a tool returned a contact sheet or rendered frame for Gemini Vision QA, attach it inline
    for (const img of inlineImages) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType || 'image/jpeg',
          data: img.base64Data
        }
      });
    }
    this.messages.push({ role: 'user', parts });
    this.persist();
  }

  logToolExecution(entry) {
    this.toolLogs.push({
      timestamp: new Date().toISOString(),
      ...entry
    });
    this.persist();
  }

  persist() {
    // Strip huge base64 blobs when saving to disk so db.json stays compact
    const compactMessages = this.messages.map((m) => ({
      role: m.role,
      parts: (m.parts || []).map((p) => {
        if (p.inlineData) {
          return { text: `[Attached Rendered Frame Image: ${p.inlineData.mimeType}]` };
        }
        return p;
      })
    }));

    fileStore.saveConversation(this.projectId, {
      messages: compactMessages,
      toolLogs: this.toolLogs,
      projectState: this.projectState
    });

    fileStore.saveProject({
      id: this.projectId,
      topic: this.projectState.topic,
      styleId: this.projectState.styleId,
      voice: this.projectState.voice,
      voiceMode: this.projectState.voiceMode,
      music: this.projectState.music,
      stage: this.projectState.stage,
      plan: this.projectState.plan,
      projectDir: this.projectState.projectDir,
      qaPassed: this.projectState.qaPassed,
      qaNotes: this.projectState.qaNotes,
      artifacts: this.projectState.artifacts,
      toolLogs: this.toolLogs.slice(-30)
    });
  }
}
