import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Schweiz, 11,5 km je Feld', () => testPreview('schweiz', { hasPlan: true, homes: { Schweiz: [211, 0], Italien: [104, 0] } }));
