import { expect, test } from 'vitest';
import { operatorFrom } from '../../src/ui/operator.ts';

const NAME = 'Erika Beispiel';
const EMAIL = 'post@example.org';
const ADDRESS = 'Musterweg 1\n12345 Beispielstadt';

test('without any setting there is neither contact nor imprint', () => {
  expect(operatorFrom({})).toEqual({ contact: null, imprint: null });
});

test('contact needs name and mail address, the imprint a postal address and the name', () => {
  expect(operatorFrom({ VITE_CONTACT_NAME: NAME }).contact).toBeNull();
  expect(operatorFrom({ VITE_CONTACT_EMAIL: EMAIL }).contact).toBeNull();
  expect(operatorFrom({ VITE_CONTACT_NAME: NAME, VITE_CONTACT_EMAIL: EMAIL })).toEqual({
    contact: { name: NAME, email: EMAIL },
    imprint: null,
  });
  expect(operatorFrom({ VITE_IMPRINT_ADDRESS: ADDRESS }).imprint).toBeNull();
  expect(operatorFrom({ VITE_CONTACT_NAME: NAME, VITE_IMPRINT_ADDRESS: '  ' }).imprint).toBeNull();
});

test('the address may come in lines or with “\\n” written out', () => {
  for (const written of [ADDRESS, 'Musterweg 1\\n12345 Beispielstadt']) {
    expect(operatorFrom({ VITE_CONTACT_NAME: NAME, VITE_IMPRINT_ADDRESS: written }).imprint).toEqual({
      name: NAME,
      address: ['Musterweg 1', '12345 Beispielstadt'],
    });
  }
});
