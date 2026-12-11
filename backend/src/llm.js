const URL = 'https://api.groq.com/openai/v1/chat/completions';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// tokens-per-minute budget: set GROQ_TPM in .env to your real limit
const TPM = Number(process.env.GROQ_TPM || 6000);
const used = []; // { t: time, n: tokens } for the last 60s

const windowSum = () => {
  const now = Date.now();
  while (used.length && now - used[0].t > 60000) used.shift();
  return used.reduce((a, b) => a + b.n, 0);
};

async function waitForRoom(est) {
  while (used.length && windowSum() + est > TPM * 0.85) {
    const wait = Math.max(1000, used[0].t + 60000 - Date.now() + 500);
    console.log(`Pacing: waiting ${Math.ceil(wait / 1000)}s for token budget`);
    await sleep(Math.min(wait, 60000));
  }
}

export async function askJson(system, user, tries = 6) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY missing in backend/.env');

  const est = Math.ceil((system.length + user.length) / 3) + 800; // input + output/thinking guess

  for (let i = 0; i < tries; i++) {
    await waitForRoom(est);

    const model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
    const res = await fetch(URL, {
      method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: 1500,
        ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (res.status === 429 || res.status >= 500) {
      const secs = Math.ceil(Number(res.headers.get('retry-after')) || 15 * (i + 1));
      if (secs > 90) throw new Error(`Groq limit reached, resets in about ${Math.round(secs / 60)} min`);
      console.log(`Groq busy (${res.status}), waiting ${secs}s (try ${i + 1}/${tries})`);
      used.push({ t: Date.now(), n: Math.round(TPM * 0.5) }); // back off harder after a 429
      await sleep((secs + 1) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);

    const data = await res.json();
    used.push({ t: Date.now(), n: data.usage?.total_tokens ?? est });
    return JSON.parse(data.choices[0].message.content);
  }
  throw new Error('Groq rate limit, will retry on next sync');
}