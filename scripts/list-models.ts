/** Lists model names your keys can actually use:  npm run list:models */
async function show(title: string, url: string, headers: Record<string, string>, pick: (d: any) => string[]) {
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) { console.log(`${title}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`); return; }
    console.log(`${title}:\n  ` + pick(await res.json()).join('\n  '));
  } catch (e) { console.log(`${title}: ${e instanceof Error ? e.message : e}`); }
}
if (process.env.GEMINI_API_KEY) {
  await show('Gemini (use the part after "models/")', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    { 'x-goog-api-key': process.env.GEMINI_API_KEY },
    (d) => (d.models ?? []).filter((m: any) => m.supportedGenerationMethods?.includes('generateContent')).map((m: any) => m.name));
} else console.log('GEMINI_API_KEY not set');
if (process.env.GROQ_API_KEY) {
  await show('Groq', 'https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    (d) => (d.data ?? []).map((m: any) => m.id));
} else console.log('GROQ_API_KEY not set');
