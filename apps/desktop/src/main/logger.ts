import { join } from 'node:path';
import type { LogLevel } from '@scrapper/contracts';
import log from 'electron-log/main';
import { LOG_MAX_BYTES, rotateLogFile } from './log-rotation';
import { Redactor } from './redaction';

export const redactor = new Redactor();

export type AppLogger = Pick<typeof log, 'debug' | 'info' | 'warn' | 'error'>;

let engineLogger: typeof log | undefined;

function configure(logger: typeof log, file: string, debug: boolean): void {
  logger.transports.file.resolvePathFn = () => file;
  logger.transports.file.maxSize = LOG_MAX_BYTES;
  logger.transports.file.archiveLogFn = (old) => rotateLogFile(old.path);
  logger.transports.file.level = debug ? 'debug' : 'info';
  logger.transports.console.level = process.env.NODE_ENV === 'production' ? false : 'info';
  // OBS-1: every line goes through the redaction filter.
  logger.hooks.push((message) => ({
    ...message,
    data: message.data.map((d: unknown) => redactor.redactValue(d)),
  }));
}

/** OBS-1: `<userData>/logs/main.log` and `engine.log`, rotating at 5 MB × 5 files. */
export function setupLogging(logsDir: string, debug: boolean): AppLogger {
  configure(log, join(logsDir, 'main.log'), debug);
  engineLogger = log.create({ logId: 'engine' });
  configure(engineLogger, join(logsDir, 'engine.log'), debug);
  log.errorHandler.startCatching({ showDialog: false });
  return log;
}

export function setDebugLogging(debug: boolean): void {
  for (const l of [log, engineLogger]) {
    if (l) l.transports.file.level = debug ? 'debug' : 'info';
  }
}

/** Writes an engine/job line to engine.log with the job id. */
export function engineLog(level: LogLevel, jobId: string, message: string): void {
  (engineLogger ?? log)[level](`[${jobId}] ${message}`);
}

export { log };
