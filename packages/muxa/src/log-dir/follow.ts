import * as fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { debugLog } from "../utils";
import { CHUNK, fileId, olderPart, openIfExists } from "./files";

/** A rotation comes at most once per second, so a look in between sees each one */
const LOOK_INTERVAL_MS = 100;
/** Many times what it takes from the end of the copy to the empty log file */
const MAX_ROTATION_MS = 1000;
/** Enough to compare, and few enough to compare at each read */
const COMPARED_BYTES = 256;
/** More than a rotation loses of a fast writer, so the end of a copy can be found in them */
const MAX_LAST_BYTES = 4 * CHUNK;

/**
 * How far a log file is read: the offset, and the bytes before it, which tell whether the content moved
 */
export interface ReadPosition {
  offset: number;
  lastBytes: Buffer;
}

export interface FilePart {
  fd: number;
  start: number;
  end: number;
}

export const LOG_START: ReadPosition = { offset: 0, lastBytes: Buffer.alloc(0) };

/** The position at the end of `part`, the bytes of a log file up to `offset` */
export function positionAt(offset: number, part: FilePart): ReadPosition {
  // With no bytes before it, an offset could not be told from one in an emptied file
  if (part.start === part.end) return LOG_START;
  const lastBytes = readBytes(part.fd, Math.max(part.start, part.end - COMPARED_BYTES), part.end);
  return { offset, lastBytes };
}

export interface KeptFilesLimit {
  /** The most bytes that the open `.log.1` files keep on the disk */
  maxSize: number;
  /** Called with the bytes of a `.log.1` file that is closed before they are printed */
  onLost(size: number): void;
}

/**
 * The bytes that a process adds to its log file after the position of `rotated`, for ever, and an
 * empty buffer whenever there are none yet
 */
export async function* newOutput(
  file: string,
  rotated: RotatedFiles,
): AsyncGenerator<Buffer, never> {
  try {
    for (;;) {
      rotated.closeDeleted();
      const bytes = readNext(file, rotated.position);
      // After the read, because a rotation can come before it: it renames its `.log.1` file into
      // place before it empties the log file
      rotated.look();
      if (bytes && !rotated.isRotated()) {
        rotated.position = advance(rotated.position, bytes);
        yield bytes;
        if (bytes.length === 0) await sleep(LOOK_INTERVAL_MS);
        continue;
      }

      // muxa empties the log file after a rotation has copied it, so the `.log.1` file is whole
      const { copy, isNew } = rotated.next();
      // A rotation loses the lines written between its last copy and the empty log file
      if (copy !== undefined && !endsBefore(copy, rotated.position)) {
        // The bytes before the position were in a file that the limit closed
        if (readAfter(copy, rotated.position) === undefined) rotated.position = LOG_START;
        if (isNew || rotated.position.offset > 0) {
          rotated.printingCopy = true;
          for (
            let rest = readAfter(copy, rotated.position);
            rest?.length;
            rest = readAfter(copy, rotated.position)
          ) {
            rotated.position = advance(rotated.position, rest);
            yield rest;
          }
          rotated.printingCopy = false;
        }
      }
      rotated.position = LOG_START;
      // The next `.log.1` file holds the lines before those of the log file
      if (rotated.isWaiting()) continue;
      // Also when the log file is deleted: the next run of muxa writes a new one
      yield Buffer.alloc(0);
      await sleep(LOOK_INTERVAL_MS);
    }
  } finally {
    rotated.close();
  }
}

/**
 * The `.log.1` files of a log file, each open from when a look finds it until `newOutput` prints
 * it, because the next rotation deletes it. An open file that is deleted keeps its space on the
 * disk.
 */
export class RotatedFiles {
  /** The `.log.1` files of later rotations, oldest first */
  private readonly waiting: number[] = [];
  // On a timer of its own, because muxa waits while the reader of its output stops reading
  private readonly timer = setInterval(() => this.look(), LOOK_INTERVAL_MS);
  /** Whether `position` is in the printed `.log.1` file, not in the log file */
  printingCopy = false;
  /** How many `.log.1` files a look found, for the debug log */
  private found = 0;

  constructor(
    private readonly file: string,
    public position: ReadPosition,
    /** The `.log.1` file from when `position` was read, open so a later rotation can be told from it */
    private printed: number | undefined,
    private readonly limit: KeptFilesLimit,
  ) {}

  /** Open the `.log.1` file of a rotation that came since the last look */
  look(): void {
    const fd = openIfExists(olderPart(this.file));
    if (fd === undefined) return;
    // A new file cannot get the id of an open one
    if (fileId(fd) === fileId(this.waiting.at(-1) ?? this.printed)) {
      fs.closeSync(fd);
      return;
    }
    this.waiting.push(fd);
    // A test waits for this line, so it rotates again only after muxa found the previous rotation
    debugLog(`rotation ${++this.found} found`);
    const open = [this.printed, ...this.waiting];
    let size = open.reduce<number>(
      (sum, fd) => sum + (fd === undefined ? 0 : fs.fstatSync(fd).size),
      0,
    );
    while (size > this.limit.maxSize && this.waiting.length > 1) {
      const oldest = this.waiting.shift() as number;
      size -= fs.fstatSync(oldest).size;
      const lost = this.notPrinted(oldest);
      if (lost > 0) this.limit.onLost(lost);
      fs.closeSync(oldest);
    }
  }

