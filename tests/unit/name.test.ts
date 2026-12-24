import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test } from 'vitest';
import { APP_NAME, APP_SUBTITLE } from '../../src/core/app-name.ts';
import { createPlan } from '../../src/core/plan.ts';
import { renderPdf } from '../../src/render/pdf.ts';
import { buildPages } from '../../src/render/tiling.ts';
import { fonts } from './print-helper.ts';

const file = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('window title, package and license carry the new name', () => {
  expect(file('index.html')).toContain(`<title>${APP_NAME} – ${APP_SUBTITLE}</title>`);
  const manifest = JSON.parse(file('package.json')) as { name: string; license: string };
  expect([manifest.name, manifest.license]).toEqual(['hexrailmap-editor', 'AGPL-3.0-only']);
  expect(file('LICENSE')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
});

test('the PDF names the app as its creator, the plan keeps the name of the game', async () => {
  const sheets = buildPages(createPlan(12, 9), { paper: 'A4', fit: false });
  const document = await PDFDocument.load(await renderPdf(sheets, fonts, ''), { updateMetadata: false });
  expect(document.getCreator()).toBe(`${APP_NAME} (${APP_SUBTITLE})`);
  expect(document.getTitle()).toBe('Dampfross-Spielplan');
});
