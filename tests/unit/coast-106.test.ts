import { describe } from 'vitest';
import { testCoast } from './coast-measure.ts';

describe('Küste bei 106 km je Feld', () => testCoast(106, 2));
