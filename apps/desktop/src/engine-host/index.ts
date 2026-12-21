/**
 * Engine host: the `utilityProcess` entry (ARCH-2). It wires the parent port to the engine;
 * it never touches the database and never logs secrets.
 */
import type { MainToHost } from './protocol';
import { createEngineRunner } from './runner';

const port = process.parentPort;

const runner = createEngineRunner({ post: (message) => port.postMessage(message) });

port.on('message', (e: { data: MainToHost }) => runner.handle(e.data));
