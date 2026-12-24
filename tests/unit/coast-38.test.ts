import { describe } from 'vitest';
import { testCoast } from './coast-measure.ts';

describe('Küste bei 38 km je Feld', () => testCoast(38, 18));
