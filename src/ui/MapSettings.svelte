<script lang="ts">
  import type { Format } from '../core/formats.ts';
  import { townNumbers } from '../core/dice.ts';
  import type { GenerateOptions } from '../geo/generate/types.ts';
  import type { CountryChoice } from '../geo/live/preview.ts';
  import DiceRow from './DiceRow.svelte';
  import Icon from './Icon.svelte';
  import SizeChoice from './SizeChoice.svelte';

  let {
    heading,
    options,
    abroad,
    inFrame,
    names,
    notes,
    given,
    ondice,
    cols,
    rows,
    onsize,
    offer,
    onoffer,
    onchange,
    oncommit,
    onabroad,
  }: {
    heading: string;
    /** Was eingestellt ist; ein Regler zeigt schon beim Ziehen seinen neuen Wert. */
    options: Readonly<GenerateOptions>;
    /** „Ausland abgrenzen“ ist an. */
    abroad: boolean;
    /** Länder unter dem Rahmen; `null`, solange sie nicht bekannt sind. */
    inFrame: readonly CountryChoice[] | null;
    /** Namen aller bisher gesehenen Länder, auch außerhalb des Rahmens. */
    names: ReadonlyMap<string, string>;
    /** Hinweise des Generators zum letzten Plan. */
    notes: readonly string[];
    /** Numbers on the finished plan, `null` while there is none for these settings. */
    given: number | null;
    /** Opens the dice panel. */
    ondice: () => void;
    /** Die Größe des Rahmens. */
    cols: number;
    rows: number;
    onsize: (cols: number, rows: number) => void;
    /** A turned format that suits the searched area better. */
    offer: { format: Format; name: string } | null;
    onoffer: () => void;
    /** Ändert Einstellungen nach kurzer Ruhe. */
    onchange: (changes: Partial<GenerateOptions>) => void;
    /** Die Bedienung ist losgelassen: nicht länger warten. */
    oncommit: () => void;
    onabroad: (on: boolean) => void;
  } = $props();

  const most = $derived(townNumbers(options.dice).length);
  // Was in den Feldern steht, auch halb Getipptes; die Größe ändert sich erst mit gültigen Zahlen.
  let wide = $derived<number | null>(cols);
  let tall = $derived<number | null>(rows);
  const percent = (value: number) => (value === 0 ? 'keine' : `${Math.round(value * 100)} %`);
  const home = $derived(options.home ?? []);
  const present = $derived(new Set(inFrame?.map((country) => country.id)));
  /** Gewählte zuerst, auch die außerhalb des Rahmens, damit man sie abwählen kann. */
  const listed = $derived([
    ...home.map((id) => ({ id, name: names.get(id) ?? id })),
    ...(inFrame ?? []).filter((country) => !home.includes(country.id)),
  ]);
  const missing = $derived.by(() => {
    if (!abroad || inFrame === null) return '';
    if (home.length === 0) return 'Wähle ein Land. Ohne Heimatland gibt es keine Grenzen.';
    if (home.some((id) => present.has(id))) return '';
    const who = home.map((id) => names.get(id) ?? id).join(' und ');
    return `${who} ${home.length === 1 ? 'liegt' : 'liegen'} nicht im Rahmen. Ohne Heimatland gibt es keine Grenzen.`;
  });

  function choose(id: string, on: boolean): void {
    onchange({ home: on ? [...home, id] : home.filter((other) => other !== id) });
    oncommit();
  }
</script>

