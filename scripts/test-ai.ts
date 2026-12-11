/**
 * Real-AI smoke test (no Supabase needed).
 *   npm run test:ai
 * Reads GEMINI_API_KEY / GROQ_API_KEY from .env.local and sends sample data
 * through the same LLM layer the API uses.
 */
import { callLlm, getKey } from '../api/_lib/llm';

const SYSTEM = `You are a strategic risk analyst assistant for holding groups.
Use ONLY the entities and events provided. Do not invent facts.
Reply with one JSON object: {"situation": string, "signals": string[], "recommendations": [{"title": string, "priority": "high"|"medium"|"low"}], "confidence": number, "limitations": string[]}`;

const input = {
  language: 'English',
  entities: [
    { id: 'h', name: 'Test Holding', sector: 'holding' },
    { id: 'b', name: 'Test Bank', sector: 'financial-services', riskScore: 0.4 },
    { id: 'i', name: 'Test Industrial', sector: 'industrial', riskScore: 0.6 },
  ],
  events: [{ headline: 'Oil price rises 12% after a supply cut', severity: 'elevated' }],
};

if (!getKey('GEMINI_API_KEY') && !getKey('GROQ_API_KEY')) {
  console.error('No key found. Open .env.local and replace PASTE_… with your GEMINI_API_KEY (and/or GROQ_API_KEY).');
  process.exit(1);
}
try {
  const t0 = Date.now();
  const r = await callLlm(SYSTEM, JSON.stringify(input));
  console.log(`OK — provider: ${r.provider}, model: ${r.model}, ${Date.now() - t0} ms\n`);
  console.log(JSON.stringify(JSON.parse(r.text), null, 2));
} catch (e) {
  console.error('FAILED:', e instanceof Error ? e.message : e);
  console.error('Check the key, the model name (GEMINI_MODEL / GROQ_MODEL) and your quota.');
  process.exit(1);
}
