<script lang="ts">
  import ReportButton from './ReportButton.svelte';
  import { detailOf } from './reporting.svelte.ts';
  import { brokenFerries } from '../core/ferries.ts';
  import { fileName } from '../core/file.ts';
  import { HEX_MM } from '../core/hex.ts';
  import type { Sheet } from '../render/shapes.ts';
  import { buildSupplements } from '../render/sheet.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import {
    buildPages,
    buildShopSheet,
    buildShopSupplements,
    DEFAULT_BLEED,
    layoutPages,
    MAX_BLEED,
    pageCount,
    shopPaper,
    singleSheetBeyondA3,
    type Paper,
  } from '../render/tiling.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { exportPdf, exportPng, exportShopPdf, exportSvg } from './export.ts';
  import Icon from './Icon.svelte';
  import { download } from './storage.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  // The plan does not change while the dialog is open.
  // svelte-ignore state_referenced_locally
  const plan = editor.plan;
  const broken = brokenFerries(plan).length;
  /** Pages of the supplement: one with two W6, more with many numbers. */
  const listPages = buildSupplements(plan).length;
  const mm = (value: number) => value.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  const home = (['A3', 'A4'] as Paper[]).flatMap((paper) =>
    [false, true]
      .map((fit) => ({ id: `${paper}${fit ? '-klein' : ''}`, paper, fit, layout: layoutPages(plan, { paper, fit }) }))
      // Only offer “Verkleinert” (scaled down) if it changes anything.
      .filter(({ fit, layout }) => !fit || layout.scale < 1),
  );
  const paper = shopPaper(plan);
  const shop = paper && { id: 'druckerei', paper, fit: false, layout: layoutPages(plan, { paper, fit: false }) };

  // A plan that needs more than A3 starts with the print shop, every other one at home.
  let choice = $state(singleSheetBeyondA3(plan) ? 'druckerei' : home[0]!.id);
  let bleed = $state<number | null>(DEFAULT_BLEED);
  let inkSaving = $state(false);
  let supplement = $state(false);
  type Kind = 'pdf' | 'beiblatt' | 'png' | 'svg';
  let busy = $state<Kind | null>(null);
  let error = $state('');
  let detail = $state('');

  const forShop = $derived(choice === 'druckerei');
  const cut = $derived(Math.min(MAX_BLEED, Math.max(0, bleed ?? DEFAULT_BLEED)));
  const variant = $derived(forShop ? shop! : home.find((v) => v.id === choice)!);
  const pages = $derived(
    forShop
      ? [
          buildShopSheet(plan, { bleed: cut, inkSaving }),
          ...(supplement ? buildShopSupplements(plan, { bleed: cut, inkSaving }) : []),
        ]
      : buildPages(plan, { paper: variant.paper, fit: variant.fit, inkSaving, supplement }),
  );

  /** Caption under the sheet for the print shop: final format and what the dashed line means. */
  const finalFormat = $derived.by(() => {
    const { paper, pageWidth, pageHeight } = variant.layout;
    const format = `${paper} ${pageWidth > pageHeight ? 'quer' : 'hoch'}, ${mm(pageWidth)} × ${mm(pageHeight)} mm`;
    return cut > 0
      ? `${format}. Gestrichelt: Schnittkante, der Beschnitt außen wird abgeschnitten`
      : `${format}. Gestrichelt: Schnittkante, ohne Beschnitt`;
  });

  // Preview: all pages at the same scale, the map sheets arranged as they are glued.
  const GAP = 16;
  const CAPTION = 24;
  let boxWidth = $state(0);
  let boxHeight = $state(0);
  const mapCount = $derived(forShop ? 1 : pageCount(variant.layout));
  const mapPages = $derived(pages.slice(0, mapCount));
  /** The pages of the supplement, more than one with many numbers. */
  const extras = $derived(pages.slice(mapCount));
  const pxPerMm = $derived.by(() => {
    const { columns, rows } = variant.layout;
    const { width, height } = pages[0]!;
    const across = columns * width + extras.reduce((sum, page) => sum + page.width, 0);
    const gaps = columns - 1 + extras.length;
    const fitted = Math.min(
      (boxWidth - 2 * GAP - gaps * GAP) / across,
      (boxHeight - 2 * GAP - rows * CAPTION - (rows - 1) * GAP) / (rows * height),
      (boxHeight - 2 * GAP - CAPTION) / (extras[0]?.height ?? 1),
    );
    // With many sheets, rather page through than show postage stamps.
    return Math.max(150 / width, fitted);
  });

  const describe = ({ layout, fit }: (typeof home)[number]): string => {
    const count = pageCount(layout);
    const field = `Feld ${mm(HEX_MM * layout.scale)} mm`;
    if (count === 1) return fit ? `1 Blatt zur Probe, ${field}` : `1 Blatt, Originalgröße: ${field}`;
    return `${count} Blätter zum Zusammenkleben, ${field}`;
  };

  async function run(kind: Kind): Promise<void> {
    busy = kind;
    error = '';
    try {
      const name = fileName(plan, `.${kind}`);
      if (kind === 'pdf' || kind === 'beiblatt') {
        const { paper, fit } = variant;
        const part = kind === 'pdf' ? 'map' : 'supplement';
        const file = forShop ? fileName(plan, ` Druckerei ${part === 'map' ? paper : 'Beiblatt'}.pdf`) : name;
        const bytes = forShop
          ? await exportShopPdf(plan, { bleed: cut, inkSaving, part })
          : await exportPdf(plan, { paper, fit, inkSaving, supplement });
        download(bytes as Uint8Array<ArrayBuffer>, file, 'application/pdf');
        done = `„${file}“ liegt im Download-Ordner.`;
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
      detail = detailOf(reason);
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
      data-testid="druckseite"
      >{@html shapesToSvg(page.shapes)}{#if page.bleed !== undefined}<rect
          class="cut"
          data-testid="schnittkante"
          x={page.bleed}
          y={page.bleed}
          width={page.width - 2 * page.bleed}
          height={page.height - 2 * page.bleed}
        />{/if}</svg
    >
    <figcaption>{caption}</figcaption>
  </figure>
{/snippet}

<Dialog title="Drucken und exportieren" width="92rem" {onclose}>
  <div class="columns">
    <div class="options">
      <fieldset>
        <legend>Für die Druckerei</legend>
        {#if shop}
          <label>
            <input type="radio" name="papier" value={shop.id} bind:group={choice} data-focus={forShop || undefined} />
            <span><b>{shop.paper}, ein Bogen</b><br /><small>Originalgröße: Feld {mm(HEX_MM)} mm</small></span>
          </label>
          {#if forShop}
            <div class="bleed">
              <label>
                <span>Beschnitt je Seite</span>
                <span class="amount">
                  <input
                    type="number"
                    min="0"
                    max={MAX_BLEED}
                    step="0.5"
                    bind:value={bleed}
                    onchange={() => (bleed = cut)}
                    aria-describedby="beschnitt-hinweis"
                  />
                  mm
                </span>
              </label>
              <small id="beschnitt-hinweis">
                Steht im Datenblatt der Druckerei. Die Datei misst
                {mm(shop.layout.pageWidth + 2 * cut)} × {mm(shop.layout.pageHeight + 2 * cut)} mm.
                {#if shop.paper === 'A3'}
                  Bei A3 bleiben 10 mm Rand zur Schnittkante, manche Druckereien verlangen 15 mm.
                {/if}
              </small>
            </div>
          {/if}
        {:else}
          <p class="note">Der Plan ist größer als A1 und passt deshalb auf keinen Bogen.</p>
        {/if}
      </fieldset>
      <fieldset>
        <legend>Selbst drucken</legend>
        {#each home as v (v.id)}
          <label>
            <input type="radio" name="papier" value={v.id} bind:group={choice} data-focus={choice === v.id || undefined} />
            <span><b>{v.paper}{v.fit ? ', verkleinert' : ''}</b><br /><small>{describe(v)}</small></span>
          </label>
        {/each}
      </fieldset>
      <fieldset>
        <legend>Extras</legend>
        <label>
          <input type="checkbox" bind:checked={inkSaving} />
          <span><b>Tintensparend</b></span>
        </label>
        <label>
          <input type="checkbox" bind:checked={supplement} />
          <span>
            <b>Mit Beiblatt</b><br />
            <small>
              {forShop
                ? `Bei der Druckerei eine eigene Datei, ${listPages === 1 ? 'eine Seite' : `${listPages} Seiten`} A4`
                : `Ortsliste und Baukosten als ${listPages === 1 ? 'A4-Seite' : `${listPages} A4-Seiten`} im PDF`}
            </small>
          </span>
        </label>
      </fieldset>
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
        {#if forShop && supplement}
          <!-- A button of its own: a browser may silently drop a second file saved by one click. -->
          <button type="button" disabled={busy !== null} onclick={() => run('beiblatt')}>
            {busy === 'beiblatt' ? 'PDF wird erzeugt …' : 'Beiblatt speichern'}
          </button>
        {/if}
        <p class="note">
          {forShop
            ? 'Farben in CMYK, Schriften eingebettet, ohne Schnittmarken. Vor dem Bestellen das Datenblatt vergleichen.'
            : 'Beim Drucken „Tatsächliche Größe“ oder 100 % einstellen. Die Kontrollstrecke muss 100 mm messen.'}
        </p>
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
      {#if error}
        <p class="alert error" role="alert"><Icon name="error" /><span>{error}</span></p>
        <ReportButton request={{ error: `${error}\n${detail}` }} />
      {/if}
      <p role="status" class={{ alert: true, empty: !done }}>
        {#if done}<Icon name="ok" /><span>{done}</span>{/if}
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
              forShop
                ? finalFormat
                : mapPages.length === 1
                  ? variant.paper
                  : `Blatt ${i + 1} von ${mapPages.length}, ${variant.paper}`,
            )}
          {/each}
        </div>
        {#each extras as page, i (i)}
          {@render sheet(page, mapCount + i + 1, extras.length === 1 ? 'Beiblatt, A4' : `Beiblatt ${i + 1} von ${extras.length}, A4`)}
        {/each}
      </div>
    </div>
  </div>
</Dialog>

<style>
  .columns {
    display: grid;
    grid-template-columns: 18rem minmax(0, 1fr);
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
  .bleed {
    display: grid;
    gap: var(--s1);
    margin-left: var(--s4);
    padding: var(--s2) var(--s3);
    border-radius: 12px;
    background: var(--desk);
  }
  .bleed label {
    align-items: center;
    justify-content: space-between;
  }
  .bleed small {
    color: var(--muted);
  }
  /* The unit stands inside the field. */
  .amount {
    display: flex;
    align-items: center;
    gap: var(--s1);
    height: var(--control);
    padding-right: var(--s2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--paper);
  }
  .amount:focus-within {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
  .amount input {
    width: 3.5rem;
    height: 100%;
    padding: 0;
    border: 0;
    background: none;
    outline: none;
    text-align: right;
  }
  .cut {
    fill: none;
    stroke: #c2189b;
    stroke-width: 1px;
    stroke-dasharray: 5 3;
    vector-effect: non-scaling-stroke;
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
  /* A short window: closer together, so that the buttons stay in view. */
  @media (max-height: 800px) {
    .options {
      gap: var(--s2);
    }
    fieldset,
    .actions {
      gap: var(--s1);
    }
    legend {
      margin-bottom: var(--s1);
    }
    label {
      line-height: 1.2;
    }
    .bleed {
      padding-block: var(--s1);
    }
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
