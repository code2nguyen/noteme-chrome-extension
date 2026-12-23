import { DRIVE_SCOPE, DriveAuth, DriveError, DriveFailure } from './drive-client';

/** How long Chrome has to give a token it needs to ask nobody for, in ms. Without a connection it may not answer. */
const SILENT_TIME = 15_000;

const IDENTITY: chrome.permissions.Permissions = { permissions: ['identity'] };

/**
 * Access to Google Drive through Chrome, which keeps the account and its tokens: Noteme stores none. Its permission is
 * optional, and asked for by the first click on Connect only (Chrome shows nothing for it: Google's own window asks).
 * Who asks for what is in the manifest (`oauth2`).
 */
export class ChromeDriveAuth implements DriveAuth {
  /** Outside the extension (`ng serve`) there is no account to ask. */
  static available(): boolean {
    return typeof chrome !== 'undefined' && !!chrome.permissions?.request && !!chrome.runtime?.getManifest?.().oauth2;
  }

  /** Must run inside a click. */
  async allow(): Promise<void> {
    if (!(await chrome.permissions.request(IDENTITY))) {
      throw new DriveError('refused');
    }
  }

  /**
   * Google asks the user, in a window of its own, only when `ask` is set: the answer may never come, so whoever asks
   * must be able to stop waiting.
   */
  async token(ask = false): Promise<string> {
    if (!chrome.identity?.getAuthToken) {
      throw new DriveError('refused', 'no permission');
    }
    const asked = chrome.identity
      .getAuthToken({ interactive: ask })
      .catch((error: unknown) => Promise.reject(new DriveError(reasonOf(error), messageOf(error))));
    const { token, grantedScopes } = await (ask ? asked : Promise.race([asked, noAnswer()]));
    // Google's window lets the user untick what is asked.
    if (!token || (grantedScopes && !grantedScopes.includes(DRIVE_SCOPE))) {
      if (token) {
        await this.forget(token);
      }
      throw new DriveError('refused', 'not granted');
    }
    return token;
  }

  async forget(token: string): Promise<void> {
    await chrome.identity?.removeCachedAuthToken({ token });
  }

  /**
   * Chrome forgets the account chosen, and Noteme may not ask any more, on this computer. What Google granted is not
   * taken back: that would disconnect the user's other computers too.
   */
  async disconnect(): Promise<void> {
    try {
      await chrome.identity?.clearAllCachedAuthTokens();
    } finally {
      await chrome.permissions.remove(IDENTITY);
    }
  }
}

const noAnswer = () =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new DriveError('offline', 'no token')), SILENT_TIME));

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Chrome tells its reasons in words only. */
function reasonOf(error: unknown): DriveFailure {
  const message = messageOf(error);
  // Edge, Brave and others have the function without Google's accounts behind it; Chrome can be told not to sign in.
  if (/unsupported|not supported|not enabled|disabled|turned off/i.test(message)) {
    return 'unsupported';
  }
  if (/connection|network|internet|could not be loaded/i.test(message)) {
    return 'offline';
  }
  return /approve|granted|revoked|signed in|interaction required|denied|cancel/i.test(message) ? 'refused' : 'other';
}
