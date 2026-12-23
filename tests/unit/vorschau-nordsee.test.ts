import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Nordsee, 6 km je Feld', () => testPreview('nordsee', { hasPlan: true, homes: { Deutschland: [4, 0], Niederlande: [4, 0] } }));
