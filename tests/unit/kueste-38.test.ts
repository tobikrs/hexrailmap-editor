import { describe } from 'vitest';
import { testCoast } from './kueste-messen.ts';

describe('Küste bei 38 km je Feld', () => testCoast(38, 18));
