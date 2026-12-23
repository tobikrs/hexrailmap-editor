<script lang="ts">
  import { parsePlan } from '../core/file.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  // Erzeugt mit `node scripts/beispiele.ts`; wird erst beim Öffnen geladen.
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

  async function open({ title, load }: (typeof EXAMPLES)[number]): Promise<void> {
    try {
      editor.replace(parsePlan((await load()).default), 'Beispiel öffnen');
      editor.filePlan = null;
      editor.notify(`Beispiel „${title}“ geöffnet.`);
    } catch (error) {
      console.warn('Beispiel nicht lesbar', error);
      editor.notify(`Das Beispiel „${title}“ ließ sich nicht laden.`, 'error');
    }
    onclose();
  }
</script>

<Dialog title="Beispiel öffnen" {onclose}>
  <div class="body">
    {#each EXAMPLES as example (example.title)}
      <button type="button" onclick={() => open(example)}>
        <b>{example.title}</b>
        <span>{example.detail}</span>
      </button>
    {/each}
    <p>Der bisherige Plan lässt sich mit „Rückgängig“ zurückholen.</p>
  </div>
</Dialog>

<style>
  .body {
    padding: 0.8rem 1.2rem 1.2rem;
  }
  button {
    display: block;
    width: 100%;
    margin-top: 0.5rem;
    padding: 0.5rem 0.8rem;
    text-align: left;
  }
  span {
    display: block;
    color: var(--muted);
  }
  p {
    margin: 1rem 0 0;
    color: var(--muted);
  }
</style>
