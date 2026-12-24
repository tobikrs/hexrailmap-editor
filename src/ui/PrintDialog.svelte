<script lang="ts">
  import { brokenFerries } from '../core/ferries.ts';
  import { fileName } from '../core/file.ts';
  import { HEX_MM } from '../core/hex.ts';
  import type { Sheet } from '../render/shapes.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import {
    buildPages,
    layoutPages,
    pageCount,
    singleSheetBeyondA3,
    type Paper,
  } from '../render/tiling.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { exportPdf, exportPng, exportSvg } from './export.ts';
  import Icon from './Icon.svelte';
  import { download } from './storage.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  // Der Plan ändert sich nicht, solange der Dialog offen ist.
  // svelte-ignore state_referenced_locally
  const plan = editor.plan;
  const broken = brokenFerries(plan).length;
  const mm = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  const poster = singleSheetBeyondA3(plan);
  const home = (['A3', 'A4'] as Paper[]).flatMap((paper) =>
    [false, true]
      .map((fit) => ({ id: `${paper}${fit ? '-klein' : ''}`, paper, fit, layout: layoutPages(plan, { paper, fit }) }))
      // „Verkleinert“ nur anbieten, wenn es etwas ändert.
      .filter(({ fit, layout }) => !fit || layout.scale < 1),
  );
  const variants = poster
    ? [{ id: poster as string, paper: poster as Paper, fit: false, layout: layoutPages(plan, { paper: poster, fit: false }) }, ...home]
    : home;
  const large = pageCount(home[0]!.layout) > 1;

  let choice = $state(variants[0]!.id);
  let inkSaving = $state(false);
  let supplement = $state(false);
  let busy = $state<'pdf' | 'png' | 'svg' | null>(null);
  let error = $state('');

  const variant = $derived(variants.find((v) => v.id === choice)!);
  const pages = $derived(
    buildPages(plan, { paper: variant.paper, fit: variant.fit, inkSaving, supplement }),
  );

  // Vorschau: alle Seiten im selben Maßstab, die Kartenblätter so angeordnet, wie man sie klebt.
  const GAP = 16;
  const CAPTION = 24;
  let boxWidth = $state(0);
  let boxHeight = $state(0);
  const mapPages = $derived(supplement ? pages.slice(0, -1) : pages);
  const extra = $derived(supplement ? pages.at(-1) : undefined);
  const pxPerMm = $derived.by(() => {
    const { columns, rows } = variant.layout;
    const { width, height } = pages[0]!;
    const across = columns * width + (extra ? extra.width : 0);
    const gaps = columns - 1 + (extra ? 1 : 0);
    const fitted = Math.min(
      (boxWidth - 2 * GAP - gaps * GAP) / across,
      (boxHeight - 2 * GAP - rows * CAPTION - (rows - 1) * GAP) / (rows * height),
      (boxHeight - 2 * GAP - CAPTION) / (extra?.height ?? 1),
    );
    // Bei vielen Blättern lieber blättern als Briefmarken zeigen.
    return Math.max(150 / width, fitted);
  });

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
        done = `„${name}“ liegt im Download-Ordner.`;
      } else if (kind === 'svg') {
        download(await exportSvg(plan, inkSaving), name, 'image/svg+xml');
        done = `„${name}“ liegt im Download-Ordner.`;
      } else {
        const { blob, dpi } = await exportPng(plan, inkSaving);
        download(blob, name, 'image/png');
        done = `„${name}“ mit ${dpi} dpi liegt im Download-Ordner.`;
      }
    } catch (reason) {
      console.warn('Export fehlgeschlagen', reason);
      error = 'Die Datei ließ sich nicht erzeugen. Bitte noch einmal versuchen.';
      done = '';
    } finally {
      busy = null;
    }
  }
  let done = $state('');
</script>

