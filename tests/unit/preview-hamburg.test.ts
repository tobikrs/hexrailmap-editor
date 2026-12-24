import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: Hamburg, 1.3 km per field', () => testPreview('hamburg', { hasPlan: true, sliders: [[0, 0], [185, 7], [214, 7], [223, 7]], homes: {} }));