  closeDeleted(): void {
    if (this.printed === undefined || this.isWaiting() || fs.existsSync(olderPart(this.file)))
      return;
    fs.closeSync(this.printed);
    this.printed = undefined;
  }

  isWaiting(): boolean {
    return this.waiting.length > 0;
  }

  /** Whether a rotation emptied the log file since the printed `.log.1` file */
  isRotated(): boolean {
    const [next] = this.waiting;
    if (next === undefined) return false;
    if (this.waiting.length > 1) return true;
    // Until the rotation empties the log file, it starts with the `.log.1` file
    return withFile(this.file, true, (current) => !startsWith(current, next));
  }

  /** The oldest `.log.1` file that is not printed yet, else the printed one */
  next(): { copy: number | undefined; isNew: boolean } {
    const copy = this.waiting.shift();
    if (copy === undefined) return { copy: this.printed, isNew: false };
    if (this.printed !== undefined) fs.closeSync(this.printed);
    this.printed = copy;
    return { copy, isNew: true };
  }

  /** The bytes of the oldest waiting `.log.1` file that are not printed yet */
  private notPrinted(fd: number): number {
    const { size } = fs.fstatSync(fd);
    if (this.printingCopy || readAfter(fd, this.position) === undefined) return size;
    // Its start was printed from the log file before the rotation copied it
    return size - this.position.offset;
  }

  close(): void {
    clearInterval(this.timer);
    for (const fd of [this.printed, ...this.waiting.splice(0)])
      if (fd !== undefined) fs.closeSync(fd);
    this.printed = undefined;
  }
}

function advance({ offset, lastBytes }: ReadPosition, bytes: Buffer): ReadPosition {
  return {
    offset: offset + bytes.length,
    lastBytes: Buffer.concat([lastBytes, bytes]).subarray(-MAX_LAST_BYTES),
  };
}

function readNext(file: string, position: ReadPosition): Buffer | undefined {
  const fd = openIfExists(file);
  if (fd === undefined) return undefined;
  try {
    return readAfter(fd, position);
  } finally {
    fs.closeSync(fd);
  }
}

/** The next bytes of an open file, or `undefined` when the position is not from its content */
function readAfter(fd: number, { offset, lastBytes }: ReadPosition): Buffer | undefined {
  const compared = lastBytes.subarray(-COMPARED_BYTES);
  // In one read, so no rotation comes between the bytes before the position and those after it
  const bytes = readBytes(fd, offset - compared.length, offset + CHUNK);
  if (!bytes.subarray(0, compared.length).equals(compared)) return undefined;
  return bytes.subarray(compared.length);
}

/** Whether an open file ends with bytes that were read before the position */
function endsBefore(fd: number, { offset, lastBytes }: ReadPosition): boolean {
  const { size } = fs.fstatSync(fd);
  const after = offset - size;
  if (after < 0 || after >= lastBytes.length) return false;
  const end = lastBytes.length - after;
  const compared = Math.min(COMPARED_BYTES, end, size);
  return readBytes(fd, size - compared, size).equals(lastBytes.subarray(end - compared, end));
}

/**
 * Wait while a log file and its `.log.1` file hold the same lines: a rotation that copied the log
 * file empties it next. Output that repeats itself can look the same, so the wait has an end.
 */
export async function rotationEnd(file: string): Promise<void> {
  const deadline = Date.now() + MAX_ROTATION_MS;
  while (withBoth(file, startsWith) && Date.now() < deadline) await sleep(LOOK_INTERVAL_MS);
}

function withBoth(file: string, check: (current: number, older: number) => boolean): boolean {
  return withFile(olderPart(file), false, (older) =>
    withFile(file, false, (current) => check(current, older)),
  );
}

function withFile<T>(file: string, missing: T, use: (fd: number) => T): T {
  const fd = openIfExists(file);
  if (fd === undefined) return missing;
  try {
    return use(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Whether a log file starts with its `.log.1` file, as until a rotation empties it */
function startsWith(current: number, older: number): boolean {
  const { size } = fs.fstatSync(older);
  if (fs.fstatSync(current).size < size) return false;
  const head = Math.min(size, COMPARED_BYTES);
  return readBytes(current, 0, head).equals(readBytes(older, 0, head));
}

function readBytes(fd: number, start: number, end: number): Buffer {
  const bytes = Buffer.alloc(end - start);
  return bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, start));
}
