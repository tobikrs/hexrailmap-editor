<script lang="ts">
  import { FILE_EXTENSION, parsePlan } from '../core/file.ts';
  import { namesIn } from '../core/redact.ts';
  import { inGame, type Plan } from '../core/plan.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import ReportButton from './ReportButton.svelte';
  import { detailOf, reporting } from './reporting.svelte.ts';
  import { download, loadEarlier, type EarlierPlan } from './storage.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  interface Entry extends EarlierPlan {
    /** `null`: unreadable, for instance from a newer program version. */
    plan: Plan | null;
  }

  const read = async (): Promise<Entry[]> =>
    (await loadEarlier()).map((entry) => {
      reporting.remember(...namesIn(entry.text));
      try {
        return { ...entry, plan: parsePlan(entry.text) };
      } catch {
        return { ...entry, plan: null };
      }
    });
  const entries = read();

  const when = (at: number): string =>
    new Date(at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const describe = ({ plan, at }: Entry): string => {
    if (!plan) return `Nicht lesbar, als Datei sichern. ${when(at)}`;
    const count = plan.places.filter(inGame).length;
    return `${plan.cols} × ${plan.rows} Felder, ${count} ${count === 1 ? 'Ort' : 'Orte'}. ${when(at)}`;
  };

  function open({ plan, text }: Entry): void {
    if (plan) {
      editor.replace(plan, 'Früheren Plan öffnen');
      editor.filePlan = null;
      editor.notify('Früherer Plan geöffnet.');
    } else {
      download(text, `Früherer Plan${FILE_EXTENSION}`, 'application/json');
      editor.notify(`Gespeichert als „Früherer Plan${FILE_EXTENSION}“ im Download-Ordner.`);
    }
    onclose();
  }
</script>

<Dialog title="Frühere Pläne" width="34rem" {onclose}>
  {#await entries then list}
    {#if list.length}
      <ul>
        {#each list as entry (entry.text)}
          <li>
            <button type="button" class="quiet" onclick={() => open(entry)}>
              <b>{entry.plan?.title || 'Plan ohne Titel'}</b>
              <span class="note">{describe(entry)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="note">
      {list.length ? '' : 'Noch keine. '}Hier liegen die letzten zehn Pläne, die ein neuer Plan, eine
      Datei, ein Beispiel oder ein anderes Fenster ersetzt hat. Sie verschwinden mit den Browserdaten.
    </p>
  {:catch error}
    <p class="note">Der Browser gibt die früheren Pläne nicht heraus.</p>
    <ReportButton request={{ error: `Der Browser gibt die früheren Pläne nicht heraus.\n${detailOf(error)}` }} />
  {/await}
</Dialog>

<style>
  ul {
    margin-bottom: var(--s4);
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
  b {
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
