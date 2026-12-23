/**
 * Backups kept in the user's Google Drive, through its REST API (v3). Framework-free: how a token is had is the
 * caller's (`DriveAuth`), so the tests run without Chrome or Google.
 *
 * With the scope Noteme asks for (`drive.file`), Google only shows it the files it made itself. A backup is found by a
 * private property, not by its name or folder: the user can rename it and move it.
 */
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOADS = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,appProperties,sha256Checksum';

/** What a file is for (its `noteme` property): a backup, what a computer syncs (sync/), or a picture of its notes. */
export type DriveFileKind = 'backup' | 'sync' | 'picture';

export interface DriveFile {
  id: string;
  /** Private to Noteme: Drive shows them to no other program, and lets none change them. */
  properties: Record<string, string>;
  /** The SHA-256 of what is in it now, as Drive has it. */
  sum?: string;
}

/** The files Noteme made, and none of the user's others. */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface DriveAuth {
  /** A token for DRIVE_SCOPE, without asking the user anything; rejects with a DriveError when there is none. */
  token(): Promise<string>;
  /** Google refused this token: the next one asked for is another. */
  forget(token: string): Promise<void>;
}

/**
 * Why something did not work: the user or Google refused access, there is no connection, the Drive is full, the backup
 * is not there any more, the browser cannot sign in, or anything else.
 */
export type DriveFailure = 'refused' | 'offline' | 'full' | 'gone' | 'unsupported' | 'other';

export class DriveError extends Error {
  constructor(
    readonly reason: DriveFailure,
    detail = '',
    /** Worth another try in a moment. */
    readonly passing = false,
  ) {
    super(`Google Drive: ${reason}${detail && ` (${detail})`}`);
  }
}

/** What a backup holds, by kind. `others` are the notes of a kind Noteme no longer shows. */
const KINDS = ['notes', 'papers', 'others', 'pictures', 'plans'] as const;
export type BackupHoldings = Record<(typeof KINDS)[number], number>;

/** What is said of a backup without reading it. */
export interface BackupLabel {
  /** Which computer saved it: each one keeps a backup of its own, and never takes the place of another's. */
  device: string;
  /** When (ISO date). */
  created: string;
  holds: BackupHoldings;
  /** The computer's system, to tell two apart: "macOS". */
  system: string;
}

export interface DriveBackup extends BackupLabel {
  id: string;
}

/** Tries after the first one, for what may pass: no answer, a busy Google. */
const RETRIES = 4;

export class DriveClient {
  constructor(
    private readonly auth: DriveAuth,
    private readonly fetch: typeof globalThis.fetch = (...args) => globalThis.fetch(...args),
    /** Waits before a try: 1, 2, 4, 8 s, and up to one more so that all do not come back at once. */
    private readonly wait = (attempt: number) =>
      new Promise<unknown>((resolve) => setTimeout(resolve, 1000 * (2 ** attempt + Math.random()))),
  ) {}

  /** The backups in the user's Drive, the latest first. */
  async list(): Promise<DriveBackup[]> {
    const backups = (await this.files('backup')).flatMap((file) => parseBackup(file) ?? []);
    return backups.sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  }

  /** The files of a kind. One in the bin is not one. */
  async files(kind: DriveFileKind): Promise<DriveFile[]> {
    const found: DriveFile[] = [];
    let page: string | undefined;
    do {
      const query = new URLSearchParams({
        q: `appProperties has { key='noteme' and value='${kind}' } and trashed = false and 'me' in owners`,
        fields: `nextPageToken,files(${FIELDS})`,
        pageSize: '1000',
        ...(page ? { pageToken: page } : {}),
      });
      const answer = (await this.json(await this.request(`${FILES}?${query}`))) as {
        files?: unknown;
        nextPageToken?: unknown;
      };
      found.push(...(Array.isArray(answer.files) ? answer.files : []).flatMap(parseFile));
      page = typeof answer.nextPageToken === 'string' ? answer.nextPageToken : undefined;
    } while (page);
    return found;
  }