{#snippet sheet(page: Sheet, number: number, caption: string)}
  <figure>
    <svg
      viewBox="0 0 {page.width} {page.height}"
      width={page.width * pxPerMm}
      height={page.height * pxPerMm}
      role="img"
      aria-label="Seite {number}"
      data-testid="druckseite">{@html shapesToSvg(page.shapes)}</svg
    >
    <figcaption>{caption}</figcaption>
  </figure>
{/snippet}

<Dialog title="Drucken und exportieren" width="92rem" {onclose}>
  <div class="columns">
    <div class="options">
      <fieldset>
        <legend>Papier</legend>
        {#each variants as v (v.id)}
          <label>
            <input type="radio" name="papier" value={v.id} bind:group={choice} />
            <span><b>{v.paper}{v.fit ? ', verkleinert' : ''}</b><br /><small>{describe(v)}</small></span>
          </label>
        {/each}
      </fieldset>
      <fieldset>
        <legend>Extras</legend>
        <label>
          <input type="checkbox" bind:checked={inkSaving} />
          <span><b>Tintensparend</b><br /><small>Wasser und Hügel ohne kräftige Flächen</small></span>
        </label>
        <label>
          <input type="checkbox" bind:checked={supplement} />
          <span><b>Mit Beiblatt</b><br /><small>Ortsliste und Baukosten als A4-Seite im PDF</small></span>
        </label>
      </fieldset>
      {#if large}
        <p class="note">
          {poster
            ? `Der Plan ist größer als A3. ${poster} ist ein Bogen für die Druckerei, A3 und A4 druckst du selbst.`
            : 'Der Plan ist größer als ein A3-Blatt und wird deshalb aufgeteilt oder verkleinert.'}
        </p>
      {/if}
      {#if broken}
        <p class="alert warning">
          <Icon name="warning" />
          <span>
            {broken === 1 ? 'Eine Fähre hat' : `${broken} Fähren haben`} keine Verbindung über Wasser und
            {broken === 1 ? 'fehlt' : 'fehlen'} auf dem Ausdruck.
          </span>
        </p>
      {/if}
      <div class="actions">
        <button type="button" class="primary" disabled={busy !== null} onclick={() => run('pdf')}>
          {busy === 'pdf' ? 'PDF wird erzeugt …' : 'PDF speichern'}
        </button>
        <div class="images">
          <span class="note">Als Bild</span>
          <button type="button" disabled={busy !== null} onclick={() => run('png')}
            >{busy === 'png' ? 'Moment …' : 'PNG'}</button
          >
          <button type="button" disabled={busy !== null} onclick={() => run('svg')}
            >{busy === 'svg' ? 'Moment …' : 'SVG'}</button
          >
        </div>
      </div>
      {#if error}<p class="alert error" role="alert"><Icon name="error" /><span>{error}</span></p>{/if}
      <p role="status" class={{ alert: true, empty: !done }}>
        {#if done}<Icon name="ok" /><span>{done}</span>{/if}
      </p>
      <p class="note">
        Beim Drucken „Tatsächliche Größe“ oder 100 % einstellen. Die Kontrollstrecke muss 100 mm messen.
      </p>
    </div>
    <div
      class="preview"
      aria-label="Seitenvorschau"
      role="group"
      bind:clientWidth={boxWidth}
      bind:clientHeight={boxHeight}
    >
      <div class="pages">
        <div class="map" style:grid-template-columns="repeat({variant.layout.columns}, auto)">
          {#each mapPages as page, i (i)}
            {@render sheet(
              page,
              i + 1,
              mapPages.length === 1 ? variant.paper : `Blatt ${i + 1} von ${mapPages.length}, ${variant.paper}`,
            )}
          {/each}
        </div>
        {#if extra}{@render sheet(extra, pages.length, 'Beiblatt, A4')}{/if}
      </div>
    </div>
  </div>
</Dialog>

<style>
  .columns {
    display: grid;
    grid-template-columns: 17rem minmax(0, 1fr);
    gap: var(--s5);
  }
  .options {
    display: grid;
    align-content: start;
    gap: var(--s4);
  }
  fieldset {
    display: grid;
    gap: var(--s2);
  }
  legend {
    margin-bottom: var(--s2);
    font-size: var(--text-s);
    color: var(--muted);
  }
  label {
    display: flex;
    gap: var(--s2);
    line-height: 1.3;
    cursor: pointer;
  }
  .actions {
    display: grid;
    gap: var(--s2);
  }
  .images {
    display: grid;
    grid-template-columns: auto 1fr 1fr;
    align-items: center;
    gap: var(--s2);
  }
  .empty {
    display: none;
  }
  .preview {
    display: grid;
    height: min(52rem, calc(100vh - 8.5rem));
    overflow: auto;
    background: var(--desk);
  }
  .pages {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    margin: auto;
    padding: 16px;
  }
  .map {
    display: grid;
    gap: 16px;
  }
  figure {
    margin: 0;
  }
  figure svg {
    display: block;
    outline: 1px solid var(--line);
    background: var(--paper);
    font-family: 'Fira Sans', sans-serif;
    font-kerning: none;
    font-variant-ligatures: none;
  }
  figcaption {
    height: 24px;
    padding-top: var(--s1);
    font-size: var(--text-s);
    text-align: center;
    color: var(--muted);
  }
  @media (max-width: 860px) {
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
    .preview {
      height: 24rem;
    }
  }
</style>
