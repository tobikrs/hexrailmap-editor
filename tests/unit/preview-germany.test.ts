import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: Germany, 38 km per field', () => testPreview('deutschland', { hasPlan: false, sliders: [[0, 0], [203, 0], [248, 0], [388, 0]], homes: { Deutschland: [112, 0] } }));
