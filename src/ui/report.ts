/** What a report to GitHub carries, and the link that opens the filled in form there. */
import { redact } from '../core/redact.ts';
import { REPOSITORY_URL } from '../geo/services.ts';

export type ReportKind = 'bug' | 'wish';

export interface Excerpt {
  lat: number;
  lon: number;
  metersPerField: number;
  cols: number;
  rows: number;
}

export interface ReportData {
  kind: ReportKind;
  version: string;
  browser: string;
  /** Raw error text; it only leaves through `redact`. */
  error?: string;
  /** Size of the open plan and, if there is one, its number of places. */
  plan?: { cols: number; rows: number; places?: number };
  /** Only if the user has ticked it. */
  excerpt?: Excerpt;
}

/** A field of the issue form: `name` is its `id` there. */
export interface ReportField {
  name: 'version' | 'browser' | 'plan' | 'error' | 'excerpt';
  label: string;
  value: string;
}

/** Too long links fail at GitHub. */
export const MAX_LINK = 6000;
const MAX_ERROR = 1500;

const TEMPLATES: Record<ReportKind, string> = { bug: 'bug_report.yml', wish: 'feature_request.yml' };

function linkOf(kind: ReportKind, fields: readonly ReportField[]): string {
  const query = new URLSearchParams({ template: TEMPLATES[kind] });
  for (const { name, value } of fields) query.set(name, value);
  return `${REPOSITORY_URL}/issues/new?${query}`;
}

/**
 * Everything that goes along, in the form in which it goes. `secrets` are title, names, file names and search
 * words; none of them may get through in the error text. A wish only carries the version.
 */
export function reportFields(data: ReportData, secrets: readonly string[]): ReportField[] {
  const fields: ReportField[] = [{ name: 'version', label: 'Version', value: data.version }];
  if (data.kind === 'wish') return fields;
  fields.push({ name: 'browser', label: 'Browser', value: data.browser });
  if (data.plan) {
    const { cols, rows, places } = data.plan;
    const count = places === undefined ? '' : `, ${places} places`;
    fields.push({ name: 'plan', label: 'Plan', value: `${cols} x ${rows} fields${count}` });
  }
  if (data.excerpt) {
    const { lat, lon, metersPerField, cols, rows } = data.excerpt;
    fields.push({
      name: 'excerpt',
      label: 'Kartenausschnitt',
      value: `lat ${lat.toFixed(5)}, lon ${lon.toFixed(5)}, ${Math.round(metersPerField)} m per field, ${cols} x ${rows} fields`,
    });
  }
  if (data.error) {
    let error = redact(data.error, secrets);
    if (error.length > MAX_ERROR) error = `${error.slice(0, MAX_ERROR)} […]`;
    const field: ReportField = { name: 'error', label: 'Fehlertext', value: error };
    fields.push(field);
    // Encoded, a character can take up to nine.
    while (linkOf(data.kind, fields).length > MAX_LINK && field.value.length > 20) {
      field.value = `${field.value.slice(0, Math.floor(field.value.length * 0.8))} […]`;
    }
  }
  return fields;
}

export const reportLink = (data: ReportData, secrets: readonly string[]): string =>
  linkOf(data.kind, reportFields(data, secrets));
