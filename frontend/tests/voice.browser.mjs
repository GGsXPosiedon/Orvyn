// Start `py -3.12 tests/voice_browser_server.py` first, then `node frontend/tests/voice.browser.mjs`.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const origin = process.env.ORVYN_TEST_URL || 'http://127.0.0.1:18770';
const page = await browser.newPage();
const failures = [];
page.on('pageerror', error => failures.push(error.message));
try {
  await page.goto(origin + '/?scenario=long');
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.waitForTimeout(3500);
  assert.equal(await page.getByText('Hearing you…', {exact:true}).isVisible(), true, 'Speech must continue beyond 3 seconds');
  await page.getByText('I received your voice message automatically.', {exact:false}).waitFor({timeout:8000});
  assert.equal(await page.getByLabel('Describe the issue', {exact:true}).inputValue(), '');
  await page.goto(origin + '/?scenario=empty');
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.getByRole('alert').filter({hasText:'No speech was recognized'}).waitFor({timeout:5000});
  await page.goto(origin + '/?scenario=denied');
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Microphone access was denied'}).waitFor();
  await page.goto(origin + '/?scenario=guide');
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.getByRole('button', {name:'Cancel recording', exact:true}).click();
  await page.waitForTimeout(3500);
  assert.equal(await page.getByText('I received your voice message automatically.', {exact:false}).count(), 0);
  await page.getByRole('switch', {name:/Spoken replies/}).click();
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.getByText('Sarvam audio playback started', {exact:true}).waitFor({timeout:8000});
  await page.goto(origin + '/?scenario=guide');
  await page.getByRole('button', {name:'Control Mode', exact:true}).click();
  await page.getByRole('button', {name:'Voice input', exact:true}).click();
  await page.getByText('Your task is prepared.', {exact:false}).waitFor({timeout:7000});
  const metrics = await (await page.request.get(origin + '/metrics')).json();
  assert.equal(metrics.control.length, 0, 'Voice preparation must not start computer control');
  assert.ok(metrics.speech.length > 0, 'Reply audio must use the Sarvam backend');
  assert.deepEqual(failures, []);
  console.log('PASS: continuous speech, 3-second silence, empty/denied/cancel, automatic send/prepare, Sarvam playback');
} finally { await browser.close(); }
