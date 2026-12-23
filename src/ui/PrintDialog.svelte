<script lang="ts">
  import { brokenFerries } from '../core/ferries.ts';
  import { fileName } from '../core/file.ts';
  import { HEX_MM } from '../core/hex.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import { buildPages, layoutPages, pageCount, type Paper } from '../render/tiling.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { exportPdf, exportPng, exportSvg } from './export.ts';
  import { download } from './storage.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  // Der Plan ändert sich nicht, solange der Dialog offen ist.
  // svelte-ignore state_referenced_locally
  const plan = editor.plan;
  const broken = brokenFerries(plan).length;
  const mm = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  const variants = (['A3', 'A4'] as Paper[]).flatMap((paper) =>
    [false, true]
      .map((fit) => ({ id: `${paper}${fit ? '-klein' : ''}`, paper, fit, layout: layoutPages(plan, { paper, fit }) }))
      // „Verkleinert“ nur anbieten, wenn es etwas ändert.
      .filter(({ fit, layout }) => !fit || layout.scale < 1),
  );
  const large = pageCount(variants[0]!.layout) > 1;

  let choice = $state(variants[0]!.id);
  let inkSaving = $state(false);
  let supplement = $state(false);
  let busy = $state<'pdf' | 'png' | 'svg' | null>(null);
  let error = $state('');

  const variant = $derived(variants.find((v) => v.id === choice)!);
  const pages = $derived(
    buildPages(plan, { paper: variant.paper, fit: variant.fit, inkSaving, supplement }),
  );

  const describe = ({ layout, fit }: (typeof variants)[number]): string => {
    const count = pageCount(layout);
    const sheets = count === 1 ? '1 Blatt' : `${count} Blätter zum Zusammenkleben`;
    return `${sheets}, ${fit ? 'verkleinert: Feld' : 'Originalgröße: Feld'} ${mm(HEX_MM * layout.scale)} mm`;
  };

  async function run(kind: 'pdf' | 'png' | 'svg'): Promise<void> {
    busy = kind;
    error = '';
    try {
      const name = fileName(plan, `.${kind}`);
      if (kind === 'pdf') {
        const { paper, fit } = variant;
        const bytes = await exportPdf(plan, { paper, fit, inkSaving, supplement });
        download(bytes as Uint8Array<ArrayBuffer>, name, 'application/pdf');
        editor.notify(`„${name}“ gespeichert. Beim Drucken „Tatsächliche Größe“ wählen.`);
      } else if (kind === 'svg') {
        download(await exportSvg(plan, inkSaving), name, 'image/svg+xml');
        editor.notify(`„${name}“ gespeichert.`);
      } else {
        const { blob, dpi } = await exportPng(plan, inkSaving);
        download(blob, name, 'image/png');
        editor.notify(`„${name}“ mit ${dpi} dpi gespeichert.`);
      }
    } catch (reason) {
      console.warn('Export fehlgeschlagen', reason);
      error = 'Die Datei ließ sich nicht erzeugen. Bitte noch einmal versuchen.';
    } finally {
      busy = null;
    }
  }
</script>

<Dialog title="Drucken und exportieren" width="60rem" {onclose}>
  <div class="body">
    <div class="options">
      <fieldset>
        <legend>Papier</legend>
        {#each variants as v (v.id)}
          <label class="choice">
            <input type="radio" name="papier" value={v.id} bind:group={choice} />
            <span><b>{v.paper}{v.fit ? ', verkleinert' : ''}</b><br />{describe(v)}</span>
          </label>
        {/each}
      </fieldset>
      <label class="choice">
        <input type="checkbox" bind:checked={inkSaving} />
        <span><b>Tintensparend</b><br />Wasser und Hügel ohne kräftige Flächen</span>
      </label>
      <label class="choice">
        <input type="checkbox" bind:checked={supplement} />
        <span><b>Mit Beiblatt</b><br />Ortsliste und Baukosten als zusätzliche A4-Seite im PDF</span>
      </label>
      {#if large}
        <p class="note">Der Plan ist größer als ein A3-Blatt und wird deshalb aufgeteilt oder verkleinert.</p>
      {/if}
      {#if broken}
        <p class="warning">
          {broken === 1 ? 'Eine Fähre hat' : `${broken} Fähren haben`} keine Verbindung über Wasser und
          {broken === 1 ? 'fehlt' : 'fehlen'} auf dem Ausdruck.
        </p>
      {/if}
      <button type="button" class="primary" disabled={busy !== null} onclick={() => run('pdf')}>
        {busy === 'pdf' ? 'PDF wird erzeugt …' : 'PDF speichern'}
      </button>
      <p class="note">
        Im Druckfenster „Tatsächliche Größe“ oder 100 % einstellen und die Kontrollstrecke nachmessen.
      </p>
      <div class="images">
        <span>Als Bild:</span>
        <button type="button" disabled={busy !== null} onclick={() => run('png')}>PNG</button>
        <button type="button" disabled={busy !== null} onclick={() => run('svg')}>SVG</button>
      </div>
      {#if error}<p class="warning" role="alert">{error}</p>{/if}
    </div>
    <div class="preview" aria-label="Vorschau" role="group">
      {#each pages as page, i (i)}
        <svg
          viewBox="0 0 {page.width} {page.height}"
          style:max-width="{Math.min(100, (page.width / page.height) * (pages.length === 1 ? 70 : 52))}%"
          role="img"
          aria-label="Seite {i + 1}"
          data-testid="druckseite">{@html shapesToSvg(page.shapes)}</svg
        >
      {/each}
    </div>
  </div>
</Dialog>

<style>
  .body {
    display: grid;
    grid-template-columns: 19rem 1fr;
    gap: 1.4rem;
    padding: 0.8rem 1.2rem 1.2rem;
  }
  fieldset {
    margin: 0 0 0.8rem;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    color: var(--muted);
  }
  .choice {
    display: flex;
    gap: 0.6rem;
    margin-top: 0.6rem;
    cursor: pointer;
  }
  .choice span {
    line-height: 1.4;
  }
  .primary {
    width: 100%;
    margin-top: 1.2rem;
    padding: 0.55rem;
  }
  .note {
    margin: 0.7rem 0 0;
    color: var(--muted);
    line-height: 1.4;
  }
  .warning {
    margin: 0.7rem 0 0;
    color: var(--error);
    line-height: 1.4;
  }
  .images {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 1.2rem;
  }
  .preview {
    display: flex;
    flex-wrap: wrap;
    /* `safe`: Passen nicht alle Seiten hinein, bleibt die erste erreichbar. */
    align-content: safe center;
    justify-content: center;
    gap: 0.8rem;
    height: min(32rem, calc(100vh - 9rem));
    padding: 1rem;
    overflow-y: auto;
    border-radius: 5px;
    background: #cfcabb;
  }
  .preview svg {
    flex: 1 1 11rem;
    min-width: 0;
    height: fit-content;
    background: #fff;
    font-family: 'Fira Sans', sans-serif;
    font-kerning: none;
    font-variant-ligatures: none;
  }
</style>
