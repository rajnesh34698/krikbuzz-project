import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test('guest live match, scorecard, filters, accessible dialog and responsive layout', async ({ page }, info) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.connection')).toContainText('You’re live');
  await expect(page.locator('.delivery').first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('India');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('tab', { name: 'Scorecard' }).click();
  await expect(page.getByRole('columnheader', { name: 'Batter', exact: true }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Match info' }).click();
  await expect(page.getByRole('heading', { name: 'A match that never sleeps.' })).toBeVisible();
  await page.getByRole('tab', { name: 'Commentary' }).click();
  await page.getByLabel('Filter commentary').selectOption('boundaries');
  for (const chip of await page.locator('.delivery .ball-chip').all()) expect(['4', '6']).toContain(await chip.textContent());
  await page.getByLabel('Filter commentary').selectOption('all');
  await page.getByRole('button', { name: 'Sign in to predict' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  mkdirSync('artifacts', { recursive: true });
  await page.screenshot({ path: `artifacts/${info.project.name}.png`, fullPage: true, animations: 'disabled' });
});

test('signup, grounded Q&A, prediction, realtime chat and abuse rejection', async ({ page, context }) => {
  await page.goto('/');
  const observer = await context.newPage(); await observer.goto('/');
  await expect(page.locator('.connection')).toContainText('You’re live');
  await page.getByRole('button', { name: /Join the stands/ }).click();
  await page.getByLabel('Your name').fill('Browser Fan');
  await page.getByLabel('Email address').fill(`browser-${Date.now()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('Browser-Password-42');
  await page.getByRole('button', { name: 'Create free account' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('button', { name: 'Who is the top scorer?', exact: true }).click();
  await expect(page.locator('.answer')).toContainText(/top scorer|No batter/);
  await expect(page.locator('.answer')).toContainText('Stored match data');
  let predicted = false;
  for (let attempt = 0; attempt < 3 && !predicted; attempt++) {
    await page.getByRole('button', { name: /6–10 Building/ }).click();
    await page.getByRole('button', { name: 'Lock my prediction' }).click();
    try { await expect(page.locator('.predictions .saved')).toBeVisible({ timeout: 1500 }); predicted = true; }
    catch { /* Window can close on a delivery; retry the next available one. */ }
  }
  expect(predicted).toBe(true);
  const message = `A brilliant match ${Date.now()}`;
  await page.getByLabel('Chat message', { exact: true }).fill(message); await page.getByRole('button', { name: 'Send chat message' }).click();
  await expect(observer.locator('.chat-message').filter({ hasText: message })).toBeVisible();
  await page.getByLabel('Chat message', { exact: true }).fill('fuck you'); await page.getByRole('button', { name: 'Send chat message' }).click();
  await expect(page.locator('.chat-panel .error')).toContainText('blocked');
  await expect(observer.locator('.chat-message').filter({ hasText: 'fuck you' })).toHaveCount(0);
  await page.getByLabel('Ask a question about this match').fill('What is the weather tomorrow?');
  await page.getByRole('button', { name: 'Ask the match', exact: true }).click();
  await expect(page.locator('.answer')).toContainText('don’t have data');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: /Join the stands/ })).toBeVisible();
  await observer.close();
});

test('production app reloads offline and reconnects without delivery gaps', async ({ page, context }) => {
  await page.goto('/'); await expect(page.locator('.connection')).toContainText('You’re live');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz:score'))?.seq || 0)).toBeGreaterThan(0);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz:score')).seq);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('India');
  await expect(page.locator('.connection')).toContainText('Offline');
  await expect(page.locator('.big-score').first()).toBeVisible();
  await page.waitForTimeout(1800); // Allow several real simulator deliveries while disconnected.
  await context.setOffline(false);
  await expect(page.locator('.connection')).toContainText('You’re live', { timeout: 15000 });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz:score'))?.seq || 0)).toBeGreaterThan(before + 2);
  const seqs = await page.evaluate(() => JSON.parse(localStorage.getItem('krikbuzz:score')).balls.map(b => b.seq));
  expect(seqs.slice(1).every((seq, index) => seq === seqs[index] + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('voice fallback and opt-in foreground wicket alert controls', async ({ page, browserName }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.SpeechRecognition = class {
      start() { this.onresult({ results: [[{ transcript: 'What is the run rate?' }]] }); this.onend(); }
      stop() { this.onend(); }
      abort() {}
    };
  });
  await page.getByRole('button', { name: 'Use voice input' }).click();
  await expect(page.getByLabel('Ask a question about this match')).toHaveValue('What is the run rate?');
  await expect(page.getByRole('button', { name: 'Use voice input' })).toBeVisible();
  await page.evaluate(() => {
    if ('Notification' in window) Object.defineProperty(Notification, 'requestPermission', { value: async () => 'granted', configurable: true });
  });
  await page.getByRole('button', { name: 'Enable wicket notifications' }).click();
  await expect(page.locator('.toast')).toContainText(/alerts are on|unavailable/);
});

test('microphone and notification permission failures remain recoverable', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.evaluate(() => {
    window.SpeechRecognition = class { start() { throw new Error('Permission denied'); } abort() {} };
    if ('Notification' in window) Object.defineProperty(Notification, 'requestPermission', {
      value: async () => { throw new Error('Permission denied'); }, configurable: true,
    });
  });
  await page.getByRole('button', { name: 'Use voice input' }).click();
  await expect(page.locator('.ask-panel .error')).toContainText('Microphone unavailable');
  await page.getByLabel('Ask a question about this match').fill('What is the score?');
  await expect(page.getByRole('button', { name: 'Use voice input' })).toBeVisible();
  await page.getByRole('button', { name: 'Enable wicket notifications' }).click();
  await expect(page.locator('.toast')).toContainText(/unavailable/i);
  await expect(page.getByRole('button', { name: 'Enable wicket notifications' })).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
