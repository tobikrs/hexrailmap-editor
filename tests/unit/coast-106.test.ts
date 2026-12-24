import { describe } from 'vitest';
import { testCoast } from './coast-measure.ts';

describe('coast at 106 km per field', () => testCoast(106, 2));
