import { describe } from 'vitest';
import { testCoast } from './kueste-messen.ts';

describe('Küste bei 106 km je Feld', () => testCoast(106, 2));
