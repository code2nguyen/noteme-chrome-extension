/**
 * The backup file: everything the user made, in one file. Framework-free, and it knows nothing of where the file goes
 * or comes from. The format is documented in the README ("The backup file"): change both together.
 *
 * It is text, one JSON record a line, compressed with gzip: a header, then a record per workspace, note, picture and
 * plan, one with the settings, and a last one that counts them. A line that cannot be read costs that record only, and
 * a file cut short still gives what comes before the cut.
 */
import { imageIds, MAX_IMAGE_BYTES } from '../services/image-refs';
import { parsePlans, PlanItem } from '../plan/plan';
import { ExtensionId } from '../extension-id';
import { ArtBoardItem, DEFAULT_BOARD_ID, ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { parseWorkspace, Workspace } from '../workspace/workspace';

export const BACKUP_FORMAT = 'noteme-backup';

/**
 * Goes up with any change an older Noteme would lose something by not knowing: it refuses the file instead. A new
 * version still reads every older one.
 */
export const BACKUP_VERSION = 1;

/** The longest line read, in characters: the largest picture a note takes, in base64, with room to spare. */
const MAX_LINE = 32 * 1024 * 1024;
/** The most text kept, pictures aside, in characters: a small file can unpack to far more than the tab can hold. */
const MAX_TEXT = 512 * 1024 * 1024;
/** The most read in all, in characters: far above any real backup, and below what would fill the disk. */
const MAX_SIZE = 8 * 1024 * 1024 * 1024;

/** A note as stored: its card and its text, a 2.x one in its own form (services/migration.ts reads it). */
export interface BackupNote {
  card: ArtBoardItem;
  text: ItemData;
}

export type BackupRecord =
  | { type: 'workspace'; workspace: Workspace }
  | { type: 'note'; card: ArtBoardItem; text: ItemData }
  | { type: 'image'; id: string; image: Blob }
  | { type: 'plan'; plan: PlanItem }
  | { type: 'settings'; settings: Record<string, unknown> };

export interface BackupHeader {
  /** When it was made (ISO date). */
  created: string;
  /** The version of Noteme that made it. */
  app?: string;
}

/** A file read: what is sound in it. */
export interface BackupFile extends BackupHeader {
  version: number;
  notes: BackupNote[];
  workspaces: Workspace[];
  plans: PlanItem[];
  /** The pictures its notes refer to, by id. */
  images: Map<string, Blob>;
  settings?: Record<string, unknown>;
  /** The records left out because they cannot be read. */
  damaged: number;
  /** The file ends before its last record. */
  cut: boolean;
}

/** Why a file cannot be read at all: it is not a backup, a newer Noteme made it, or it is larger than a tab can hold. */
export class BackupRefusedError extends Error {
  constructor(readonly reason: 'unknown' | 'newer' | 'size') {
    super(`Backup refused: ${reason}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------------

/** What only means something on the device, or in the tab, that wrote a record. */
const DEVICE_FIELDS = new Set(['sourceId', 'trust', 'silent']);

/** A record without what belongs to this device: which tab wrote it, whether it came from the sync. */
export function withoutDeviceFields<T extends object>(record: T): T {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !DEVICE_FIELDS.has(key))) as T;
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In parts: a call takes only so many arguments.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

async function toLine(record: BackupRecord): Promise<string> {
  switch (record.type) {
    case 'note':
      return JSON.stringify({
        type: 'note',
        card: withoutDeviceFields(record.card),
        text: withoutDeviceFields(record.text),
      });
    case 'workspace':
      return JSON.stringify({ type: 'workspace', workspace: withoutDeviceFields(record.workspace) });
    case 'image':
      return JSON.stringify({
        type: 'image',
        id: record.id,
        mime: record.image.type,
        data: await toBase64(record.image),
      });
    default:
      return JSON.stringify(record);
  }
}

async function* backupLines(header: BackupHeader, records: AsyncIterable<BackupRecord>): AsyncGenerator<string> {
  yield JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, ...header });
  let count = 0;
  for await (const record of records) {
    yield await toLine(record);
    count++;
  }
  yield JSON.stringify({ type: 'end', records: count });
}

/** Write a backup. The records are taken one at a time, so the pictures are never all in memory. */
export function writeBackup(header: BackupHeader, records: AsyncIterable<BackupRecord>): Promise<Blob> {
  return packLines(backupLines(header, records));
}

/** Lines of text as a gzip-compressed file. They are taken one at a time. */
export async function packLines(source: AsyncIterator<string>): Promise<Blob> {
  const encoder = new TextEncoder();
  const text = new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const { done, value } = await source.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(value + '\n'));
      }
    },
  });
  const packed = await new Response(text.pipeThrough(new CompressionStream('gzip'))).blob();
  return new Blob([packed], { type: 'application/gzip' });
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading: the file is untrusted. It may be damaged, made by hand, or made to do harm.
// ---------------------------------------------------------------------------------------------------------------------

export type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const isId = (value: unknown): value is string => isText(value) && value.length > 0 && value.length <= 200;

const DAY = 24 * 60 * 60 * 1000;

/** A date that can be compared: one from the future would win over every edit made from now on. */
export function isDate(value: unknown): value is string {
  const time = isText(value) ? Date.parse(value) : NaN;
  return !Number.isNaN(time) && time < Date.now() + DAY;
}

/** Take out of a record the fields that are not what the app takes them for: it then does without, as with old notes. */
function dropUnlike(record: Json, checks: Record<string, (value: unknown) => boolean>): Json {
  return Object.fromEntries(
    Object.entries(record).filter(([key, value]) => !Object.hasOwn(checks, key) || checks[key](value)),
  );
}

function isPosition(value: unknown): boolean {
  if (!isObject(value)) {
    return false;
  }
  const { order, rows, screenColumns } = value;
  return (
    (order === undefined || isNumber(order)) &&
    (rows === undefined || (isNumber(rows) && rows >= 0 && rows <= 1000)) &&
    (screenColumns === undefined ||
      (isObject(screenColumns) &&
        ['Large', 'Medium', 'Small', 'XSmall'].every((size) => {
          const columns = screenColumns[size];
          return isNumber(columns) && columns > 0 && columns <= 100;
        })))
  );
}

const CARD_CHECKS = {
  extensionId: isText,
  element: isText,
  boardId: isText,
  workspaceId: isId,
  gridPosition: isPosition,
  starred: (value: unknown) => typeof value === 'boolean',
  starredDate: isDate,
  colorIndex: isNumber,
  properties: isObject,
  modifiedDate: isDate,
  dataModifiedDate: isDate,
  archivedDate: isDate,
  restoredDate: isDate,
  replaces: (value: unknown) => Array.isArray(value) && value.length <= 1000 && value.every(isId),
  restoredFrom: (value: unknown) => isObject(value) && isId(value['id']) && isDate(value['version']),
};

const TEXT_CHECKS = {
  createdDate: isDate,
  modifiedDate: isDate,
  compressedData: isText,
};

const PROPERTY_CHECKS = {
  title: isText,
  tags: (value: unknown) => Array.isArray(value) && value.every(isText),
  pageWidth: (value: unknown) => value === 'normal' || value === 'wide',
  tocCollapsed: (value: unknown) => typeof value === 'boolean',
};

const DATA_TYPES: ReadonlySet<unknown> = new Set(Object.values(DataType));
/** The kinds whose card is as tall as its content until it is resized, stored as 0 rows (board/card-rows.ts). */
const AUTO_HEIGHT: ReadonlySet<unknown> = new Set([ExtensionId.Page, ExtensionId.Sheet, ExtensionId.Table]);
/** What 2.x stored as objects; every other kind is text. */
const OBJECT_TYPES: ReadonlySet<unknown> = new Set([DataType.DELTA, DataType.JSON]);

/** A note of the file, or undefined when nothing can be made of it. `made` dates what has no date of its own. */
export function parseNote(record: Json, made: string): BackupNote | undefined {
  const { card: rawCard, text: rawText } = record;
  if (!isObject(rawCard) || !isObject(rawText) || !isId(rawCard['id']) || rawText['id'] !== rawCard['id']) {
    return undefined;
  }
  const { data, dataType } = rawText;
  if (!DATA_TYPES.has(dataType) || !(data == null || isText(data) || (OBJECT_TYPES.has(dataType) && !!data))) {
    return undefined;
  }
  const card = dropUnlike(withoutDeviceFields(rawCard), CARD_CHECKS);
  if ((card['gridPosition'] as { rows?: number } | undefined)?.rows === 0 && !AUTO_HEIGHT.has(card['extensionId'])) {
    delete card['gridPosition'];
  }
  // Read without a check by the cards. A board other than the one there is would show the note nowhere.
  card['properties'] ??= {};
  if (card['boardId']) {
    card['boardId'] = DEFAULT_BOARD_ID;
  } else {
    delete card['boardId'];
  }
  const text = dropUnlike(withoutDeviceFields(rawText), TEXT_CHECKS);
  if (text['properties'] !== undefined) {
    text['properties'] = isObject(text['properties']) ? dropUnlike(text['properties'], PROPERTY_CHECKS) : {};
  }
  text['data'] = data ?? null;
  text['empty'] = false;
  text['modifiedDate'] ??= text['createdDate'] ?? card['modifiedDate'] ?? made;
  text['createdDate'] ??= text['modifiedDate'];
  card['modifiedDate'] ??= text['modifiedDate'];
  return { card: card as unknown as ArtBoardItem, text: text as unknown as ItemData };
}

const IMAGE_ID = /^[0-9a-f-]{36}$/;

function parseImage({ id, mime, data }: Json): { id: string; image: Blob } | undefined {
  if (!isText(id) || !IMAGE_ID.test(id) || !isText(mime) || !/^image\/[\w.+-]+$/.test(mime) || !isText(data)) {
    return undefined;
  }
  if (data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    return undefined;
  }
  try {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    return { id, image: new Blob([bytes], { type: mime }) };
  } catch {
    return undefined;
  }
}

export function parseLine(line: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The lines of a stream, one longer than any record as undefined. What comes before an error is still given. A stream
 * longer than `maxSize` characters is refused.
 */
export async function* readLines(
  stream: ReadableStream<Uint8Array>,
  maxSize: number,
): AsyncGenerator<string | undefined> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let parts: string[] = [];
  let length = 0;
  let size = 0;
  const count = (characters: number) => {
    size += characters;
    if (size > maxSize) {
      throw new BackupRefusedError('size');
    }
  };
  const add = (part: string) => {
    length += part.length;
    count(part.length);
    if (length > MAX_LINE) {
      parts = [];
    } else {
      parts.push(part);
    }
  };
  const take = () => {
    const line = length > MAX_LINE ? undefined : parts.join('');
    parts = [];
    length = 0;
    return line;
  };
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        // The compressed data is damaged from here on: the line it was in is lost, and all that follows.
        return;
      }
      const pieces = (chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })).split('\n');
      for (const piece of pieces.slice(0, -1)) {
        add(piece);
        // Its line break: lines with nothing in them come to an end too.
        count(1);
        yield take();
      }
      add(pieces[pieces.length - 1]);
      if (chunk.done) {
        if (length > 0) {
          yield take();
        }
        return;
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

/** The file's text, unpacked if it is packed: some programs unpack a .gz as they save it. */
export async function unpacked(file: Blob): Promise<ReadableStream<Uint8Array>> {
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return first === 0x1f && second === 0x8b ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream();
}

/** The first line says what the file is; without it nothing in the file is trusted to be a note. */
function parseHeader(line: string | undefined): BackupHeader & { version: number } {
  const header = line === undefined ? undefined : parseLine(line);
  const version = header?.['version'];
  if (header?.['format'] !== BACKUP_FORMAT || !Number.isInteger(version) || (version as number) < 1) {
    throw new BackupRefusedError('unknown');
  }
  if ((version as number) > BACKUP_VERSION) {
    throw new BackupRefusedError('newer');
  }
  const { created, app } = header;
  return {
    version: version as number,
    created: isDate(created) ? created : new Date(0).toISOString(),
    ...(isText(app) ? { app: app.slice(0, 40) } : {}),
  };
}

/** Read a backup: every record that is sound, and how many are not. Throws a BackupRefusedError for the whole file. */
export async function readBackup(file: Blob, maxSize = MAX_SIZE): Promise<BackupFile> {
  const source = readLines(await unpacked(file), maxSize);
  try {
    const { value: first } = await source.next();
    const header = parseHeader(first ?? undefined);
    const result: BackupFile = {
      ...header,
      notes: [],
      workspaces: [],
      plans: [],
      images: new Map(),
      damaged: 0,
      cut: true,
    };
    const seen = new Set<string>();
    /** The first of two records with the same id is the one kept. */
    const isNew = (type: string, id: string) => {
      const key = `${type} ${id}`;
      return !seen.has(key) && !!seen.add(key);
    };
    let records = 0;
    let size = 0;
    for await (const line of source) {
      const record = line === undefined ? undefined : parseLine(line);
      if (record?.['type'] === 'end') {
        result.cut = record['records'] !== records;
        break;
      }
      records++;
      if (record?.['type'] !== 'image') {
        size += line?.length ?? 0;
        if (size > MAX_TEXT) {
          throw new BackupRefusedError('size');
        }
      }
      if (!record || !take(record)) {
        result.damaged++;
      }
    }
    const referred = new Set(result.notes.flatMap(({ text }) => noteImages(text)));
    for (const id of result.images.keys()) {
      if (!referred.has(id)) {
        result.images.delete(id);
      }
    }
    return result;

    function take(record: Json): boolean {
      switch (record['type']) {
        case 'note': {
          const note = parseNote(record, header.created);
          return !!note && isNew('note', note.card.id) && !!result.notes.push(note);
        }
        case 'workspace': {
          const workspace = parseWorkspace(record['workspace']);
          if (!workspace || !isId(workspace.id) || !isDate(workspace.modifiedDate) || workspace.deleted) {
            return false;
          }
          return isNew('workspace', workspace.id) && !!result.workspaces.push(workspace);
        }
        case 'plan': {
          const [plan] = parsePlans({ items: [record['plan']] });
          return !!plan && isId(plan.id) && isNew('plan', plan.id) && !!result.plans.push(plan);
        }
        case 'image': {
          const image = parseImage(record);
          return !!image && isNew('image', image.id) && !!result.images.set(image.id, image.image);
        }
        case 'settings': {
          const settings = record['settings'];
          if (!isObject(settings)) {
            return false;
          }
          result.settings = settings;
          return true;
        }
        default:
          return false;
      }
    }
  } finally {
    void source.return(undefined);
  }
}

/** The ids of the pictures a note's text refers to. */
export function noteImages(text: Pick<ItemData, 'data'>): string[] {
  const { data } = text as { data: unknown };
  return imageIds(isText(data) ? data : JSON.stringify(data ?? ''));
}
