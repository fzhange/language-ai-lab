import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';

execFileSync('npm', ['run', 'build'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  stdio: 'pipe'
});
const html = await readFile(new URL('../dist/chrome-mv3/options.html', import.meta.url), 'utf8');
const { document } = parseHTML(html);

test('account login defaults to email verification code with a password fallback', () => {
  assert.ok(document.querySelector('#accCodeForm'));
  assert.ok(document.querySelector('#accOtpEmail'));
  assert.ok(document.querySelector('#accSendOtp'));
  assert.ok(document.querySelector('#accOtpVerify'));
  assert.ok(document.querySelector('#accOtpVerify')?.hasAttribute('hidden'));
  assert.ok(document.querySelector('#accOtpCode'));
  assert.ok(document.querySelector('#accVerifyOtp'));
  assert.ok(document.querySelector('#accTogglePassword'));
  assert.ok(document.querySelector('#accPasswordForm')?.hasAttribute('hidden'));
  assert.ok(document.querySelector('#accEmail'));
  assert.ok(document.querySelector('#accPassword'));
  assert.ok(document.querySelector('#accSignIn'));
  assert.ok(document.querySelector('#accSignUp'));
  assert.ok(document.querySelector('#accMsg'));
});
