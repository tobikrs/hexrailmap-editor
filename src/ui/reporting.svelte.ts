/** Opens the report window from anywhere, and collects what must never go into a report. */
import type { Excerpt } from './report.ts';

export interface ReportRequest {
  /** Error text of the message the window was opened from. */
  error?: string;
  /** Excerpt in map mode; otherwise that of the open plan is offered. */
  excerpt?: Excerpt;
  /** The error is one of the generator: without the excerpt it can hardly be followed. */
  generator?: boolean;
}

export const reporting = new (class {
  request = $state.raw<ReportRequest | null>(null);
  /** Titles, names, file names and search words met since the start. */
  readonly secrets = new Set<string>();

  remember(...secrets: string[]): void {
    for (const secret of secrets) if (secret) this.secrets.add(secret);
  }
  open(request: ReportRequest = {}): void {
    this.request = request;
  }
  close(): void {
    this.request = null;
  }
})();

/** The technical side of a caught error. */
export const detailOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);
