import { describe } from 'vitest';
import { testCoast } from './coast-measure.ts';

describe('coast at 38 km per field', () => testCoast(38, 18));
