<script lang="ts">
  import { renumberPlaces, updatePlace } from '../core/commands.ts';
  import { describeField, numbersFor, placeAt, placeLabel, type Place } from '../core/plan.ts';
  import type { Editor } from './editor.svelte.ts';

  let { editor }: { editor: Editor } = $props();

  let nameInput = $state<HTMLInputElement>();
  const place = $derived(editor.selectedPlace);
  const ferry = $derived(editor.selectedFerry);

  const byNumber = (a: Place, b: Place) =>
    (a.number ?? 99) - (b.number ?? 99) || a.name.localeCompare(b.name, 'de');
  const towns = $derived(editor.plan.places.filter((p) => p.kind === 'town').sort(byNumber));
  const specials = $derived(editor.plan.places.filter((p) => p.kind === 'special').sort(byNumber));

  let seen = 0;
  $effect(() => {
    if (editor.nameRequest === seen) return;
    seen = editor.nameRequest;
    nameInput?.focus();
    nameInput?.select();
  });

  function setNumber(target: Place, value: string): void {
    const number = value === '' ? null : Number(value);
    const other = editor.plan.places.find(
      (p) => p.id !== target.id && p.kind === target.kind && p.number === number,
    );
    editor.run(updatePlace(target.id, { number }));
    if (number !== null && other) {
      editor.notify(`Nummern getauscht mit ${other.name || 'einem Ort ohne Namen'}.`);
    }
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

  function choose(target: Place): void {
    editor.setTool('select');
    editor.selection = { type: 'place', id: target.id };
    editor.reveal = { field: target.field };
  }
</script>

{#snippet list(title: string, places: Place[])}
  {#if places.length}
    <h3>{title}</h3>
    <ul>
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

<aside aria-label="Eigenschaften">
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
      <div class="pair">
        <label>
          Nummer
          <select value={String(place.number ?? '')} onchange={(e) => setNumber(place, e.currentTarget.value)}>
            <option value="">keine</option>
            {#each numbersFor(place.kind) as number (number)}
              <option value={String(number)}>{place.kind === 'special' ? `S${number}` : number}</option>
            {/each}
          </select>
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
      </div>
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
          title="Vergibt 11–66 neu: je sechs benachbarte Orte teilen die erste Ziffer"
          onclick={() => editor.run(renumberPlaces())}>Neu nummerieren</button
        >
      {/if}
    </div>
    {#if editor.plan.places.length === 0}
      <p>Noch keine Orte. Mit dem Werkzeug „Ort“ ein Feld anklicken.</p>
    {/if}
    {@render list(`Orte (${towns.length} von 36)`, towns)}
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
  .pair {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: 0.6rem;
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
    width: 1.5rem;
    text-align: right;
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
