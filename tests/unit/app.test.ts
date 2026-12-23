import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import App from '../../src/ui/App.svelte';

test('Oberfläche wird übersetzt und zeigt Überschrift und Werkzeuge', () => {
  const { body } = render(App);
  expect(body).toContain('Dampfross Map-Editor</h1>');
  expect(body).toContain('Gelände malen');
});
