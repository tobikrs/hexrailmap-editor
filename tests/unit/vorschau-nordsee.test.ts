import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Nordsee, 6 km je Feld', () => testPreview('nordsee', { hasPlan: true, sliders: [[0, 0], [70, 3], [100, 3], [175, 4]], homes: { Deutschland: [4, 0], Niederlande: [4, 0] } }));
