import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Island bis Kasachstan, 213 km je Feld, Hochformat 22 × 34', () => testPreview('europa', { hasPlan: false, sliders: [[0, 0], [83, 0], [156, 0], [182, 0]], homes: { Frankreich: [13, 0] } }));
