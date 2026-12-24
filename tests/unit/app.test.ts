import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import App from '../../src/ui/App.svelte';

test('the user interface compiles and shows heading and tools', () => {
  const { body } = render(App);
  expect(body).toContain('Dampfross Map-Editor</h1>');
  expect(body).toContain('Gelände malen');
});
