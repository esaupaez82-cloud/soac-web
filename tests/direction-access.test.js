import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, requireDirection } from '../lib/m02-session.js';

const env = {
  SOAC_M02_RENDER_PRODUCTION: 'true',
  SOAC_M02_PRODUCTION_ENABLED: 'true',
  SOAC_M02_PRODUCTION_WRITES_ENABLED: 'true',
  SOAC_M02_DATABASE_URL: 'fixture',
  SOAC_FIREBASE_ADMIN_JSON: 'fixture',
  SOAC_M02_ORIGIN: 'https://fixture.invalid',
  SOAC_M02_READER_UIDS: 'owner,reader',
  SOAC_M02_EDITOR_UIDS: 'editor'
};
const session = createSession({env, firebase: async () => ({
  async verifySessionCookie(token, revoke) {
    assert.equal(revoke, true);
    if (token === 'revoked') throw Object.assign(new Error('revoked'), { code: 'auth/session-cookie-revoked' });
    return { uid:token, email_verified:token!=='unverified', firebase:{sign_in_provider:'google.com'} };
  }
})});
const request = token => ({headers:{cookie:token ? '__Host-soac_session='+token : ''}});

test('Direction accepts only its configured individual account', async () => {
  assert.equal((await requireDirection(session,'owner',request('owner'))).uid,'owner');
  await assert.rejects(requireDirection(session,'owner',request('reader')), {status:403});
  await assert.rejects(requireDirection(session,'owner',request('editor')), {status:403});
});

test('Direction rejects anonymous, revoked and missing owner configuration', async () => {
  await assert.rejects(requireDirection(session,'owner',request()), {status:401});
  await assert.rejects(requireDirection(session,'owner',request('revoked')), {status:401});
  await assert.rejects(requireDirection(session,'',request('owner')), {status:503});
});
