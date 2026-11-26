/**
 * The photon encode, running on a worker thread.
 *
 * Why a thread at all: Lanczos3 on a 2880×1800 retina screenshot takes ~900 ms,
 * and that is pure CPU inside the main process. Measured, a trivial IPC sent
 * while an encode was in flight came back after 1006 ms instead of 0 — so the
 * window would stutter, the menu would hang, anything waiting on main would
 * wait. The renderer itself stayed at 60 fps throughout, which is why this is
 * easy to miss.
 *
 * One long-lived worker rather than one per image: photon's wasm instance takes
 * ~500 ms to warm up, which would be paid on every paste. Requests are discrete
 * and the worker is stateless between them, so a single thread is enough — two
 * pastes in a row just queue.
 */

import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

const requireFromHere = createRequire(import.meta.url);

/**
 * Kept as a string rather than a separate entry file so it needs no build
 * config: `eval: true` runs it as-is, and it can still `require` photon.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
// Resolve photon from the app, not from wherever the workspace happens to be.
// An eval'd worker resolves require relative to the process cwd, so a project
// opened outside the install directory — the normal case, a workspace is any
// folder — could not find the module at all, and every image paste failed.
// workerData carries the path resolved on the main thread.
const photon = require(workerData.photonPath);

parentPort.on("message", (job) => {
  const { id, bytes, maxEdge, quality } = job;
  try {
    const image = photon.PhotonImage.new_from_byteslice(new Uint8Array(bytes));
    const width = image.get_width();
    const height = image.get_height();
    const longest = Math.max(width, height);
    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const target = {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
    const resized = target.width !== width || target.height !== height;
    const scaled = resized
      ? photon.resize(image, target.width, target.height, photon.SamplingFilter.Lanczos3)
      : image;
    const jpeg = scaled.get_bytes_jpeg(quality);
    if (resized) scaled.free && scaled.free();
    image.free && image.free();
    parentPort.postMessage({
      id,
      ok: true,
      jpeg,
      width: target.width,
      height: target.height,
      originalWidth: width,
      originalHeight: height,
      resized,
    });
  } catch (error) {
    parentPort.postMessage({ id, ok: false, error: String(error && error.message || error) });
  }
});
`;

export interface EncodeRequest {
  bytes: Uint8Array;
  maxEdge: number;
  quality: number;
}

export interface EncodeResult {
  jpeg: Uint8Array;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  resized: boolean;
}

interface Pending {
  resolve: (value: EncodeResult) => void;
  reject: (error: Error) => void;
}

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function ensureWorker(): Worker {
  if (worker) return worker;
  const spawned = new Worker(WORKER_SOURCE, {
    eval: true,
    // Hand the worker the resolved path: an eval'd worker resolves `require`
    // relative to the process cwd, which is the open workspace, not the app.
    workerData: {
      photonPath: requireFromHere.resolve("@silvia-odwyer/photon-node"),
    },
    env: process.env,
  });
  spawned.on("message", (message: { id: number; ok: boolean; error?: string } & Partial<EncodeResult>) => {
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.ok) {
      entry.resolve({
        jpeg: message.jpeg as Uint8Array,
        width: message.width as number,
        height: message.height as number,
        originalWidth: message.originalWidth as number,
        originalHeight: message.originalHeight as number,
        resized: message.resized as boolean,
      });
    } else {
      entry.reject(new Error(message.error ?? "image encode failed"));
    }
  });
  // A dead worker must not leave callers hanging; fail everything in flight and
  // let the next request start a fresh one.
  const failAll = (error: Error) => {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    worker = undefined;
  };
  spawned.on("error", (error: Error) => failAll(error));
  spawned.on("exit", (code) => {
    if (pending.size > 0) failAll(new Error(`image worker exited (${code})`));
    else worker = undefined;
  });
  worker = spawned;
  return spawned;
}

/** Runs one encode on the worker thread. */
export function encodeOnWorker(request: EncodeRequest): Promise<EncodeResult> {
  return new Promise<EncodeResult>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    try {
      ensureWorker().postMessage({
        id,
        // Copied into the message; the caller keeps ownership of its buffer.
        bytes: request.bytes,
        maxEdge: request.maxEdge,
        quality: request.quality,
      });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Stops the worker. Called when the app is closing so the process can exit. */
export async function stopImageWorker(): Promise<void> {
  const current = worker;
  worker = undefined;
  if (current) await current.terminate().catch(() => {});
}

/** Only for tests: photon is requireable from the test process too. */
export const __requirePhotonForTests = () => requireFromHere("@silvia-odwyer/photon-node");