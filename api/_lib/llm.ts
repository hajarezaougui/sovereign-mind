/**
 * Provider-agnostic LLM call. Gemini is primary, Groq is the fallback.
 * Keys come from server-side environment variables only.
 * Model names change often: if the configured model is refused (404), the code
 * asks the provider which models are available and picks a suitable one.
 */
export interface LlmOptions { attachment?: { mimeType: string; base64: string }; timeoutMs?: number; maxTokens?: number }
export interface LlmResult { provider: 'gemini' | 'groq'; model: string; text: string }

const GEMINI_DEFAULT = 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 25_000;

/** Returns the env value, treating PASTE_… placeholders as "not set". */
export function getKey(name: string): string | undefined {
  const v = (process.env[name] || '').trim();
  return v && !v.toUpperCase().startsWith('PASTE_') ? v : undefined;
}

let currentTimeout = TIMEOUT_MS;
async function withTimeout(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), currentTimeout);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
}

const errBody = async (res: Response) => (await res.text()).slice(0, 300);

// ── Gemini ────────────────────────────────────────────────────────────────
let geminiPicked: string | undefined;

async function pickGeminiModel(key: string): Promise<string | undefined> {
  const res = await withTimeout('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': key },
  });
  if (!res.ok) return undefined;
  const names: string[] = ((await res.json()).models ?? [])
    .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m: { name: string }) => m.name.replace(/^models\//, ''))
    .filter((n: string) => /^gemini-/.test(n) && !/tts|image|embed|live|audio|robotics|computer|custom|vision|preview-\d{2}-\d{2}/.test(n));
  const pool = names.filter((n) => /flash-lite/.test(n)).concat(names.filter((n) => /flash/.test(n) && !/lite/.test(n)), names);
  return pool.sort().reverse().find((n) => /flash-lite/.test(n)) ?? pool.find((n) => /flash/.test(n)) ?? names[0];
}

async function geminiRequest(key: string, model: string, system: string, user: string, o: LlmOptions): Promise<Response> {
  return withTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [
        ...(o.attachment ? [{ inlineData: { mimeType: o.attachment.mimeType, data: o.attachment.base64 } }] : []),
        { text: user },
      ] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: o.maxTokens ?? 4096 },
    }),
  });
}

async function callGemini(system: string, user: string, o: LlmOptions): Promise<LlmResult> {
  const key = getKey('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY not set');
  let model = geminiPicked || getKey('GEMINI_MODEL') || GEMINI_DEFAULT;
  let res = await geminiRequest(key, model, system, user, o);
  if (res.status === 404) {
    const alt = await pickGeminiModel(key);
    if (alt && alt !== model) { model = alt; res = await geminiRequest(key, model, system, user, o); if (res.ok) geminiPicked = model; }
  }
  if (!res.ok) throw new Error(`Gemini ${res.status} (model ${model}): ${await errBody(res)}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  if (!text) throw new Error('Gemini empty response');
  return { provider: 'gemini', model, text };
}

// ── Groq ──────────────────────────────────────────────────────────────────
let groqPicked: string | undefined;

async function pickGroqModel(key: string): Promise<string | undefined> {
  const res = await withTimeout('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) return undefined;
  const ids: string[] = ((await res.json()).data ?? []).map((m: { id: string }) => m.id)
    .filter((id: string) => !/whisper|tts|guard|embed|distil|compound|orpheus|playai|safeguard|vision/.test(id));
  for (const re of [/gpt-oss-120b/, /llama-3\.3-70b/, /llama-4/, /qwen/, /gpt-oss/, /llama-3\.1/]) {
    const hit = ids.find((id) => re.test(id));
    if (hit) return hit;
  }
  return ids[0];
}

async function groqRequest(key: string, model: string, system: string, user: string, o: LlmOptions): Promise<Response> {
  return withTimeout('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, temperature: 0.3, max_tokens: o.maxTokens ?? 4096, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
}

async function callGroq(system: string, user: string, o: LlmOptions): Promise<LlmResult> {
  if (o.attachment) throw new Error('Groq cannot read PDF attachments (text only)');
  const key = getKey('GROQ_API_KEY');
  if (!key) throw new Error('GROQ_API_KEY not set');
  let model = groqPicked || getKey('GROQ_MODEL') || (await pickGroqModel(key)) || '';
  if (!model) throw new Error('Groq: no usable model found for this key');
  let res = await groqRequest(key, model, system, user, o);
  if (res.status === 404) {
    const alt = await pickGroqModel(key);
    if (alt && alt !== model) { model = alt; res = await groqRequest(key, model, system, user, o); if (res.ok) groqPicked = model; }
  }
  if (!res.ok) throw new Error(`Groq ${res.status} (model ${model}): ${await errBody(res)}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error('Groq empty response');
  return { provider: 'groq', model, text };
}

export async function callLlm(system: string, user: string, o: LlmOptions = {}): Promise<LlmResult> {
  currentTimeout = o.timeoutMs ?? TIMEOUT_MS;
  const order = (process.env.LLM_PROVIDER_ORDER || 'gemini,groq').split(',').map((s) => s.trim());
  const errors: string[] = [];
  for (const p of order) {
    try {
      if (p === 'gemini') return await callGemini(system, user, o);
      if (p === 'groq') return await callGroq(system, user, o);
    } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  }
  throw new Error(errors.length ? errors.join(' | ') : 'No LLM provider configured');
}
