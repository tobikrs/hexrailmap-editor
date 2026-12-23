import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Schweiz, 11,5 km je Feld', () => testPreview('schweiz', true));
