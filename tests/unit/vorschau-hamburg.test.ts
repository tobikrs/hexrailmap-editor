import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Hamburg, 1,3 km je Feld', () => testPreview('hamburg', { hasPlan: true, homes: {} }));
