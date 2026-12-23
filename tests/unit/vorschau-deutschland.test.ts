import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Deutschland, 38 km je Feld', () => testPreview('deutschland', { hasPlan: false, homes: { Deutschland: [112, 0] } }));
