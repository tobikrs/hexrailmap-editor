import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: Iceland to Kazakhstan, 213 km per field, portrait 22 × 34', () => testPreview('europa', { hasPlan: false, sliders: [[0, 0], [83, 0], [156, 0], [182, 0]], homes: { Frankreich: [13, 0] } }));
