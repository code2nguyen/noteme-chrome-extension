import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChromeDriveAuth } from './drive-auth';
import { DRIVE_SCOPE } from './drive-client';

/** Chrome's own words (chrome/browser/extensions/api/identity), as its builds have them. */
const REASONS = {
  'The user did not approve access.': 'refused',
  'OAuth2 not granted or revoked.': 'refused',
  'The user is not signed in.': 'refused',
  'The user turned off browser signin': 'unsupported',
  'Function unsupported.': 'unsupported',
  'Identity API is disabled in incognito windows.': 'unsupported',
  'Authorization page could not be loaded.': 'offline',
  'OAuth2 request failed: Connection failed (-106).': 'offline',
  'OAuth2 request failed: access_denied': 'refused',
  'Invalid OAuth2 Client ID.': 'other',
};

function chromeWith(getAuthToken: (details: { interactive: boolean }) => Promise<object>) {
  const identity = {
    getAuthToken: vi.fn(getAuthToken),
    removeCachedAuthToken: vi.fn(async () => undefined),
    clearAllCachedAuthTokens: vi.fn(async () => undefined),
  };
  const permissions = { request: vi.fn(async () => true), remove: vi.fn(async () => true) };
  vi.stubGlobal('chrome', { identity, permissions });
  return { identity, permissions };
}

describe('access to Google Drive', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says why there is none', async () => {
    for (const [message, reason] of Object.entries(REASONS)) {
      chromeWith(() => Promise.reject(new Error(message)));
      await expect(new ChromeDriveAuth().token(), message).rejects.toMatchObject({ reason });
    }
  });

  it('asks the user only when told to', async () => {
    const { identity } = chromeWith(async () => ({ token: 'token', grantedScopes: [DRIVE_SCOPE] }));
    const auth = new ChromeDriveAuth();
    expect(await auth.token()).toBe('token');
    expect(identity.getAuthToken).toHaveBeenLastCalledWith({ interactive: false });
    await auth.token(true);
    expect(identity.getAuthToken).toHaveBeenLastCalledWith({ interactive: true });
  });

  it('does not wait for ever for a token nobody has to be asked for', async () => {
    vi.useFakeTimers();
    chromeWith(() => new Promise(() => undefined));
    const token = expect(new ChromeDriveAuth().token()).rejects.toMatchObject({ reason: 'offline' });
    await vi.advanceTimersByTimeAsync(20_000);
    await token;
    vi.useRealTimers();
  });

  it('is refused when what was asked is left out', async () => {
    const { identity } = chromeWith(async () => ({ token: 'token', grantedScopes: [] }));
    await expect(new ChromeDriveAuth().token(true)).rejects.toMatchObject({ reason: 'refused' });
    expect(identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: 'token' });
  });

  it('gives the permission back even when Chrome does not forget the account', async () => {
    const { identity, permissions } = chromeWith(async () => ({}));
    identity.clearAllCachedAuthTokens.mockRejectedValue(new Error('No'));
    await expect(new ChromeDriveAuth().disconnect()).rejects.toThrow('No');
    expect(permissions.remove).toHaveBeenCalled();
  });
});
