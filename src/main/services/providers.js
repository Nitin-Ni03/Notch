// Both providers implement the OpenAI chat completions SSE protocol.
// Pin origins in the main process. Never forward bearer headers on redirects.
class ChatProvider {
  constructor(base, model, key) {
    this.base = base;
    this.model = model;
    this.headers = { 'Content-Type': 'application/json' };
    if (key) this.headers.Authorization = 'Bearer ' + key;
  }

  async request(route, signal, body) {
    const response = await fetch(this.base + route, {
      headers: this.headers,
      redirect: 'error',
      signal,
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    }).catch(() => {
      throw new Error('Connection failed. Check the provider and network.');
    });
    if (!response.ok) {
      const code = await response.json().then(data => data?.error?.code).catch(() => null);
      if (code === 'insufficient_quota') throw new Error('OpenAI quota exhausted. Check API billing and project limits.');
      if (response.status === 401) throw new Error('API key rejected. Save a valid key in Settings > Privacy.');
      if (response.status === 403) throw new Error('Access denied. Check API key permissions and model access.');
      if (response.status === 404) throw new Error('Model unavailable. Check the model name and access.');
      if (response.status === 429) throw new Error('Request limit reached. Retry later or check API quota.');
      throw new Error('Provider HTTP ' + response.status + '. Check credentials, model and tool support.');
    }
    return response;
  }

  async check(signal) {
    const response = await this.request('/models', signal);
    const { data } = await response.json();
    if (!data?.some((m) => m.id === this.model || m.id === this.model + ':latest')) {
      throw new Error('Model unavailable: ' + this.model);
    }
  }

  async generate(messages, tools, signal, onText) {
    const response = await this.request('/chat/completions', signal, {
      model: this.model,
      stream: true,
      messages,
      ...this.options,
      ...(tools.length && { tools }),
    });
    let buffer = '',
      text = '',
      usage,
      ended = false,
      bytes = 0;
    const calls = new Map();
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > 4000000) throw new Error('Stream too large');
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') {
          ended = true;
          break;
        }
        let part;
        try {
          part = JSON.parse(data);
        } catch {
          throw new Error('Invalid provider response');
        }
        if (part.error) throw new Error('Provider interrupted generation');
        if (part.usage) usage = { tokens: part.usage.total_tokens };
        const choice = part.choices?.[0];
        if (choice?.finish_reason === 'length') throw new Error('Model reached its response limit');
        const delta = choice?.delta;
        if (typeof delta?.content === 'string') {
          text += delta.content;
          if (text.length > 32000) throw new Error('Response too long');
          onText(delta.content);
        }
        for (const call of delta?.tool_calls || []) {
          const entry = calls.get(call.index ?? 0) || { name: '', args: '' };
          entry.name += call.function?.name || '';
          entry.args += call.function?.arguments || '';
          calls.set(call.index ?? 0, entry);
        }
      }
      if (ended) break;
    }
    if (!ended || (!text && !calls.size)) throw new Error('Incomplete provider response');
    if (calls.size > 1) throw new Error('Request one desktop action at a time');
    return { text, usage, call: calls.get(0) };
  }
}
class Ollama extends ChatProvider {
  constructor(model) {
    super('http://127.0.0.1:11434/v1', model);
  }

  async check(signal) {
    // Ollama can proxy remote models. Only select locally stored models.
    const response = await fetch('http://127.0.0.1:11434/api/tags', { signal, redirect: 'error' }).catch(
      () => {
        throw new Error('Ollama unavailable. Run ollama serve.');
      },
    );
    if (!response.ok) throw new Error('Cannot read installed Ollama models');
    const { models } = await response.json();
    const entry = models?.find((m) => m.name === this.model || m.name === this.model + ':latest');
    if (!entry || entry.remote_model || entry.remote_host || /[-:]cloud$/i.test(entry.name)) {
      throw new Error('Install a local model with ollama pull ' + this.model);
    }
  }
}
class OpenAI extends ChatProvider {
  constructor(model, key) {
    if (!key) throw new Error('Add an OpenAI key in Settings → Privacy');
    super('https://api.openai.com/v1', model, key);
    this.options = { stream_options: { include_usage: true }, store: false };
  }
}
module.exports = { Ollama, OpenAI };
