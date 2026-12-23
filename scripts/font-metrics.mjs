// Erzeugt src/render/font-metrics.json aus den Schriftdateien. Aufruf: node scripts/font-metrics.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';

const base = new URL('../node_modules/@expo-google-fonts/fira-sans/', import.meta.url);
const files = {
  medium: '500Medium/FiraSans_500Medium.ttf',
  bold: '700Bold/FiraSans_700Bold.ttf',
  italic: '400Regular_Italic/FiraSans_400Regular_Italic.ttf',
};
const FIRST = 0x20;
const LAST = 0x24f;
const result = { first: FIRST };
for (const [name, file] of Object.entries(files)) {
  const font = fontkit.create(readFileSync(new URL(file, base)));
  result[name] = Array.from({ length: LAST - FIRST + 1 }, (_, i) =>
    Math.round((font.glyphForCodePoint(FIRST + i).advanceWidth / font.unitsPerEm) * 1000),
  );
}
writeFileSync(new URL('../src/render/font-metrics.json', import.meta.url), `${JSON.stringify(result)}\n`);