<section class="settings" aria-labelledby="einstellungen" data-testid="einstellungen">
  <h2 id="einstellungen">{heading}</h2>
  <div class="group">
    <p><b>Größe</b></p>
    <SizeChoice bind:cols={wide} bind:rows={tall} onchange={onsize} />
    {#if offer}
      <div class="offer" data-testid="formatvorschlag">
        <p>{offer.name} ist {offer.format.portrait ? 'höher als breit' : 'breiter als hoch'}.</p>
        <button type="button" onclick={onoffer}>{offer.format.portrait ? 'Hochformat' : 'Querformat'} nehmen</button>
      </div>
    {/if}
  </div>

  <div class="group">
    {#each [['Hügel', 'hillDensity'], ['Flüsse', 'riverDensity']] as const as [name, key] (key)}
      <label class="slider" title="100 % ist die übliche Menge.">
        <span>{name} <b class="tabular">{percent(options[key])}</b></span>
        <input
          type="range"
          aria-label={name}
          min="0"
          max="2"
          step="0.25"
          value={options[key]}
          oninput={(e) => onchange({ [key]: e.currentTarget.valueAsNumber })}
          onchange={oncommit}
        />
      </label>
    {/each}
  </div>

  <div class="group">
    <DiceRow dice={options.dice} onchange={ondice} />
    <label class="slider">
      <!-- Without a finished plan only the aim is known, never the number. -->
      <span>
        Ortsnummern
        <b class="tabular" data-testid="nummernzahl">{given === null ? `höchstens ${options.numbers}` : `${given} von ${most}`}</b>
      </span>
      <input
        type="range"
        aria-label="Ortsnummern"
        min="6"
        max={most}
        value={options.numbers}
        oninput={(e) => onchange({ numbers: e.currentTarget.valueAsNumber })}
        onchange={oncommit}
      />
    </label>
    <label class="check">
      <input
        type="checkbox"
        checked={options.dots}
        onchange={(e) => {
          onchange({ dots: e.currentTarget.checked });
          oncommit();
        }}
      />
      Weitere Städte als rote Punkte
    </label>
    {#each notes as note (note)}
      <p class="alert note" data-testid="hinweis"><Icon name="info" /><span>{note}</span></p>
    {/each}
  </div>

  <div class="group abroad">
    <label class="check strong">
      <input type="checkbox" checked={abroad} onchange={(e) => onabroad(e.currentTarget.checked)} />
      Ausland abgrenzen
    </label>
    {#if !abroad}
      <p class="note">Alle Länder im Rahmen spielen mit.</p>
    {:else}
      <fieldset class="countries">
        <legend class="note">
          Heimatland{inFrame ? ` (${inFrame.length} ${inFrame.length === 1 ? 'Land' : 'Länder'} im Rahmen)` : ''}
        </legend>
        <div class="list">
          {#each listed as { id, name } (id)}
            <label class="check">
              <input type="checkbox" checked={home.includes(id)} onchange={(e) => choose(id, e.currentTarget.checked)} />
              <span>{name}{#if inFrame && !present.has(id)}<small class="note"> · nicht im Rahmen</small>{/if}</span>
            </label>
          {:else}
            <p class="note">{inFrame ? 'Kein Land im Rahmen.' : 'Länder werden geladen …'}</p>
          {/each}
        </div>
      </fieldset>
      {#if missing}<p class="alert warning"><Icon name="warning" /><span>{missing}</span></p>{/if}
      <fieldset>
        <legend class="note">Sonderziele an der Grenze</legend>
        {#each [['cities', 'Städte der Nachbarländer'], ['countries', 'Nachbarländer selbst']] as const as [value, name] (value)}
          <label class="check">
            <input
              type="radio"
              name="sonderziele"
              {value}
              checked={options.neighbours === value}
              onchange={() => {
                onchange({ neighbours: value });
                oncommit();
              }}
            />
            {name}
          </label>
        {/each}
      </fieldset>
    {/if}
  </div>
</section>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    max-height: 100%;
    padding: var(--s4);
    overflow-y: auto;
    scrollbar-width: thin;
  }
  h2 {
    flex: none;
    padding-bottom: var(--s2);
    border-bottom: 1px solid var(--line);
    font-family: var(--font-voice);
    font-size: var(--text-l);
    font-weight: 500;
  }
  .group {
    display: grid;
    flex: none;
    gap: var(--s2);
    padding: var(--s3) 0;
    border-bottom: 1px solid var(--line);
  }
  /* Der letzte Abschnitt gibt nach: Dort rollt die Länderliste für sich. */
  .abroad {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-height: 0;
    padding-bottom: 0;
    border: 0;
  }
  .offer {
    display: grid;
    justify-items: start;
    gap: var(--s1);
    font-size: var(--text-s);
  }
  .offer button {
    min-height: 1.875rem;
  }
  .slider {
    display: grid;
    gap: var(--s1);
  }
  .slider span {
    display: flex;
    justify-content: space-between;
  }
  .slider input {
    width: 100%;
  }
  .check {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--s2);
    min-height: 1.5rem;
  }
  .check input {
    flex: none;
  }
  .strong {
    font-weight: 600;
  }
  fieldset {
    display: grid;
    flex: none;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0 0 var(--s1);
  }
  .countries {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-height: 5rem;
  }
  .list {
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }
  .alert {
    font-size: var(--text-s);
  }
</style>