  /** A file as it is now (a list may be late), when it is still there and not in the bin. */
  async look(id: string): Promise<DriveFile | undefined> {
    try {
      const file = await this.json(await this.request(`${FILES}/${encodeURIComponent(id)}?fields=${FIELDS},trashed`));
      return (file as { trashed?: unknown }).trashed === true ? undefined : parseFile(file)[0];
    } catch (error) {
      if (error instanceof DriveError && error.reason === 'gone') {
        return undefined;
      }
      throw error;
    }
  }

  /** Save a file, a new one or in the place of `id`, whose name stays as it is. Returns its id. */
  put(kind: DriveFileKind, content: Blob, name: string, properties: Record<string, string>, id?: string) {
    return this.upload(content, name, { noteme: kind, ...properties }, id);
  }

  /**
   * Save a backup, in the place of the last one this computer saved: Drive keeps that as an earlier version. One that
   * holds far less is saved next to it instead, for something may have been lost here since.
   */
  async save(backup: Blob, name: string, label: BackupLabel): Promise<{ keptBefore: boolean }> {
    const last = (await this.list()).find(({ device }) => device === label.device);
    const keptBefore = !!last && holdsFarLess(label, last);
    const before = keptBefore ? undefined : last;
    const { device, created, system, holds } = label;
    const properties = {
      ...{ device, created, system },
      ...Object.fromEntries(KINDS.map((kind) => [kind, String(holds[kind])])),
    };
    try {
      await this.put('backup', backup, name, properties, before?.id);
    } catch (error) {
      // Deleted between the two.
      if (before && error instanceof DriveError && error.reason === 'gone') {
        await this.put('backup', backup, name, properties);
      } else {
        throw error;
      }
    }
    return { keptBefore };
  }

  async read(id: string): Promise<Blob> {
    const response = await this.request(`${FILES}/${encodeURIComponent(id)}?alt=media`);
    // The connection can still be lost on the way.
    return response.blob().catch(() => Promise.reject(new DriveError('offline')));
  }

  /**
   * A resumable upload: asked for first, then sent whole. When the connection is lost, Google says how much it has, and
   * the rest is sent. An address no longer valid is asked for again.
   */
  private async upload(content: Blob, name: string, appProperties: object, id?: string): Promise<string> {
    const done = async (response: Response) =>
      id ?? String(((await this.json(response)) as { id?: unknown } | null)?.id ?? '');
    let session = await this.openUpload(content, name, appProperties, id);
    let sent = 0;
    for (let attempt = 0; ;) {
      const response = await this.send(
        session,
        content.slice(sent),
        sent > 0 ? { from: sent, of: content.size } : null,
      );
      if (response?.ok) {
        return done(response);
      }
      const failure = await failureOf(response);
      const isOver = failure.reason === 'gone';
      if (!(failure.passing || isOver) || attempt >= RETRIES) {
        throw isOver ? new DriveError('other', failure.message) : failure;
      }
      await this.wait(attempt++);
      const asked = isOver ? response : await this.send(session, null, { of: content.size });
      if (asked?.ok) {
        return done(asked);
      }
      if (asked?.status === 404 || asked?.status === 410) {
        session = await this.openUpload(content, name, appProperties, id);
        sent = 0;
        continue;
      }
      // 308: this much is there. A browser gives it as it is, for it names no other address.
      if (asked?.status === 308) {
        const has = Number(/-(\d+)$/.exec(asked.headers.get('Range') ?? '')?.[1] ?? -1) + 1;
        if (has > sent) {
          attempt = 0;
        }
        sent = has;
      }
    }
  }

