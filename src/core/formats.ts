/**
 * Print formats. A field is always 12 mm wide, so the paper decides how many fields a plan has.
 * The plan file stores no format: it follows from columns and rows.
 */
export type PaperSize = 'A3' | 'A2' | 'A1';

export interface Format {
  readonly paper: PaperSize;
  readonly portrait: boolean;
  readonly cols: number;
  readonly rows: number;
  /** White border in mm that a single sheet of this format keeps free. */
  readonly margin: number;
}

const format = (paper: PaperSize, portrait: boolean, cols: number, rows: number): Format => ({
  paper,
  portrait,
  cols,
  rows,
  // Print shops ask for up to 15 mm on posters.
  margin: paper === 'A3' ? 10 : 15,
});

/** Smallest first, landscape before portrait. The first one is the default. */
export const FORMATS: readonly Format[] = [
  format('A3', false, 32, 24),
  format('A3', true, 22, 34),
  format('A2', false, 46, 34),
  format('A2', true, 31, 51),
  format('A1', false, 66, 51),
  format('A1', true, 46, 75),
];

export const PAPERS: readonly PaperSize[] = ['A3', 'A2', 'A1'];

export const formatFor = (paper: PaperSize, portrait: boolean): Format =>
  FORMATS.find((f) => f.paper === paper && f.portrait === portrait)!;

/** The format with exactly these fields, `null` for a custom size. */
export const formatOf = (cols: number, rows: number): Format | null =>
  FORMATS.find((f) => f.cols === cols && f.rows === rows) ?? null;

export const formatName = (f: Format): string => `${f.paper} ${f.portrait ? 'hoch' : 'quer'}`;

/** From this ratio of height to width an area is clearly upright; its inverse makes it clearly wide. */
const CLEARLY = 1.25;

/**
 * The format to offer for a searched area that does not suit the chosen one: the same paper, turned.
 * `null` if the frame fits or the size is custom.
 */
export function turnedFor(cols: number, rows: number, area: { width: number; height: number }): Format | null {
  const current = formatOf(cols, rows);
  if (!current) return null;
  const ratio = area.height / area.width;
  const wrong = current.portrait ? ratio <= 1 / CLEARLY : ratio >= CLEARLY;
  return wrong ? formatFor(current.paper, !current.portrait) : null;
}
