import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: Switzerland, 11.5 km per field', () => testPreview('schweiz', { hasPlan: true, sliders: [[0, 0], [183, 0], [257, 0], [257, 0]], homes: { Schweiz: [211, 0], Italien: [104, 0] } }));
