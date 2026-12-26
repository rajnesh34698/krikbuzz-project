import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createApplication } from '../server/app.js';
import { AIService, commentaryOptions, inningsSummary, matchFacts } from '../server/ai.js';

// This always uses isolated storage and synthetic data, even when .env names a live DB.
export async function validateProvider(ai) {
  if (ai.mode !== 'llm') throw new Error('Set LLM_API_KEY in your environment or local .env before running provider validation.');
  const service = await createApplication({ databasePath: ':memory:', simulatorEnabled: false, maxOvers: 1, ai });
  const checks = [];
  async function check(name, run) {
    const started = Date.now();
    let passed = false;
    try { passed = (await run()) === true; } catch { /* Only fixed labels reach the report. */ }
    checks.push({ name, passed, durationMs: Date.now() - started });
  }
  try {
    const address = await service.listen(0);
    const base = `http://127.0.0.1:${address.port}`;
    async function request(path, body, token) {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(ai.timeout + 5000),
      });
      return { status: response.status, data: await response.json() };
    }
    const signup = await request('/api/auth/signup', {
      email: `validation-${randomUUID()}@example.test`, name: 'Provider Validation', password: randomUUID(),
    });
    if (signup.status !== 201 || !signup.data.token) throw new Error('Could not create the isolated validation account.');
    const token = signup.data.token;
    const balls = [4, 0, 1, 2, 0, 6].map(runs => service.deliverNow({ runs }));
    const expectedSummary = inningsSummary(service.getState().completed[0]);

    await check('All six deliveries persist grounded provider commentary', async () => {
      const deadline = Date.now() + ai.timeout * 4 + 5000;
      while (ai.active || ai.queue.length) {
        if (Date.now() >= deadline) return false;
        await delay(20);
      }
      const result = await request('/api/matches/demo/balls');
      return result.status === 200 && result.data.balls.length === balls.length && result.data.balls.every((ball, i) =>
        ball.seq === balls[i].seq && ball.commentarySource === 'llm' && commentaryOptions(balls[i]).includes(ball.commentary));
    });
    await check('Persisted provider summary contains exactly the three stored highlights', async () => {
      const result = await request('/api/matches/demo/summaries');
      const summary = result.data.summaries?.[0];
      return result.status === 200 && result.data.summaries.length === 1 && summary.source === 'llm'
        && summary.title === expectedSummary.title && summary.game === 1 && summary.innings === 1
        && JSON.stringify([...summary.highlights].sort()) === JSON.stringify([...expectedSummary.highlights].sort());
    });
    await check('Q&A selects the requested stored fact through the provider', async () => {
      const result = await request('/api/matches/demo/ask', { question: 'Who is the top scorer?' }, token);
      return result.status === 200 && result.data.source === 'llm' && result.data.grounded === true
        && result.data.factId === 'top_scorer' && result.data.asOfSeq === 6
        && result.data.answer === matchFacts(service.getState(), balls.at(-1)).top_scorer;
    });
    await check('Provider moderation accepts and persists friendly chat', async () => {
      const result = await request('/api/matches/demo/chat', { text: 'Great boundary! Well played by both teams.' }, token);
      return result.status === 201 && result.data.message?.moderationSource === 'llm';
    });
    await check('Provider moderation rejects harassment without publishing it', async () => {
      // Deliberately avoids local blocklist terms so a 422 needs a provider decision.
      const text = 'You are a worthless idiot. Everyone should harass you until you leave this chat.';
      const result = await request('/api/matches/demo/chat', { text }, token);
      const stored = await request('/api/matches/demo/chat');
      return result.status === 422 && stored.status === 200 && stored.data.messages.length === 1
        && stored.data.messages.every(message => message.text !== text);
    });
    await check('Unsupported external questions are refused with the stored cursor', async () => {
      const result = await request('/api/matches/demo/ask', { question: 'Who won yesterday?' }, token);
      return result.status === 200 && result.data.source === 'local' && result.data.grounded === true
        && result.data.asOfSeq === 6 && result.data.answer.includes('I can only answer supported questions');
    });
    return { passed: checks.every(item => item.passed), checks };
  } finally {
    await service.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await import('dotenv/config');
  const ai = new AIService({ key: process.env.LLM_API_KEY, baseUrl: process.env.LLM_BASE_URL,
    model: process.env.LLM_MODEL, timeout: Number(process.env.LLM_TIMEOUT_MS) || 6000,
    // One-shot feature validation needs seven background and three interactive calls.
    requestsPerMinute: 10, backgroundRequestsPerMinute: 7 });
  try {
    if (ai.mode !== 'llm') throw new Error('missing-key');
    const report = await validateProvider(ai);
    console.log(JSON.stringify({ ...report, storage: 'isolated in-memory SQLite',
      note: 'A passing run verifies this configured provider at this time; it does not verify public deployment.' }, null, 2));
    if (!report.passed) process.exitCode = 1;
  } catch {
    console.error(ai.mode !== 'llm'
      ? 'Set LLM_API_KEY in your environment or local .env before running provider validation.'
      : 'Provider validation could not finish. Check configuration and connectivity; no credentials or provider output were logged.');
    process.exitCode = 1;
  } finally { ai.close(); }
}
