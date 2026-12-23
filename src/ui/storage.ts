import { get, set } from 'idb-keyval';
import { parsePlan, serializePlan } from '../core/file.ts';
import type { Plan } from '../core/plan.ts';

const KEY = 'aktueller-plan';

export async function loadAutosave(): Promise<Plan | null> {
  const text = await get<string>(KEY);
  return text === undefined ? null : parsePlan(text);
}

export const writeAutosave = (plan: Plan): Promise<void> => set(KEY, serializePlan(plan));

export function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
