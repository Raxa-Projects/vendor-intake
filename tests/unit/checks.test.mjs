import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../../src/js/vendor.js');

const SHA_V1 = 'a'.repeat(64), SHA_V2 = 'b'.repeat(64), EDITED = 'c'.repeat(64), CFG = 'd'.repeat(64);
const own = new Map([['site-safety-rules@1', SHA_V1], ['site-safety-rules@2', SHA_V2]]);
const ownAgreement = (id, v) => own.get(id + '@' + v) || null;
const sub = (over) => Object.assign({ configSha256: CFG,
  agreements: [{ id: 'site-safety-rules', name: 'Site safety rules', version: 2, sha256: SHA_V2, shownSha256: SHA_V2 }] }, over);

test('an untouched form passes every check against your own records', () => {
  const c = V.formChecks({ sub: sub(), sentConfigSha: CFG, ownAgreement });
  assert.deepEqual(c.map(x => [x.id, x.ok]), [['form', true], ['agreement:site-safety-rules', true]]);
  assert.equal(c[1].text, 'Site safety rules: the text they agreed to matches your version 2.');
});

test('agreement text edited in the form is caught, even when the version label looks right', () => {
  const s = sub({ agreements: [{ id: 'site-safety-rules', name: 'Site safety rules', version: 2, sha256: SHA_V2, shownSha256: EDITED }] });
  const c = V.formChecks({ sub: s, sentConfigSha: CFG, ownAgreement });
  assert.equal(c[1].ok, false);
  assert.match(c[1].text, /doesn't match your version 2\. Treat it as not agreed until they agree to your copy\./);
});

test('a changed form is flagged, and an old version is checked against that version', () => {
  const s = sub({ configSha256: EDITED, agreements: [{ id: 'site-safety-rules', name: 'Site safety rules', version: 1, sha256: SHA_V1, shownSha256: SHA_V1 }] });
  const c = V.formChecks({ sub: s, sentConfigSha: CFG, ownAgreement });
  assert.deepEqual(c.map(x => x.ok), [false, true]);
  assert.match(c[0].text, /changed after you sent it/);
});

test('a version you never saved counts as not agreed; older invites skip the form check', () => {
  const s = sub({ agreements: [{ id: 'site-safety-rules', name: 'Site safety rules', version: 9, sha256: SHA_V2, shownSha256: SHA_V2 }] });
  const c = V.formChecks({ sub: s, sentConfigSha: null, ownAgreement });
  assert.deepEqual(c.map(x => [x.id, x.ok]), [['agreement:site-safety-rules', false]]);
});

test('failed checks show on What\'s missing', () => {
  const checks = [{ id: 'form', ok: false, text: 'This form was changed after you sent it.' }, { id: 'agreement:x', ok: false, text: 'X: mismatch.' }, { id: 'agreement:y', ok: true, text: 'fine' }];
  const g = V.findGaps({ summary: { status: 'submitted', bank: { flagged: false, callbacks: [] }, acknowledged: [] }, submission: null, agreements: [], checks });
  assert.deepEqual(g.map(x => x.id), ['form-changed', 'agreement-changed']);
});

test('the vendor form ends with a final copy before the download, and the email size target leaves room', () => {
  const steps = V.stepsFor({ insurance: {} });
  assert.deepEqual(steps.slice(-3), ['sign', 'final', 'download']);
  assert.equal(steps.length, 10);
  assert.ok(V.EMAIL_SAFE_BYTES * 1.37 < 20 * 1024 * 1024, 'still under 20 MB after email encoding');
});
