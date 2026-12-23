import bold from '@expo-google-fonts/fira-sans/700Bold/FiraSans_700Bold.ttf?url';
import italic from '@expo-google-fonts/fira-sans/400Regular_Italic/FiraSans_400Regular_Italic.ttf?url';
import medium from '@expo-google-fonts/fira-sans/500Medium/FiraSans_500Medium.ttf?url';
import type { FontName } from '../render/shapes.ts';

/** Dieselben Schriftdateien für Bildschirm, PDF, SVG und PNG. */
export const FONT_URLS: Record<FontName, string> = { medium, bold, italic };

export const FONT_FACES: Record<FontName, { weight: string; style: string }> = {
  medium: { weight: '500', style: 'normal' },
  bold: { weight: '700', style: 'normal' },
  italic: { weight: '400', style: 'italic' },
};

/** `set`: auch die Schriften eines Workers. */
export async function registerFonts(set: FontFaceSet = document.fonts): Promise<void> {
  await Promise.all(
    (Object.keys(FONT_URLS) as FontName[]).map(async (name) => {
      const face = new FontFace('Fira Sans', `url(${FONT_URLS[name]})`, FONT_FACES[name]);
      set.add(await face.load());
    }),
  );
}
