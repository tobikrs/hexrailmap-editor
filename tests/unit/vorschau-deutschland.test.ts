import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Deutschland, 38 km je Feld', () => testPreview('deutschland', { hasPlan: false, sliders: [[0, 0], [203, 0], [248, 0], [388, 0]], homes: { Deutschland: [112, 0] } }));
