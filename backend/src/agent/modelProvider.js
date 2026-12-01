import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';

/**
 * Provides a common interface for Google Gemini (primary) and GLM (OpenAI-compatible fallback).
 * Supports multi-turn conversation history, tool/function declarations, and multimodal frame inspection.
 */
export class ModelProvider {
  constructor(options = {}) {
    this.provider = (options.provider || process.env.LLM_PROVIDER || 'gemini').toLowerCase();
    this.geminiApiKey = options.geminiApiKey || process.env.GEMINI_API_KEY || '';
    this.geminiModel = options.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';

    this.glmApiKey = options.glmApiKey || process.env.GLM_API_KEY || '';
    this.glmBaseUrl = options.glmBaseUrl || process.env.GLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4';
    this.glmModel = options.glmModel || process.env.GLM_MODEL || 'glm-4-flash';

    if (this.provider === 'gemini' && this.geminiApiKey) {
      this.genai = new GoogleGenAI({ apiKey: this.geminiApiKey });
    } else if (this.provider === 'glm' && this.glmApiKey) {
      this.openai = new OpenAI({ apiKey: this.glmApiKey, baseURL: this.glmBaseUrl });
    }
  }

  /**
   * Generates the next agent turn (text and/or tool calls)
   */
  async generateTurn({ systemInstruction, contents, toolDeclarations, temperature = 0.4 }) {
    if (this.provider === 'glm') {
      return this._callGlm({ systemInstruction, contents, toolDeclarations, temperature });
    }
    return this._callGemini({ systemInstruction, contents, toolDeclarations, temperature });
  }

  async _callGemini({ systemInstruction, contents, toolDeclarations, temperature }) {
    if (!this.geminiApiKey) {
      throw new Error('GEMINI_API_KEY is missing. Set GEMINI_API_KEY in backend/.env or pass it in the request.');
    }

    const config = {
      temperature,
      systemInstruction: systemInstruction || undefined,
      tools: toolDeclarations?.length ? [{ functionDeclarations: toolDeclarations }] : undefined
    };

    try {
      // Primary: official @google/genai SDK
      if (!this.genai) {
        this.genai = new GoogleGenAI({ apiKey: this.geminiApiKey });
      }
      const response = await this.genai.models.generateContent({
        model: this.geminiModel,
        contents,
        config
      });

      const candidate = response.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const textParts = parts.filter((p) => typeof p.text === 'string').map((p) => p.text);
      const functionCalls = parts
        .filter((p) => p.functionCall)
        .map((p) => ({
          name: p.functionCall.name,
          args: p.functionCall.args || {}
        }));

      return {
        rawParts: parts,
        text: textParts.join('\n').trim(),
        functionCalls
      };
    } catch (sdkErr) {
      // Automatic fallback to direct Gemini v1beta REST endpoint if SDK version encounters a format edge case
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.geminiModel}:generateContent?key=${this.geminiApiKey}`;
      const body = {
        systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
        contents,
        tools: toolDeclarations?.length ? [{ functionDeclarations: toolDeclarations }] : undefined,
        generationConfig: { temperature }
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini API Error (${res.status}): ${errText || sdkErr.message}`);
      }

      const data = await res.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const textParts = parts.filter((p) => typeof p.text === 'string').map((p) => p.text);
      const functionCalls = parts
        .filter((p) => p.functionCall)
        .map((p) => ({
          name: p.functionCall.name,
          args: p.functionCall.args || {}
        }));

      return {
        rawParts: parts,
        text: textParts.join('\n').trim(),
        functionCalls
      };
    }
  }

  async _callGlm({ systemInstruction, contents, toolDeclarations, temperature }) {
    if (!this.openai) {
      this.openai = new OpenAI({ apiKey: this.glmApiKey, baseURL: this.glmBaseUrl });
    }
    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }
    for (const msg of contents) {
      const text = (msg.parts || [])
        .map((p) => p.text || (p.functionResponse ? JSON.stringify(p.functionResponse) : ''))
        .filter(Boolean)
        .join('\n');
      messages.push({
        role: msg.role === 'model' ? 'assistant' : 'user',
        content: text || '...'
      });
    }

    const tools = (toolDeclarations || []).map((td) => ({
      type: 'function',
      function: {
        name: td.name,
        description: td.description,
        parameters: td.parameters
      }
    }));

    const completion = await this.openai.chat.completions.create({
      model: this.glmModel,
      messages,
      tools: tools.length ? tools : undefined,
      temperature
    });

    const choice = completion.choices?.[0]?.message;
    const functionCalls = (choice?.tool_calls || []).map((tc) => ({
      name: tc.function.name,
      args: JSON.parse(tc.function.arguments || '{}')
    }));

    const rawParts = [];
    if (choice?.content) rawParts.push({ text: choice.content });
    for (const fc of functionCalls) {
      rawParts.push({ functionCall: { name: fc.name, args: fc.args } });
    }

    return {
      rawParts,
      text: choice?.content || '',
      functionCalls
    };
  }
}
