import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Schweiz, 11,5 km je Feld', () => testPreview('schweiz', { hasPlan: true, sliders: [[0, 0], [183, 0], [257, 0], [257, 0]], homes: { Schweiz: [211, 0], Italien: [104, 0] } }));
