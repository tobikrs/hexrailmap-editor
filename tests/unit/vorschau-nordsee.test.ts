import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Nordsee, 6 km je Feld', () => testPreview('nordsee', true));
