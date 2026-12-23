import { describe } from 'vitest';
import { testPreview } from './vorschau-messen.ts';

describe('Vorschau: Schären vor Norwegen und Schweden, 3 km je Feld', () => testPreview('schaeren', { hasPlan: true, homes: { Norwegen: [21, 2], Schweden: [21, 2] }, rivers: 0, water: 0.06 }));