  private async openUpload(content: Blob, name: string, appProperties: object, id?: string): Promise<string> {
    const response = await this.request(
      `${UPLOADS}${id ? `/${encodeURIComponent(id)}` : ''}?uploadType=resumable&fields=id`,
      {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': content.type },
        // Its name is the user's once it is there.
        body: JSON.stringify(id ? { appProperties } : { name, appProperties }),
      },
    );
    const session = response.headers.get('Location') ?? '';
    if (!session.startsWith(`${UPLOADS}`)) {
      throw new DriveError('other', 'no address to send to');
    }
    return session;
  }

  /** The session's address is a secret of its own: it takes no token. Undefined when there was no answer. */
  private send(session: string, body: Blob | null, range: { from?: number; of: number } | null) {
    const headers: Record<string, string> = range
      ? {
          'Content-Range':
            range.from === undefined ? `bytes */${range.of}` : `bytes ${range.from}-${range.of - 1}/${range.of}`,
        }
      : {};
    return this.fetch(session, { method: 'PUT', headers, body }).catch(() => undefined);
  }

  private async request(url: string, init: { method?: string; headers?: object; body?: string } = {}) {
    let renewed = false;
    for (let attempt = 0; ;) {
      const token = await this.auth.token();
      const headers = { ...init.headers, Authorization: `Bearer ${token}` };
      const response = await this.fetch(url, { ...init, headers }).catch(() => undefined);
      if (response?.ok) {
        return response;
      }
      // Out of date, or access taken back in the Google account: another one, once.
      if (response?.status === 401 && !renewed) {
        renewed = true;
        await this.auth.forget(token);
        continue;
      }
      const failure = await failureOf(response);
      if (!failure.passing || attempt >= RETRIES) {
        throw failure;
      }
      await this.wait(attempt++);
    }
  }

  private json(response: Response): Promise<unknown> {
    return response.json().catch(() => Promise.reject(new DriveError('offline')));
  }
}

async function failureOf(response: Response | undefined): Promise<DriveError> {
  if (!response) {
    return new DriveError('offline', '', true);
  }
  const { status } = response;
  const body = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: unknown }[] } } | null;
  const said = String(body?.error?.errors?.[0]?.reason ?? '');
  const detail = [status, said].filter(Boolean).join(' ');
  if (status === 404 || status === 410) {
    return new DriveError('gone', detail);
  }
  // 308: a part of an upload arrived.
  if (status === 308 || status === 429 || status >= 500 || /rateLimitExceeded/i.test(said)) {
    return new DriveError('other', detail, true);
  }
  if (/storageQuotaExceeded/i.test(said)) {
    return new DriveError('full', detail);
  }
  return new DriveError(status === 401 || /insufficient/i.test(said) ? 'refused' : 'other', detail);
}

/** More than half of any kind is gone: papers lost are lost, however many notes there are. */
function holdsFarLess(backup: BackupLabel, last: BackupLabel): boolean {
  return KINDS.some((kind) => backup.holds[kind] < last.holds[kind] / 2);
}

function parseFile(file: unknown): DriveFile[] {
  const {
    id,
    appProperties,
    sha256Checksum: sum,
  } = (file ?? {}) as {
    id?: unknown;
    appProperties?: Record<string, unknown>;
    sha256Checksum?: unknown;
  };
  const properties = Object.entries(appProperties ?? {}).filter(
    (property): property is [string, string] => typeof property[1] === 'string',
  );
  return typeof id === 'string'
    ? [{ id, properties: Object.fromEntries(properties), ...(typeof sum === 'string' ? { sum } : {}) }]
    : [];
}

function parseBackup({ id, properties }: DriveFile): DriveBackup | undefined {
  const { device, created, system } = properties;
  if (!created || Number.isNaN(Date.parse(created))) {
    return undefined;
  }
  return {
    id,
    created,
    device: String(device ?? ''),
    system: String(system ?? ''),
    holds: Object.fromEntries(KINDS.map((kind) => [kind, Number(properties[kind]) || 0])) as BackupHoldings,
  };
}
