import {
  CaptureIpcInputs,
  err,
  FULL_EDITION_CHANNELS,
  IpcInputs,
  ok,
  PreviewIpcInputs,
  type PreviewChannel,
  type PreviewIpcOutputs,
  type CaptureChannel,
  type CaptureIpcOutputs,
  type Channel,
  type Edition,
  type IpcOutputs,
  type Result,
} from '@scrapper/contracts';
import type { z } from 'zod';
import { isAppFailure, zodIssues } from '../errors';

/** The parts of an Electron `IpcMainInvokeEvent` the router uses. */
export interface InvokeEvent {
  sender: { id: number };
  senderFrame?: { url: string } | null;
}

export interface IpcMainLike {
  handle(channel: string, listener: (event: InvokeEvent, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface SenderPolicy {
  /** The app renderer origin (main window). */
  isAppFrame(url: string): boolean;
  /** webContents ids of open capture toolbars. */
  isCaptureToolbar(webContentsId: number): boolean;
  /** webContents ids of open preview toolbars. */
  isPreviewToolbar?(webContentsId: number): boolean;
}

export interface RouterOptions {
  edition: Edition;
  senders: SenderPolicy;
  /** Unexpected errors (mapped to INTERNAL). */
  onError?: (channel: string, error: unknown) => void;
}

type Input<C extends Channel> = z.output<(typeof IpcInputs)[C]>;
type CaptureInput<C extends CaptureChannel> = z.output<(typeof CaptureIpcInputs)[C]>;
type PreviewInput<C extends PreviewChannel> = z.output<(typeof PreviewIpcInputs)[C]>;

export type Handler<C extends Channel> = (
  input: Input<C>,
  event: InvokeEvent,
) => IpcOutputs[C] | Promise<IpcOutputs[C]>;
export type CaptureHandler<C extends CaptureChannel> = (
  input: CaptureInput<C>,
  event: InvokeEvent,
) => CaptureIpcOutputs[C] | Promise<CaptureIpcOutputs[C]>;

export type PreviewHandler<C extends PreviewChannel> = (
  input: PreviewInput<C>,
  event: InvokeEvent,
) => PreviewIpcOutputs[C] | Promise<PreviewIpcOutputs[C]>;

import { APP_INVOKE_CHANNEL, CAPTURE_INVOKE_CHANNEL, PREVIEW_INVOKE_CHANNEL } from './channels';

export { APP_INVOKE_CHANNEL, CAPTURE_INVOKE_CHANNEL, PREVIEW_INVOKE_CHANNEL };

const SENDER_REJECTED = 'This request is not allowed from this window.';

/** IPC router: allow-list, Zod validation, sender checks and `Result` mapping (PART 8 §2.1). */
export class IpcRouter {
  private readonly app = new Map<string, Handler<Channel>>();
  private readonly capture = new Map<string, CaptureHandler<CaptureChannel>>();
  private readonly preview = new Map<string, PreviewHandler<PreviewChannel>>();

  constructor(private readonly opts: RouterOptions) {}

  handle<C extends Channel>(channel: C, handler: Handler<C>): this {
    if (this.opts.edition !== 'full' && FULL_EDITION_CHANNELS.includes(channel)) return this;
    this.app.set(channel, handler as unknown as Handler<Channel>);
    return this;
  }

  handleCapture<C extends CaptureChannel>(channel: C, handler: CaptureHandler<C>): this {
    if (this.opts.edition !== 'full') return this;
    this.capture.set(channel, handler as unknown as CaptureHandler<CaptureChannel>);
    return this;
  }

  handlePreview<C extends PreviewChannel>(channel: C, handler: PreviewHandler<C>): this {
    if (this.opts.edition !== 'full') return this;
    this.preview.set(channel, handler as unknown as PreviewHandler<PreviewChannel>);
    return this;
  }

  get registeredChannels(): string[] {
    return [...this.app.keys()];
  }

  get registeredCaptureChannels(): string[] {
    return [...this.capture.keys()];
  }

  /** Renderer → main calls (`window.api.invoke`). */
  async dispatch(event: InvokeEvent, channel: unknown, input: unknown): Promise<Result<unknown>> {
    const frameUrl = event.senderFrame?.url;
    if (
      !frameUrl ||
      !this.opts.senders.isAppFrame(frameUrl) ||
      // The capture toolbar has its own, smaller channel set.
      this.opts.senders.isCaptureToolbar(event.sender.id) ||
      this.opts.senders.isPreviewToolbar?.(event.sender.id)
    ) {
      return err('PERMISSION_DENIED', SENDER_REJECTED);
    }
    if (typeof channel !== 'string' || !Object.hasOwn(IpcInputs, channel)) {
      return err('VALIDATION_ERROR', 'Unknown request.', { channel: String(channel) });
    }
    const handler = this.app.get(channel);
    if (!handler) return err('UNSUPPORTED', 'This feature is not available in this edition.');
    return this.run(channel, IpcInputs[channel as Channel], handler, input, event);
  }

  /** Capture toolbar → main calls; only the capture toolbar's webContents may call them. */
  async dispatchCapture(
    event: InvokeEvent,
    channel: unknown,
    input: unknown,
  ): Promise<Result<unknown>> {
    if (!this.opts.senders.isCaptureToolbar(event.sender.id)) {
      return err('PERMISSION_DENIED', SENDER_REJECTED);
    }
    if (typeof channel !== 'string' || !Object.hasOwn(CaptureIpcInputs, channel)) {
      return err('VALIDATION_ERROR', 'Unknown request.', { channel: String(channel) });
    }
    const handler = this.capture.get(channel);
    if (!handler) return err('UNSUPPORTED', 'This feature is not available in this edition.');
    return this.run(channel, CaptureIpcInputs[channel as CaptureChannel], handler, input, event);
  }

  /** Preview toolbar → main calls; only a preview toolbar's webContents may call them. */
  async dispatchPreview(
    event: InvokeEvent,
    channel: unknown,
    input: unknown,
  ): Promise<Result<unknown>> {
    if (!this.opts.senders.isPreviewToolbar?.(event.sender.id)) {
      return err('PERMISSION_DENIED', SENDER_REJECTED);
    }
    if (typeof channel !== 'string' || !Object.hasOwn(PreviewIpcInputs, channel)) {
      return err('VALIDATION_ERROR', 'Unknown request.', { channel: String(channel) });
    }
    const handler = this.preview.get(channel);
    if (!handler) return err('UNSUPPORTED', 'This feature is not available in this edition.');
    return this.run(channel, PreviewIpcInputs[channel as PreviewChannel], handler, input, event);
  }

  private async run(
    channel: string,
    schema: z.ZodType,
    handler: (input: never, event: InvokeEvent) => unknown,
    input: unknown,
    event: InvokeEvent,
  ): Promise<Result<unknown>> {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return err('VALIDATION_ERROR', 'Some fields are not valid.', {
        issues: zodIssues(parsed.error.issues),
      });
    }
    try {
      const data = await handler(parsed.data as never, event);
      return ok(data === undefined ? null : data);
    } catch (e) {
      if (isAppFailure(e)) return { ok: false, error: e.toAppError() };
      this.opts.onError?.(channel, e);
      return err('INTERNAL', 'Something went wrong. Details are in the log.');
    }
  }

  /** Registers the invoke channels on `ipcMain`. */
  attach(ipcMain: IpcMainLike): () => void {
    ipcMain.handle(APP_INVOKE_CHANNEL, (e, channel, input) => this.dispatch(e, channel, input));
    ipcMain.handle(CAPTURE_INVOKE_CHANNEL, (e, channel, input) =>
      this.dispatchCapture(e, channel, input),
    );
    ipcMain.handle(PREVIEW_INVOKE_CHANNEL, (e, channel, input) =>
      this.dispatchPreview(e, channel, input),
    );
    return () => {
      ipcMain.removeHandler(PREVIEW_INVOKE_CHANNEL);
      ipcMain.removeHandler(APP_INVOKE_CHANNEL);
      ipcMain.removeHandler(CAPTURE_INVOKE_CHANNEL);
    };
  }
}
