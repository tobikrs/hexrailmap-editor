<script lang="ts">
  import {
    addNumber,
    changeNumber,
    removeNumber,
    renumberPlaces,
    updatePlace,
  } from '../core/commands.ts';
  import {
    describeField,
    maxNumbers,
    numberLabel,
    numberOwners,
    numbersFor,
    placeAt,
    placeLabel,
    type Place,
  } from '../core/plan.ts';
  import CheckPanel from './CheckPanel.svelte';
  import type { Editor } from './editor.svelte.ts';

  let { editor }: { editor: Editor } = $props();

  let nameInput = $state<HTMLInputElement>();
  const place = $derived(editor.selectedPlace);
  const ferry = $derived(editor.selectedFerry);

  const byNumber = (a: Place, b: Place) =>
    (a.numbers[0] ?? 99) - (b.numbers[0] ?? 99) || a.name.localeCompare(b.name, 'de');
  const towns = $derived(editor.plan.places.filter((p) => p.kind === 'town').sort(byNumber));
  const specials = $derived(editor.plan.places.filter((p) => p.kind === 'special').sort(byNumber));
  const usedNumbers = $derived(numberOwners(editor.plan, 'town').size);

  // Auswahl für die Nummern des gewählten Ortes.
  const owners = $derived(numberOwners(editor.plan, place?.kind ?? 'town'));
  const free = $derived(numbersFor(place?.kind ?? 'town').filter((n) => !owners.has(n)));
  const taken = $derived([...owners].filter(([, owner]) => owner !== place));

  let seen = 0;
  $effect(() => {
    if (editor.nameRequest === seen) return;
    seen = editor.nameRequest;
    nameInput?.focus();
    nameInput?.select();
  });

  const nameOf = (p: Place): string => p.name || `Ort ohne Namen (${describeField(p.field)})`;

  function replaceNumber(target: Place, from: number, to: number): void {
    const other = numberOwners(editor.plan, target.kind).get(to);
    if (!editor.run(changeNumber(target.id, from, to)) || !other) return;
    const [mine, theirs] = [to, from].map((n) => numberLabel(target.kind, n));
    editor.notify(`Nummern getauscht: ${nameOf(target)} hat jetzt ${mine}, ${nameOf(other)} ${theirs}.`);
  }

  function giveNumber(target: Place, number: number): void {
    const other = numberOwners(editor.plan, target.kind).get(number);
    if (!editor.run(addNumber(target.id, number)) || !other) return;
    const left = editor.plan.places.find((p) => p.id === other.id)!;
    editor.notify(
      `Nummer ${numberLabel(target.kind, number)} übernommen. ` +
        `${nameOf(other)} hat jetzt ${left.numbers.length ? `nur noch ${placeLabel(left)}` : 'keine Nummer mehr'}.`,
    );
  }

  function onNameKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') {
      event.currentTarget.value = place?.name ?? '';
      event.currentTarget.blur();
    }
  }

  const stopName = (field: string): string =>
    placeAt(editor.plan, field)?.name || `Hafen (${describeField(field)})`;

  const choose = (target: Place): void =>
    editor.jumpTo({ type: 'place', id: target.id, field: target.field });
</script>

