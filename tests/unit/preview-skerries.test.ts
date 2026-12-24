import { describe } from 'vitest';
import { testPreview } from './preview-measure.ts';

describe('preview: skerries off Norway and Sweden, 3 km per field', () => testPreview('schaeren', { hasPlan: true, sliders: [[0, 0], [0, 0], [0, 0], [17, 0]], homes: { Norwegen: [21, 2], Schweden: [21, 2] }, rivers: 0, water: 0.06 }));
