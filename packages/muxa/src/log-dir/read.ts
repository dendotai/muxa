import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CHUNK, copyFrom, fileId, lastStartLineOffset, olderPart, openIfExists } from "./files";
import {
  type FilePart,
  type KeptFilesLimit,
  LOG_START,
  newOutput,
  positionAt,
  type ReadPosition,
  RotatedFiles,
  rotationEnd,
} from "./follow";

/** The output of a process since its last start line */
export interface CurrentRun {
  /** The run has no output yet */
  empty: boolean;
  /** The bytes of the run so far */
  output(): Generator<Buffer>;
  /** With `follow`: the bytes the process adds after `output`, for ever, and an empty buffer whenever there are none yet */
  newOutput?: AsyncGenerator<Buffer, never>;
  /** Ends the follow, whose timer would keep muxa running, also when `newOutput` never started */
  close(): void;
}

/**
 * The current run in the log file `file`. With `follow`, muxa looks for Rotations from now on, so
 * a reader that stops on its first screen, such as a pager, loses no `.log.1` file meanwhile.
 */
export async function readCurrentRun(file: string, follow?: KeptFilesLimit): Promise<CurrentRun> {
  const { parts, position, older } = await currentRun(file);
  const rotated = follow && new RotatedFiles(file, position, older, follow);
  return {
    empty: parts.every(({ start, end }) => start === end),
    *output() {
      try {
        for (const { fd, start, end } of parts) {
          for (let offset = start, length: number; offset < end; offset += length) {
            // A buffer of its own for each read, so a caller can keep it
            const chunk = Buffer.alloc(Math.min(CHUNK, end - offset));
            length = fs.readSync(fd, chunk, 0, chunk.length, offset);
            if (length === 0) break;
            yield chunk.subarray(0, length);
          }
        }
      } finally {
        // An open file that is deleted keeps its space on the disk; the follow keeps the `.log.1` file open
        for (const { fd } of parts) if (fd !== older) fs.closeSync(fd);
        if (!rotated && older !== undefined) fs.closeSync(older);
      }
    },
    ...(rotated && { newOutput: newOutput(file, rotated) }),
    close: () => rotated?.close(),
  };
}

interface Parts {
  /** The parts of the log files that hold the run, oldest first */
  parts: FilePart[];
  /** The end of the last part */
  position: ReadPosition;
  /** The open `.log.1` file, which tells a later rotation from this one */
  older: number | undefined;
}

async function currentRun(file: string): Promise<Parts> {
  await rotationEnd(file);
  const older = openIfExists(olderPart(file));
  const olderId = fileId(older);
  const current = openIfExists(file);

  const parts: FilePart[] = [];
  let position = LOG_START;
  for (const fd of [current, older]) {
    if (fd === undefined) continue;
    const { size, offset } = lastStartLineOffset(fd);
    const start = offset ?? 0;
    if (fd === current) {
      const part = copyPart(fd, start);
      parts.push(part);
      position = positionAt(start + part.end - part.start, part);
    } else {
      parts.unshift({ fd, start, end: size });
    }
    if (offset !== undefined) break;
  }
  if (current !== undefined && !parts.some(({ fd }) => fd === current)) fs.closeSync(current);
  // A new file cannot get the id of an open one, so another id means a rotation came meanwhile
  if (![undefined, olderId].includes(fileId(olderPart(file)))) {
    for (const fd of new Set([older, ...parts.map(({ fd }) => fd)])) {
      if (fd !== undefined) fs.closeSync(fd);
    }
    return currentRun(file);
  }
  return { parts, position, older };
}

/**
 * A copy of the log file from `start`, because a rotation empties it while a slow reader takes the
 * output. The older file needs none: a rotation deletes it, and it stays readable while it is open.
 */
function copyPart(fd: number, start: number): FilePart {
  let copy: number | undefined;
  try {
    const file = path.join(os.tmpdir(), `muxa-${randomUUID()}.log`);
    copy = fs.openSync(file, "wx+", 0o600);
    // An open file stays readable, and no way out of muxa leaves it behind
    fs.unlinkSync(file);
    return { fd: copy, start: 0, end: copyFrom(fd, start, copy) - start };
  } catch {
    // With no room for a copy, only a rotation during the output can take lines from it
    if (copy !== undefined) fs.closeSync(copy);
    return { fd, start, end: fs.fstatSync(fd).size };
  }
}
