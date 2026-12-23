import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Hamburg, 1,3 km je Feld', () => testPreview('hamburg', { hasPlan: true, sliders: [[0, 0], [185, 7], [214, 7], [223, 7]], homes: {} }));
