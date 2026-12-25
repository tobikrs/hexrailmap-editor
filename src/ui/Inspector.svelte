<script lang="ts">
  import type { Finding } from '../core/check.ts';
  import {
    addNumber,
    changeNumber,
    removeNumber,
    renumberPlaces,
    updatePlace,
  } from '../core/commands.ts';
  import {
    describeField,
    inGame,
    maxNumbers,
    diceOf,
    numberOwners,
    numbersFor,
    PLACE_NAMES,
    placeAt,
    type Place,
  } from '../core/plan.ts';
  import { numberLabel, placeLabel, townNumbers, writeNumber } from '../core/dice.ts';
  import CheckPanel from './CheckPanel.svelte';
  import DiceRow from './DiceRow.svelte';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';
  import PlacePanel from './PlacePanel.svelte';

  let { editor, findings, ondice }: { editor: Editor; findings: Finding[]; ondice: () => void } = $props();

  let nameInput = $state<HTMLInputElement>();
  const place = $derived(editor.selectedPlace);
  const ferry = $derived(editor.selectedFerry);
  const dice = $derived(diceOf(editor.plan));

  /** Places without a number stand at the top, where it shows that something is missing. */
  const byNumber = (a: Place, b: Place) =>
    (a.numbers[0] ?? -1) - (b.numbers[0] ?? -1) || a.name.localeCompare(b.name, 'de');
  const towns = $derived(editor.plan.places.filter((p) => p.kind === 'town').sort(byNumber));
  const specials = $derived(editor.plan.places.filter((p) => p.kind === 'special').sort(byNumber));
  const dots = $derived(editor.plan.places.filter((p) => p.kind === 'dot').sort(byNumber));
  const freeOf = (kind: Place['kind']) => {
    const owners = numberOwners(editor.plan, kind);
    return numbersFor(editor.plan, kind).filter((n) => !owners.has(n));
  };
  const freeTowns = $derived(freeOf('town'));
  /** This many free numbers can still be surveyed; at the start almost all are free. */
  const MOST_SHOWN = 12;

  // Choice for the numbers of the selected place.
  const owners = $derived(numberOwners(editor.plan, place?.kind ?? 'town'));
  const free = $derived(freeOf(place?.kind ?? 'town'));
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
    if (!editor.run(changeNumber(target.id, from, to))) return;
    const freed = `${numberLabel(dice, target.kind, from)} ist wieder frei.`;
    editor.notify(other ? `${lossOf(other, to)} ${freed}` : freed);
  }

  function giveNumber(target: Place, number: number): void {
    const other = numberOwners(editor.plan, target.kind).get(number);
    if (editor.run(addNumber(target.id, number)) && other) editor.notify(lossOf(other, number));
  }

  function takeNumber(target: Place, number: number): void {
    if (editor.run(removeNumber(target.id, number))) {
      editor.notify(`${numberLabel(dice, target.kind, number)} ist wieder frei.`);
    }
  }

  /** What remains to the previous owner of a number that was taken over. */
  function lossOf(owner: Place, number: number): string {
    const left = editor.plan.places.find((p) => p.id === owner.id)!;
    const rest = left.numbers.length ? `nur noch ${placeLabel(dice, left)}` : 'keine Nummer mehr';
    return `${numberLabel(dice, owner.kind, number)} übernommen, ${nameOf(owner)} hat jetzt ${rest}.`;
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

{#snippet list(title: string, places: Place[], free: number[] = [])}
  {#if places.length}
    <h3>{title}</h3>
    {@render freeNumbers('town', free, null)}
    <ul style:--numbers="{Math.max(2, ...places.map((p) => placeLabel(dice, p).length))}ch">
      {#each places as p (p.id)}
        <li>
          <button
            type="button"
            class="quiet"
            aria-pressed={place?.id === p.id}
            title="Auf der Karte zeigen"
            onclick={() => choose(p)}
          >
            <b class="tabular">{placeLabel(dice, p) || (p.kind === 'dot' ? '•' : '–')}</b>
            <span class={{ note: !p.name }}>{p.name || 'ohne Namen'}</span>
            {#if inGame(p) && !p.numbers.length}<small>ohne Nummer</small>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<!-- Free numbers as buttons while the place can still take one. -->
{#snippet freeNumbers(kind: Place['kind'], numbers: number[], target: Place | null)}
  {#if numbers.length && numbers.length <= MOST_SHOWN}
    <p class="free">
      Noch frei:
      {#each numbers as n (n)}
        {#if target && target.numbers.length < maxNumbers(kind)}
          <button
            type="button"
            class="tabular"
            title="{numberLabel(dice, kind, n)} an {nameOf(target)} vergeben"
            onclick={() => giveNumber(target, n)}>{numberLabel(dice, kind, n)}</button
          >
        {:else}
          <b class="tabular">{numberLabel(dice, kind, n)}</b>
        {/if}
      {/each}
    </p>
  {/if}
{/snippet}

<!-- Free numbers first, then those of other places with their names. -->
{#snippet numberOptions(target: Place)}
  {#if free.length}
    <optgroup label="Frei">
      {#each free as n (n)}<option value={String(n)}>{numberLabel(dice, target.kind, n)}</option>{/each}
    </optgroup>
  {/if}
  {#if taken.length}
    <optgroup label="Vergeben an">
      {#each taken as [n, owner] (n)}
        <option value={String(n)}>{numberLabel(dice, target.kind, n)} – {nameOf(owner)}</option>
      {/each}
    </optgroup>
  {/if}
{/snippet}

{#snippet head(title: string, label: string, onclose: () => void)}
  <header>
    <h2>{title}</h2>
    <button type="button" class="quiet icon" aria-label={label} title={label} onclick={onclose}>
      <Icon name="close" />
    </button>
  </header>
{/snippet}

<aside aria-label="Eigenschaften" hidden={!place && !ferry && !editor.panel}>
  {#if place}
    <section>
      {@render head(
        `${PLACE_NAMES[place.kind]} auf ${describeField(place.field)}`,
        'Auswahl aufheben',
        () => (editor.selection = null),
      )}
      <div class="form">
        <label>
          <span>Name</span>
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
          <span>Art</span>
          <select
            value={place.kind}
            onchange={(e) =>
              editor.run(updatePlace(place.id, { kind: e.currentTarget.value as Place['kind'] }))}
          >
            {#each Object.entries(PLACE_NAMES) as [kind, name] (kind)}
              <option value={kind}>{name}</option>
            {/each}
          </select>
        </label>
        {#if place.kind === 'dot'}
          <p class="note">Nur zur Orientierung, spielt nicht mit.</p>
        {:else}
          <fieldset>
            <legend>{maxNumbers(place.kind) === 1 ? 'Nummer' : 'Nummern'}</legend>
            {#each place.numbers as number, i (i)}
              <div class="number">
                <select
                  class="tabular"
                  aria-label="Nummer {numberLabel(dice, place.kind, number)} ändern"
                  value={String(number)}
                  onchange={(e) => replaceNumber(place, number, Number(e.currentTarget.value))}
                >
                  <option value={String(number)}>{numberLabel(dice, place.kind, number)}</option>
                  {@render numberOptions(place)}
                </select>
                <button
                  type="button"
                  class="quiet icon"
                  aria-label="Nummer {numberLabel(dice, place.kind, number)} entfernen"
                  title="Nummer {numberLabel(dice, place.kind, number)} entfernen"
                  onclick={() => takeNumber(place, number)}
                >
                  <Icon name="minus" />
                </button>
              </div>
            {/each}
            {#if place.numbers.length < maxNumbers(place.kind)}
              <select
                aria-label="Nummer hinzufügen"
                value=""
                onchange={(e) => {
                  // Not `Number(value)` on its own: an empty choice would read as the number 00.
                  if (e.currentTarget.value === '') return;
                  const number = Number(e.currentTarget.value);
                  e.currentTarget.value = '';
                  giveNumber(place, number);
                }}
              >
                <option value="">Nummer hinzufügen …</option>
                {@render numberOptions(place)}
              </select>
            {/if}
            {@render freeNumbers(place.kind, free, place)}
          </fieldset>
        {/if}
        <button type="button" title="Entf" onclick={() => editor.deleteSelection()}>
          <Icon name="trash" />
          {PLACE_NAMES[place.kind]} löschen
        </button>
      </div>
    </section>
    <!-- Its own part, which shrinks and scrolls, so that an open list stays in the window. -->
    <div class="info"><PlacePanel plan={editor.plan} {place} /></div>
  {:else if ferry}
    <section>
      {@render head('Fähre', 'Auswahl aufheben', () => (editor.selection = null))}
      <div class="form">
        <p>{stopName(ferry.from)} – {stopName(ferry.to)}</p>
        {#if ferry.path.length}
          <p class="note">
            Fährt über {ferry.path.length} {ferry.path.length === 1 ? 'Wasserfeld' : 'Wasserfelder'}.
          </p>
        {:else}
          <p class="alert error">
            <Icon name="error" />
            <span>
              Keine Verbindung über Wasser. Auf dem Ausdruck fehlt diese Fähre. Male wieder Wasser
              dazwischen oder lösche sie.
            </span>
          </p>
        {/if}
        <button type="button" title="Entf" onclick={() => editor.deleteSelection()}>
          <Icon name="trash" /> Fähre löschen
        </button>
      </div>
    </section>
  {/if}

  {#if editor.panel === 'places'}
    <section class="open">
      {@render head('Ortsliste', 'Ortsliste schließen', () => (editor.panel = null))}
      <div class="scroll">
        {#if editor.plan.places.length === 0}
          <p class="empty note">Noch keine Orte. Wähle das Werkzeug „Ort“ und klicke auf ein Landfeld.</p>
        {/if}
        {@render list(
          `${towns.length} ${towns.length === 1 ? 'Ort' : 'Orte'}, ${numbersFor(editor.plan, 'town').length - freeTowns.length} von ${numbersFor(editor.plan, 'town').length} Nummern vergeben`,
          towns,
          freeTowns,
        )}
        {@render list(`Sonderziele (${specials.length} von 6)`, specials)}
        {@render list(`Stadtpunkte, nicht im Spiel (${dots.length})`, dots)}
        {#if editor.plan.sources?.length}
          <details>
            <summary>Quellen der Kartendaten</summary>
            {#each editor.plan.sources as source (source)}<p>{source}</p>{/each}
          </details>
        {/if}
      </div>
      <!-- Always there: drawn plans are played with dice too. -->
      <footer>
        <DiceRow {dice} onchange={ondice} />
        {#if towns.length + specials.length > 1}
          <button
            type="button"
            title="Vergibt {writeNumber(dice, townNumbers(dice)[0]!)}–{writeNumber(dice, townNumbers(dice).at(-1)!)} neu: Orte einer Gegend teilen {dice.length === 2
              ? 'die erste Ziffer'
              : 'die ersten zwei Ziffern'}. Jeder Ort behält die Anzahl seiner Nummern."
            onclick={() => editor.run(renumberPlaces())}>Neu nummerieren</button
          >
        {/if}
      </footer>
    </section>
  {:else if editor.panel === 'check'}
    <section class="open">
      {@render head('Prüfung', 'Prüfung schließen', () => (editor.panel = null))}
      <div class="scroll"><CheckPanel {editor} {findings} /></div>
    </section>
  {/if}
</aside>

<style>
  aside {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    width: var(--panel-width);
    max-width: 100%;
    max-height: 100%;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-width: 0 0 1px 1px;
    border-bottom-left-radius: var(--radius);
    background: var(--bar);
  }
  aside[hidden] {
    display: none;
  }
  section {
    flex: none;
  }
  section + section {
    border-top: 1px solid var(--line);
  }
  .info {
    flex: 0 1 auto;
    overflow-y: auto;
  }
  .info:has(:global(article)) {
    min-height: 9rem;
    border-top: 1px solid var(--line);
  }
  .info + .open {
    border-top: 1px solid var(--line);
  }
  .open {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    min-height: 0;
  }
  /* Some lines of the list stay visible next to the properties. */
  section + .open,
  .info + .open {
    flex-shrink: 1;
    min-height: min(17rem, 60%);
  }
  .scroll {
    min-height: 0;
    overflow-y: auto;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--s2) var(--s2) var(--s1) var(--s4);
  }
  footer {
    display: grid;
    flex: none;
    gap: var(--s2);
    padding: var(--s2) var(--s4) var(--s3);
    border-top: 1px solid var(--line);
  }
  footer > button,
  .form > button {
    width: 100%;
  }
  .form {
    display: grid;
    gap: var(--s3);
    padding: 0 var(--s4) var(--s4);
  }
  label span,
  legend {
    display: block;
    margin-bottom: var(--s1);
    font-size: var(--text-s);
    color: var(--muted);
  }
  input,
  select {
    width: 100%;
  }
  .number {
    display: flex;
    gap: var(--s1);
    margin-bottom: var(--s1);
  }
  h3 {
    padding: var(--s2) var(--s4) var(--s1);
  }
  ul {
    padding: 0 var(--s2) var(--s2);
  }
  li button {
    justify-content: flex-start;
    gap: var(--s3);
    width: 100%;
    min-height: 1.75rem;
    padding: 0 var(--s2);
  }
  li button:focus-visible {
    outline-offset: -2px;
  }
  li button[aria-pressed='true'],
  li button[aria-pressed='true']:hover {
    border-color: var(--accent);
    background: var(--paper);
  }
  li b {
    flex: none;
    width: var(--numbers);
    text-align: left;
  }
  li span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  li small {
    flex: none;
    margin-left: auto;
    color: var(--warning);
  }
  .free {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1) var(--s2);
    font-size: var(--text-s);
    color: var(--muted);
  }
  .free b {
    color: var(--ink);
  }
  .free button {
    min-height: 1.75rem;
    padding: 0 var(--s2);
  }
  fieldset .free {
    margin-top: var(--s2);
  }
  .scroll > .free {
    padding: 0 var(--s4) var(--s2);
  }
  .empty {
    padding: 0 var(--s4) var(--s4);
  }
  details {
    padding: var(--s2) var(--s4) var(--s3);
    font-size: var(--text-s);
    color: var(--muted);
  }
  summary {
    cursor: pointer;
  }
  details p {
    margin-top: var(--s1);
  }
</style>
