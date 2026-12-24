<script lang="ts">
  import { parsePlan } from '../core/file.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { detailOf } from './reporting.svelte.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  // Generated with `node scripts/beispiele.ts`; only loaded when opened.
  const EXAMPLES = [
    {
      title: 'Deutschland',
      detail: 'Mit Ausland hinter der roten Grenze',
      load: () => import('../../beispiele/deutschland.dampfross.json?raw'),
    },
    {
      title: 'Nordseeküste',
      detail: 'Inseln mit Fähren',
      load: () => import('../../beispiele/nordseekueste.dampfross.json?raw'),
    },
    {
      title: 'Schweiz',
      detail: 'Viele Hügel, Seen und Flüsse',
      load: () => import('../../beispiele/schweiz.dampfross.json?raw'),
    },
  ];
  let loading = $state('');

  async function open({ title, load }: (typeof EXAMPLES)[number]): Promise<void> {
    loading = title;
    try {
      editor.replace(parsePlan((await load()).default), 'Beispiel öffnen');
      editor.markPristine();
      editor.filePlan = null;
      editor.notify(`Beispiel „${title}“ geöffnet.`);
    } catch (error) {
      console.warn('Beispiel nicht lesbar', error);
      editor.notify(`Das Beispiel „${title}“ ließ sich nicht laden.`, 'error', detailOf(error));
    }
    onclose();
  }
</script>

<Dialog title="Beispiel öffnen" {onclose}>
  <ul>
    {#each EXAMPLES as example (example.title)}
      <li>
        <button type="button" class="quiet" disabled={loading !== ''} onclick={() => open(example)}>
          <b>{example.title}</b>
          <span class="note">{loading === example.title ? 'Wird geladen …' : example.detail}</span>
        </button>
      </li>
    {/each}
  </ul>
  <p class="note">Der bisherige Plan bleibt unter „Datei“ > „Frühere Pläne“ erhalten.</p>
</Dialog>

<style>
  ul {
    border: 1px solid var(--line);
    background: var(--paper);
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  button {
    justify-content: space-between;
    width: 100%;
    min-height: 3rem;
    border-radius: 0;
  }
  button:focus-visible {
    outline-offset: -2px;
  }
  p {
    margin-top: var(--s4);
  }
</style>
