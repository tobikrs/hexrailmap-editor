<script lang="ts">
  import { untrack } from 'svelte';
  import { formatFor, formatOf, PAPERS, type PaperSize } from '../core/formats.ts';
  import { boardSize } from '../core/hex.ts';
  import { MAX_COLS, MAX_ROWS, MIN_SIZE } from '../core/plan.ts';
  import { sheetCount } from '../render/tiling.ts';
  import Icon from './Icon.svelte';

  /** A3, A2, A1 or a custom size. Invalid numbers stay in their fields and name the limits. */
  let {
    cols = $bindable(),
    rows = $bindable(),
    onchange,
  }: {
    cols: number | null;
    rows: number | null;
    /** An input is complete and both numbers are valid. */
    onchange?: (cols: number, rows: number) => void;
  } = $props();

  const id = $props.id();
  const valid = (n: number | null, max: number): n is number => n !== null && Number.isInteger(n) && n >= MIN_SIZE && n <= max;
  const ok = $derived(valid(cols, MAX_COLS) && valid(rows, MAX_ROWS));
  const format = $derived(ok ? formatOf(cols!, rows!) : null);
  /** Stays on once chosen, so typing a format's numbers does not take the fields away. */
  let custom = $state(untrack(() => formatOf(cols!, rows!) === null));
  $effect(() => {
    if (!format) custom = true;
  });
  const chosen = $derived(custom ? null : format);

  function done(): void {
    if (valid(cols, MAX_COLS) && valid(rows, MAX_ROWS)) onchange?.(cols, rows);
  }

  function choose(paper: PaperSize, portrait: boolean): void {
    const next = formatFor(paper, portrait);
    custom = false;
    [cols, rows] = [next.cols, next.rows];
    done();
  }

  const tall = (): boolean => {
    if (!ok) return false;
    const { width, height } = boardSize(cols!, rows!);
    return height > width;
  };

  const note = $derived.by(() => {
    if (!ok) return '';
    const a3 = sheetCount(cols!, rows!, 'A3');
    if (!chosen) return `Gedruckt auf ${a3} × A3 oder ${sheetCount(cols!, rows!, 'A4')} × A4.`;
    const use =
      chosen.paper === 'A3'
        ? `Füllt ein A3-Blatt, auf A4 sind es ${sheetCount(cols!, rows!, 'A4')} Blätter.`
        : `Für die Druckerei, zur Probe auf ${a3} Blatt A3.`;
    return `${chosen.cols} × ${chosen.rows} Felder zu 12 mm. ${use}`;
  });
</script>

<div class="size">
  <div class="segments" role="radiogroup" aria-label="Format">
    {#each PAPERS as paper (paper)}
      <label>
        <input
          type="radio"
          name="{id}-paper"
          checked={chosen?.paper === paper}
          onchange={() => choose(paper, chosen ? chosen.portrait : tall())}
        />
        <span>{paper}</span>
      </label>
    {/each}
    <label>
      <input type="radio" name="{id}-paper" checked={!chosen} onchange={() => (custom = true)} />
      <span>Eigene</span>
    </label>
  </div>

  {#if chosen}
    <div class="segments" role="radiogroup" aria-label="Ausrichtung">
      {#each [['Quer', false], ['Hoch', true]] as const as [name, portrait] (name)}
        <label>
          <input
            type="radio"
            name="{id}-side"
            checked={chosen.portrait === portrait}
            onchange={() => choose(chosen.paper, portrait)}
          />
          <span>{name}</span>
        </label>
      {/each}
    </div>
  {:else}
    <div class="pair">
      <label>
        Spalten <input type="number" bind:value={cols} min={MIN_SIZE} max={MAX_COLS} required onchange={done} />
      </label>
      <label>
        Zeilen <input type="number" bind:value={rows} min={MIN_SIZE} max={MAX_ROWS} required onchange={done} />
      </label>
    </div>
  {/if}

  {#if !ok}
    <p class="alert error" role="alert">
      <Icon name="error" />
      <span>Möglich sind {MIN_SIZE} bis {MAX_COLS} Spalten und {MIN_SIZE} bis {MAX_ROWS} Zeilen.</span>
    </p>
  {:else}
    <p class="note small" data-testid="formathinweis">{note}</p>
  {/if}
</div>

<style>
  .size {
    display: grid;
    gap: var(--s2);
  }
  .segments {
    display: grid;
    grid-auto-columns: 1fr;
    grid-auto-flow: column;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius);
    background: var(--hover);
  }
  .segments label {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 1.875rem;
    border-radius: calc(var(--radius) - 3px);
    cursor: pointer;
  }
  .segments label:has(:checked) {
    background: var(--accent);
    color: var(--paper);
  }
  .segments label:has(:focus-visible) {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }
  /* The radio covers its segment, unseen. */
  .segments input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s3);
  }
  .pair label {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .pair input {
    width: 100%;
    min-width: 0;
  }
  .small {
    font-size: var(--text-s);
  }
</style>
