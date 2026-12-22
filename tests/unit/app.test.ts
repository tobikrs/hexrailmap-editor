import { render } from 'svelte/server';
import { expect, test } from 'vitest';
import App from '../../src/ui/App.svelte';

test('Startkomponente wird übersetzt und zeigt die Überschrift', () => {
  expect(render(App).body).toContain('<h1>Dampfross Map-Editor</h1>');
});
