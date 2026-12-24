/**
 * Who runs this copy of the app: contact and imprint. The details are never in the repository, the build takes
 * them from the environment.
 */
export interface Operator {
  /** `null` until both name and address for mail are known. */
  contact: { name: string; email: string } | null;
  /** `null` without a postal address, then there is no imprint at all. It needs the name, too. */
  imprint: { name: string; address: string[] } | null;
}

export interface OperatorSettings {
  readonly VITE_CONTACT_NAME?: string;
  readonly VITE_CONTACT_EMAIL?: string;
  readonly VITE_IMPRINT_ADDRESS?: string;
}

export function operatorFrom(settings: OperatorSettings): Operator {
  const name = settings.VITE_CONTACT_NAME?.trim() ?? '';
  const email = settings.VITE_CONTACT_EMAIL?.trim() ?? '';
  // One line per line break; a setting of a single line may write them as “\n”.
  const address = (settings.VITE_IMPRINT_ADDRESS ?? '')
    .split(/\r?\n|\\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return {
    contact: name && email ? { name, email } : null,
    imprint: name && address.length > 0 ? { name, address } : null,
  };
}
