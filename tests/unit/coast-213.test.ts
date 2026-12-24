import { describe } from 'vitest';
import { testCoast } from './coast-measure.ts';

describe('Küste bei 213 km je Feld', () => testCoast(213, 0));
