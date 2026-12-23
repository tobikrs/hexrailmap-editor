import { describe } from 'vitest';
import { testCoast } from './kueste-messen.ts';

describe('Küste bei 213 km je Feld', () => testCoast(213, 0));
