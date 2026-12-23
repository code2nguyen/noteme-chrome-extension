import { describe, expect, it, vi } from 'vitest';

import { BackupLabel, DriveClient } from './drive-client';

const holds = { notes: 40, papers: 30, others: 2, pictures: 10, plans: 4 };
const label: BackupLabel = { device: 'here', created: '2026-12-23T10:00:00.000Z', system: 'macOS', holds };
const properties = {
  ...{ noteme: 'backup', device: 'here', created: label.created, system: 'macOS' },
  ...{ notes: '40', papers: '30', others: '2', pictures: '10', plans: '4' },
};
const file = (id: string, change: object = {}) => ({ id, appProperties: { ...properties, ...change } });
const SESSION = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=1';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refusal = (status: number, reason: string) => json({ error: { errors: [{ reason }] } }, status);
const session = () => new Response('', { headers: { Location: SESSION } });
const none = () => json({ files: [] });

/** A client whose requests are answered in turn; null is a connection that fails. */
function drive(...answers: (Response | null)[]) {
  const asked: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  let tokens = 0;
  const auth = { token: vi.fn(async () => `token-${tokens}`), forget: vi.fn(async () => void tokens++) };
  const client = new DriveClient(
    auth,
    async (url, init) => {
      const headers = init?.headers as Record<string, string>;
      asked.push({ url: String(url), method: init?.method ?? 'GET', headers, body: init?.body });
      const answer = answers.shift();
      if (answer === undefined) throw new Error(`Not expected: ${String(url)}`);
      if (!answer) throw new TypeError('Failed to fetch');
      return answer;
    },
    async () => undefined,
  );
  return { client, asked, auth, left: answers };
}
const reason = (work: Promise<unknown>) =>
  work.then(
    () => 'worked',
    (error: { reason?: string }) => error.reason,
  );
const backup = new Blob(['0123456789'], { type: 'application/gzip' });

describe('the backups in Drive', () => {
  it('are those Noteme marked, the latest first, on every page of the answer', async () => {
    const { client, asked } = drive(
      json({ files: [file('old', { created: '2026-01-01T00:00:00.000Z' }), { id: 'odd' }], nextPageToken: 'more' }),
      json({ files: [file('new', { device: 'there' })] }),
    );
    expect((await client.list()).map(({ id }) => id)).toEqual(['new', 'old']);
    const query = new URL(asked[0].url).searchParams;
    expect(query.get('q')).toContain("value='backup'");
    expect(query.get('q')).toContain('trashed = false');
    // One shared by someone else is not the user's.
    expect(query.get('q')).toContain("'me' in owners");
    expect(asked[0].headers['Authorization']).toBe('Bearer token-0');
    expect(new URL(asked[1].url).searchParams.get('pageToken')).toBe('more');
  });

  it('are read whole', async () => {
    const { client, asked } = drive(new Response('packed'));
    expect(await (await client.read('a/b')).text()).toBe('packed');
    expect(asked[0].url).toBe('https://www.googleapis.com/drive/v3/files/a%2Fb?alt=media');
  });
});

