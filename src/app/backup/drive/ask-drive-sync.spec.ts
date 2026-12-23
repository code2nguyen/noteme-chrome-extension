import { afterEach, describe, expect, it, vi } from 'vitest';
import { askDriveSync, askWhenLookedAt } from './ask-drive-sync';

function setUp(record: string | undefined, visibilityState: string) {
  const page = Object.assign(new EventTarget(), { visibilityState });
  const sendMessage = vi.fn(async (_command: unknown): Promise<unknown> => undefined);
  const get = vi.fn(async (key: string) => (record ? { [key]: record } : {}));
  vi.stubGlobal('document', page);
  vi.stubGlobal('chrome', { runtime: { sendMessage }, storage: { local: { get } } });
  const show = (state: string) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { sendMessage, get, show };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('askWhenLookedAt', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for a sync now, and each time the tab is looked at again', async () => {
    const { sendMessage, show } = setUp('{"on":true}', 'visible');
    askWhenLookedAt();
    await settled();
    expect(sendMessage.mock.calls).toEqual([[{ noteme: 'drive-sync' }]]);
    show('hidden');
    await settled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    show('visible');
    await settled();
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it('asks nothing while the sync is off, nor of a tab opened out of sight', async () => {
    for (const record of [undefined, '{"on":false}']) {
      const { sendMessage } = setUp(record, 'visible');
      askWhenLookedAt();
      await settled();
      expect(sendMessage).not.toHaveBeenCalled();
    }
    const { get } = setUp('{"on":true}', 'hidden');
    askWhenLookedAt();
    await settled();
    expect(get).not.toHaveBeenCalled();
  });

  it('goes on when no worker answers', async () => {
    const { sendMessage } = setUp('{"on":true}', 'visible');
    sendMessage.mockRejectedValue(new Error('Could not establish connection. Receiving end does not exist.'));
    await expect(askDriveSync('keep')).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith({ noteme: 'drive-sync', many: 'keep' });
  });
});
