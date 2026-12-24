import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: North Sea, 6 km per field', () => testPreview('nordsee', { hasPlan: true, sliders: [[0, 0], [64, 3], [100, 3], [175, 4]], homes: { Deutschland: [4, 0], Niederlande: [4, 0] } }));
