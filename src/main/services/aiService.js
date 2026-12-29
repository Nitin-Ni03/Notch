/* ============================================================================
 * Win-Notch 2.0 — AI Service Interface Boundary (Phase 1+2 Preparation)
 *
 * Prepares provider configuration, DPAPI-encrypted credential status, and
 * clean main-process request contracts for Cloud (OpenAI-compatible) and
 * Local (Ollama) providers. Full provider inference ships in a dedicated AI phase.
 * ========================================================================== */

class AiService {
  constructor({ storeService, secureSettings, logger }) {
    this.storeService = storeService;
    this.secureSettings = secureSettings;
    this.logger = logger;
    this.secretKeyName = 'ai_cloud_api_key';
  }

  getStatus() {
    const settings = this.storeService.getSettings();
    const keyStatus = this.secureSettings.getStatus(this.secretKeyName);

    return {
      phase: 'interface-prepared',
      provider: settings.aiProvider || 'local',
      localOnlyMode: settings.localOnlyMode !== false,
      local: {
        baseUrl: settings.aiLocalBaseUrl || 'http://127.0.0.1:11434',
        model: settings.aiLocalModel || 'llama3.2',
      },
      cloud: {
        baseUrl: settings.aiCloudBaseUrl || 'https://api.openai.com/v1',
        model: settings.aiCloudModel || 'gpt-4o-mini',
        hasApiKey: keyStatus.hasSecret,
        maskedPreview: keyStatus.maskedPreview,
        encryptionAvailable: keyStatus.encryptionAvailable,
      },
      capabilities: [
        { id: 'chat', label: 'Assistant Chat', ready: false },
        { id: 'summarize-clipboard', label: 'Summarize Clipboard', ready: false },
        { id: 'summarize-notes', label: 'Summarize Notes', ready: false },
        { id: 'generate-tasks', label: 'Generate Tasks', ready: false },
      ],
    };
  }

  setCloudApiKey(plainValue) {
    const res = this.secureSettings.setSecret(this.secretKeyName, plainValue);
    if (this.logger) {
      this.logger.info('ai', res.ok ? 'Updated encrypted cloud AI API key' : 'Rejected cloud AI API key update');
    }
    return {
      ok: res.ok,
      error: res.error || null,
      status: this.getStatus(),
    };
  }

  clearCloudApiKey() {
    this.secureSettings.deleteSecret(this.secretKeyName);
    return {
      ok: true,
      status: this.getStatus(),
    };
  }

  /**
   * Prepared request contract — explicitly reports capability boundary rather
   * than returning fabricated dummy AI outputs.
   */
  preparePrompt(payload) {
    const settings = this.storeService.getSettings();
    const provider = settings.aiProvider || 'local';
    if (provider === 'cloud' && settings.localOnlyMode !== false) {
      return {
        ok: false,
        code: 'LOCAL_ONLY_PRIVACY_GUARD',
        message: 'Local-Only Privacy mode is enabled. Disable it in Settings → Privacy to allow cloud AI requests.',
      };
    }

    const prompt = payload && typeof payload.prompt === 'string' ? payload.prompt.trim().slice(0, 4000) : '';
    if (!prompt) {
      return { ok: false, code: 'EMPTY_PROMPT', message: 'Enter a prompt first.' };
    }

    return {
      ok: false,
      code: 'AI_PROVIDER_INTERFACE_READY',
      message: `AI interface is prepared (${provider === 'cloud' ? 'Cloud OpenAI-compatible' : 'Local Ollama'} configured). Provider inference execution connects in the AI phase.`,
      status: this.getStatus(),
    };
  }
}

module.exports = {
  AiService,
};