{#snippet list(title: string, places: Place[])}
  {#if places.length}
    <h3>{title}</h3>
    <ul style:--numbers="{Math.max(2, ...places.map((p) => placeLabel(p).length))}ch">
      {#each places as p (p.id)}
        <li>
          <button type="button" aria-pressed={place?.id === p.id} onclick={() => choose(p)}>
            <b>{placeLabel(p) || '–'}</b>
            <span class={{ unnamed: !p.name }}>{p.name || 'ohne Namen'}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<!-- Freie Nummern zuerst, dann die anderer Orte mit deren Namen. -->
{#snippet numberOptions(target: Place)}
  {#if free.length}
    <optgroup label="Frei">
      {#each free as n (n)}<option value={String(n)}>{numberLabel(target.kind, n)}</option>{/each}
    </optgroup>
  {/if}
  {#if taken.length}
    <optgroup label="Vergeben an">
      {#each taken as [n, owner] (n)}
        <option value={String(n)}>{numberLabel(target.kind, n)} – {nameOf(owner)}</option>
      {/each}
    </optgroup>
  {/if}
{/snippet}

<aside aria-label="Eigenschaften">
  <CheckPanel {editor} />
  {#if place}
    <section>
      <h2>{place.kind === 'town' ? 'Ort' : 'Sonderziel'}</h2>
      <label>
        Name
        <input
          bind:this={nameInput}
          type="text"
          value={place.name}
          maxlength="40"
          autocomplete="off"
          onchange={(e) => editor.run(updatePlace(place.id, { name: e.currentTarget.value.trim() }))}
          onkeydown={onNameKey}
        />
      </label>
      <label>
        Art
        <select
          value={place.kind}
          onchange={(e) =>
            editor.run(updatePlace(place.id, { kind: e.currentTarget.value as Place['kind'] }))}
        >
          <option value="town">Ort</option>
          <option value="special">Sonderziel</option>
        </select>
      </label>
      <fieldset>
        <legend>{maxNumbers(place.kind) === 1 ? 'Nummer' : 'Nummern'}</legend>
        {#each place.numbers as number, i (i)}
          <div class="number">
            <select
              aria-label="Nummer {numberLabel(place.kind, number)} ändern"
              value={String(number)}
              onchange={(e) => replaceNumber(place, number, Number(e.currentTarget.value))}
            >
              <option value={String(number)}>{numberLabel(place.kind, number)}</option>
              {@render numberOptions(place)}
            </select>
            <button
              type="button"
              aria-label="Nummer {numberLabel(place.kind, number)} entfernen"
              title="Nummer {numberLabel(place.kind, number)} entfernen"
              onclick={() => editor.run(removeNumber(place.id, number))}>✕</button
            >
          </div>
        {/each}
        {#if place.numbers.length < maxNumbers(place.kind)}
          <select
            aria-label="Nummer hinzufügen"
            value=""
            onchange={(e) => {
              const number = Number(e.currentTarget.value);
              e.currentTarget.value = '';
              giveNumber(place, number);
            }}
          >
            <option value="">Nummer hinzufügen …</option>
            {@render numberOptions(place)}
          </select>
        {/if}
      </fieldset>
      <p>{describeField(place.field)}</p>
      <button type="button" class="danger" onclick={() => editor.deleteSelection()}>
        {place.kind === 'town' ? 'Ort löschen' : 'Sonderziel löschen'}
      </button>
    </section>
  {:else if ferry}
    <section>
      <h2>Fähre</h2>
      <p>{stopName(ferry.from)} – {stopName(ferry.to)}</p>
      {#if ferry.path.length}
        <p>{ferry.path.length} {ferry.path.length === 1 ? 'Wasserfeld' : 'Wasserfelder'}</p>
      {:else}
        <p class="warning">
          Keine Verbindung über Wasser. Auf dem Ausdruck fehlt diese Fähre. Wasser wieder anlegen
          oder Fähre löschen.
        </p>
      {/if}
      <button type="button" class="danger" onclick={() => editor.deleteSelection()}>
        Fähre löschen
      </button>
    </section>
  {/if}

  <section class="places">
    <div class="head">
      <h2>Ortsliste</h2>
      {#if editor.plan.places.length > 1}
        <button
          type="button"
          title="Vergibt 11–66 neu: Orte einer Gegend teilen die erste Ziffer. Jeder Ort behält die Anzahl seiner Nummern."
          onclick={() => editor.run(renumberPlaces())}>Neu nummerieren</button
        >
      {/if}
    </div>
    {#if editor.plan.places.length === 0}
      <p>Noch keine Orte. Mit dem Werkzeug „Ort“ ein Feld anklicken.</p>
    {/if}
    {@render list(`${towns.length} ${towns.length === 1 ? 'Ort' : 'Orte'}, ${usedNumbers} von ${numbersFor('town').length} Nummern vergeben`, towns)}
    {@render list(`Sonderziele (${specials.length} von 6)`, specials)}
  </section>
  {#if editor.plan.sources?.length}
    <details>
      <summary>Quellen der Kartendaten</summary>
      {#each editor.plan.sources as source (source)}<p>{source}</p>{/each}
    </details>
  {/if}
</aside>

<style>
  aside {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  section {
    padding: 0.8rem 0.9rem;
    border-bottom: 1px solid var(--line);
  }
  .places {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    border: 0;
  }
  details {
    max-height: 40%;
    padding: 0.5rem 0.9rem;
    overflow-y: auto;
    border-top: 1px solid var(--line);
    font-size: 0.8rem;
  }
  summary {
    cursor: pointer;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
  }
  h3 {
    margin: 0.9rem 0 0.25rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--muted);
  }
  p {
    margin: 0.5rem 0;
    line-height: 1.4;
    color: var(--muted);
  }
  label {
    display: block;
    margin-top: 0.6rem;
    font-size: 0.8rem;
    color: var(--muted);
  }
  input,
  select {
    display: block;
    width: 100%;
    margin-top: 0.15rem;
  }
  fieldset {
    margin: 0.6rem 0 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .number {
    display: flex;
    gap: 0.3rem;
    margin: 0.15rem 0 0.3rem;
  }
  .number select {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .danger {
    color: var(--error);
  }
  .warning {
    color: var(--error);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li button {
    display: flex;
    gap: 0.6rem;
    width: 100%;
    padding: 0.22rem 0.4rem;
    border: 0;
    background: none;
    text-align: left;
  }
  li button:hover {
    background: var(--hover);
  }
  li button[aria-pressed='true'] {
    background: var(--accent);
    color: #fff;
  }
  li b {
    flex: none;
    width: var(--numbers);
    font-variant-numeric: tabular-nums;
  }
  li span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unnamed {
    font-style: italic;
    opacity: 0.7;
  }
</style>