describe('saving a backup', () => {
  it('makes a file the first time, and says whose it is', async () => {
    const { client, asked } = drive(json({ files: [file('theirs', { device: 'there' })] }), session(), json({}));
    await client.save(backup, 'Noteme.gz', label);
    expect(asked[1].method).toBe('POST');
    expect(JSON.parse(String(asked[1].body))).toEqual({
      name: 'Noteme.gz',
      appProperties: properties,
    });
    expect(asked[2]).toMatchObject({ url: SESSION, method: 'PUT', headers: {} });
    expect(await (asked[2].body as Blob).text()).toBe('0123456789');
  });

  it('takes the place of the one this computer saved, whatever its name now', async () => {
    const { client, asked } = drive(json({ files: [file('mine')] }), session(), json({}));
    await client.save(backup, 'Noteme.gz', label);
    expect(asked[1]).toMatchObject({ method: 'PATCH', url: expect.stringContaining('/files/mine?uploadType=') });
    expect(JSON.parse(String(asked[1].body))).not.toHaveProperty('name');
  });

  it('makes a new one when that was deleted meanwhile', async () => {
    const { client, asked } = drive(json({ files: [file('mine')] }), refusal(404, 'notFound'), session(), json({}));
    await client.save(backup, 'Noteme.gz', label);
    expect(asked.map(({ method }) => method)).toEqual(['GET', 'PATCH', 'POST', 'PUT']);
  });

  it('goes on from where the connection was lost', async () => {
    const { client, asked } = drive(
      none(),
      session(),
      null,
      new Response(null, { status: 308, headers: { Range: 'bytes=0-3' } }),
      json({}),
    );
    await client.save(backup, 'Noteme.gz', label);
    expect(asked[3].headers['Content-Range']).toBe('bytes */10');
    expect(asked[4].headers['Content-Range']).toBe('bytes 4-9/10');
    expect(await (asked[4].body as Blob).text()).toBe('456789');
  });

  it('starts over when nothing arrived, and is done when all of it had', async () => {
    const nothing = drive(none(), session(), refusal(503, ''), new Response(null, { status: 308 }), json({}));
    await nothing.client.save(backup, 'Noteme.gz', label);
    expect(await (nothing.asked[4].body as Blob).text()).toBe('0123456789');
    const all = drive(none(), session(), null, json({}));
    await all.client.save(backup, 'Noteme.gz', label);
    expect(all.asked).toHaveLength(4);
  });

  it('asks for another place to send to when the one it had is no longer valid', async () => {
    const { client, asked } = drive(
      json({ files: [file('mine')] }),
      session(),
      null,
      refusal(404, ''),
      session(),
      json({}),
    );
    await client.save(backup, 'Noteme.gz', label);
    // The same file all along, sent again from its start.
    expect(asked.map(({ method }) => method)).toEqual(['GET', 'PATCH', 'PUT', 'PUT', 'PATCH', 'PUT']);
    expect(await (asked[5].body as Blob).text()).toBe('0123456789');
  });

  it.each([
    ['nothing in it', { notes: 0, papers: 0, others: 0, pictures: 0, plans: 0 }],
    ['no paper left', { papers: 0 }],
    ['pictures it could not read', { pictures: 0 }],
    ['far fewer plans', { notes: 80, plans: 1 }],
    ['no note of 2.x left', { others: 0 }],
  ])('leaves the one before when the new one has %s', async (_, change) => {
    const { client, asked } = drive(json({ files: [file('mine')] }), session(), json({}));
    expect(await client.save(backup, 'Noteme.gz', { ...label, holds: { ...holds, ...change } })).toEqual({
      keptBefore: true,
    });
    expect(asked[1].method).toBe('POST');
  });

  it('takes the place of the last one when a few notes were deleted', async () => {
    const { client, asked } = drive(json({ files: [file('mine')] }), session(), json({}));
    expect(await client.save(backup, 'Noteme.gz', { ...label, holds: { ...holds, notes: 30, plans: 2 } })).toEqual({
      keptBefore: false,
    });
    expect(asked[1].method).toBe('PATCH');
  });

  it('sends the notes nowhere but to Drive', async () => {
    const elsewhere = new Response('', { headers: { Location: 'https://example.com/upload' } });
    const { client, asked } = drive(none(), elsewhere);
    expect(await reason(client.save(backup, 'Noteme.gz', label))).toBe('other');
    expect(asked).toHaveLength(2);
  });
});

describe('what does not work', () => {
  it('asks for another token once when Google refuses it', async () => {
    const once = drive(refusal(401, 'authError'), none());
    expect(await once.client.list()).toEqual([]);
    expect(once.auth.forget).toHaveBeenCalledWith('token-0');
    expect(once.asked[1].headers['Authorization']).toBe('Bearer token-1');
    expect(await reason(drive(refusal(401, ''), refusal(401, '')).client.list())).toBe('refused');
  });

  it('is tried again when it may pass, and then said', async () => {
    const passing = drive(refusal(403, 'userRateLimitExceeded'), refusal(500, ''), null, none());
    expect(await reason(passing.client.list())).toBe('worked');
    expect(await reason(drive(null, null, null, null, null).client.list())).toBe('offline');
  });

  it('is said at once when trying again would change nothing', async () => {
    const full = drive(none(), session(), refusal(403, 'storageQuotaExceeded'));
    expect(await reason(full.client.save(backup, 'Noteme.gz', label))).toBe('full');
    expect(await reason(drive(refusal(403, 'insufficientPermissions')).client.list())).toBe('refused');
    expect(await reason(drive(refusal(404, 'notFound')).client.read('a'))).toBe('gone');
    expect(await reason(drive(refusal(403, 'accessNotConfigured')).client.list())).toBe('other');
  });
});
