<script lang="ts">
  import { untrack } from 'svelte';
  import { diceChange, type DiceMode } from '../core/commands.ts';
  import {
    DEFAULT_DICE,
    DIE_SIDES,
    diceFit,
    diceFromSides,
    diceName,
    exampleRoll,
    numberRange,
    readingNote,
    townNumbers,
    writeNumber,
    type Dice,
  } from '../core/dice.ts';
  import { formatName, formatOf } from '../core/formats.ts';
  import { diceOf, numberOwners, type Place, type Plan } from '../core/plan.ts';
  import DiceFaces from './DiceFaces.svelte';
  import Dialog from './Dialog.svelte';
  import Icon from './Icon.svelte';

  let {
    dice,
    cols,
    rows,
    plan,
    onapply,
    onclose,
  }: {
    /** The dice when the panel opens. */
    dice: Dice;
    /** Size of the plan or frame, for the estimate. */
    cols: number;
    rows: number;
    /** The plan whose numbers change along; without it, as in the map mode, it is made anew anyway. */
    plan?: Plan;
    onapply: (dice: Dice, mode: DiceMode) => void;
    onclose: () => void;
  } = $props();

  let box = $state<Dialog>();
  const countsOf = (of: Dice): number[] => DIE_SIDES.map((sides) => of.filter((other) => other === sides).length);
  let counts = $state(untrack(() => countsOf(dice)));
  /** The die changed last, for the announcement; `null` until something was changed. */
  let changed = $state<string | null>(null);
  /** What was picked for the numbers; without a pick the suggestion of the dice holds. */
  let picked = $state<DiceMode | null>(null);
  // The panel starts on the first button that does something.
  const start = untrack(() => counts.findIndex((count) => count > 0));

  const total = $derived(counts.reduce((sum, count) => sum + count, 0));
  const chosen = $derived(diceFromSides(DIE_SIDES.flatMap((sides, i) => Array<number>(counts[i]!).fill(sides))));
  const same = $derived(chosen?.join() === dice.join());

  function change(i: number, by: 1 | -1): void {
    const count = counts[i]! + by;
    if (count < 0 || total + by > 3) return;
    counts[i] = count;
    changed = `${count} × W${DIE_SIDES[i]}.`;
    picked = null;
  }

  function reset(): void {
    counts = countsOf(DEFAULT_DICE);
    changed = `Zurück auf ${diceName(DEFAULT_DICE)}.`;
    picked = null;
  }

  const most = $derived(chosen ? townNumbers(chosen).length : 0);
  const roll = $derived(chosen && exampleRoll(chosen));
  const enumerate = (words: readonly (string | number)[]): string =>
    words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} und ${words.at(-1)}`;

  const estimate = $derived.by(() => {
    if (!chosen) return '';
    const format = formatOf(cols, rows);
    const name = format ? formatName(format) : `${cols} × ${rows} Feldern`;
    const fit = diceFit(cols * rows, chosen);
    if (fit === 'good') return `Passt gut zu ${name}.`;
    if (fit === 'tight') return `Wird eng auf ${name}.`;
    return `Zu viele Nummern für ${format ? name : `${cols} × ${rows} Felder`}.`;
  });

  // ---------- Numbers of the plan ----------

  /** How many free numbers are named. */
  const NAMED = 4;
  const owners = $derived(plan && numberOwners(plan, 'town'));
  const what = $derived(plan && owners?.size && chosen && !same ? diceChange(plan, chosen) : null);
  const mode = $derived<DiceMode>(what && !what.canKeep ? 'renumber' : (picked ?? what?.suggested ?? 'keep'));

  const nameOf = (p: Place): string => p.name || 'ohne Namen';

  const keeping = $derived.by(() => {
    if (!what || !chosen || !owners) return '';
    if (!what.canKeep) {
      return `Geht nicht: Die Nummern werden ${chosen.length === 3 ? 'dreistellig' : 'zweistellig'}.`;
    }
    const next = townNumbers(chosen);
    const free = next.filter((n) => !owners.has(n));
    const old = new Set(townNumbers(diceOf(plan!)));
    const lost = what.losing.length;
    const stay = lost
      ? `${lost === 1 ? 'Dieser Ort verliert' : `Diese ${lost} Orte verlieren`} dabei Nummern:`
      : owners.size === 1
        ? 'Die vergebene Nummer bleibt.'
        : `Alle ${owners.size} Nummern bleiben.`;
    if (lost || !free.length) return stay;
    const some = free.slice(0, NAMED).map((n) => writeNumber(chosen, n)).join(', ');
    const fresh = free.every((n) => !old.has(n));
    const count = free.length === 1 ? `1 ${fresh ? 'neue ' : ''}ist` : `${free.length} ${fresh ? 'neue ' : ''}sind`;
    return `${stay} ${count} frei: ${some}${free.length > NAMED ? ' …' : ''}`;
  });

  const dealing = $derived.by(() => {
    if (!what || !plan) return '';
    const towns = plan.places.filter((p) => p.kind === 'town').length;
    const empty = what.unnumbered.length;
    if (empty) {
      return `Die Nummern reichen nicht: ${empty} von ${towns} Orten ${empty === 1 ? 'geht' : 'gehen'} leer aus.`;
    }
    const wanted = plan.places.reduce((sum, p) => sum + (p.kind === 'town' ? p.numbers.length : 0), 0);
    return wanted > most
      ? 'Die Nummern reichen nicht für alle: Städte geben zusätzliche ab.'
      : 'Jeder Ort bekommt eine neue Nummer, seine Anzahl bleibt.';
  });

  const announced = $derived.by(() => {
    if (changed === null) return '';
    if (!chosen) return `${changed} ${total < 2 ? 'Mindestens zwei Würfel.' : ''}`;
    return `${changed} Bis zu ${most} Ortsnummern, ${numberRange(chosen)}. ${estimate}`;
  });

  function accept(): void {
    if (!chosen) return;
    if (!same) onapply(chosen, mode);
    box!.close();
  }
</script>

<Dialog bind:this={box} title="Würfel für diesen Plan" width="32rem" {onclose}>
  <div class="panel" data-testid="wuerfel">
    <p class="note">Womit würfelst du die Orte aus? Zwei oder drei Würfel.</p>

    <div class="rows">
      {#each DIE_SIDES as sides, i (sides)}
        <div class="row" role="group" aria-label="W{sides}">
          <b>W{sides}</b>
          <!-- `aria-disabled` keeps the focus on a button that reaches its limit. -->
          <button
            type="button"
            class="step"
            aria-label="Ein W{sides} weniger"
            aria-disabled={counts[i] === 0}
            data-focus={i === start || undefined}
            onclick={() => change(i, -1)}><Icon name="minus" /></button
          >
          <b class="count tabular" data-testid="anzahl-w{sides}">{counts[i]}</b>
          <button
            type="button"
            class="step"
            aria-label="Ein W{sides} mehr"
            aria-disabled={total >= 3}
            title={total >= 3 ? 'Mehr als drei Würfel gehen nicht' : undefined}
            onclick={() => change(i, 1)}><Icon name="plus" /></button
          >
        </div>
      {/each}
    </div>

    <div class="result" data-testid="wuerfelergebnis">
      {#if chosen && roll}
        <p class="head">
          <b>Bis zu {most} Ortsnummern</b>
          <span class="note tabular">{numberRange(chosen)}</span>
        </p>
        <div class="roll">
          <DiceFaces values={roll.faces} />
          <p>
            {readingNote(chosen)}
            {enumerate(roll.faces)} ist der Ort <b class="tabular">{writeNumber(chosen, roll.number)}</b>.
          </p>
        </div>
        <p class="note estimate">{estimate}</p>
      {:else}
        <p class="alert warning"><Icon name="warning" /><span>Mindestens zwei Würfel</span></p>
      {/if}
    </div>

    {#if what}
      <fieldset class="numbers">
        <legend>Nummern im Plan</legend>
        <label class={{ off: !what.canKeep }}>
          <input
            type="radio"
            name="nummern"
            checked={mode === 'keep'}
            disabled={!what.canKeep}
            onchange={() => (picked = 'keep')}
            aria-describedby="behalten-folge"
          />
          <span><b>Behalten</b><small id="behalten-folge">{keeping}</small></span>
        </label>
        {#if what.canKeep && what.losing.length}
          <!-- Scrolls with many places, so it has to be reachable by keyboard. -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <p class="losing" tabindex="0" data-testid="verlierer">{what.losing.map(nameOf).join(', ')}</p>
        {/if}
        <label>
          <input
            type="radio"
            name="nummern"
            checked={mode === 'renumber'}
            onchange={() => (picked = 'renumber')}
            aria-describedby="verteilen-folge"
          />
          <span><b>Neu verteilen</b><small id="verteilen-folge">{dealing}</small></span>
        </label>
      </fieldset>
      <p class="note small">
        Neue Orte entstehen dabei nicht. Setz sie von Hand{plan?.geo ? ' oder über „Ausschnitt ändern“' : ''}.
      </p>
    {/if}

    <p class="unseen" role="status">{announced}</p>

    <footer>
      <button type="button" class="reset" onclick={reset}>Zurück auf {diceName(DEFAULT_DICE)}</button>
      <button type="button" onclick={() => box!.close()}>Abbrechen</button>
      <button type="button" class="primary" aria-disabled={!chosen} onclick={accept}>Übernehmen</button>
    </footer>
  </div>
</Dialog>

<style>
  .panel {
    display: grid;
    gap: var(--s3);
  }
  .rows {
    display: grid;
    gap: var(--s2);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr auto 2rem auto;
    align-items: center;
    gap: var(--s2);
  }
  .count {
    font-size: 1rem;
    text-align: center;
  }
  .step {
    width: var(--control);
    padding: 0;
    border-color: var(--line-strong);
  }
  .step[aria-disabled='true'] {
    border-color: var(--line);
    background: var(--paper);
    color: var(--line-strong);
    cursor: default;
    transform: none;
  }
  .result {
    display: grid;
    gap: var(--s2);
    padding: var(--s3) var(--s4);
    border-radius: 12px;
    background: var(--desk);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s2);
  }
  .head b {
    font-size: 1rem;
  }
  .roll {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .estimate,
  .small {
    font-size: var(--text-s);
  }
  legend {
    margin-bottom: var(--s1);
    font-weight: 600;
  }
  .numbers {
    display: grid;
    gap: var(--s2);
  }
  label {
    display: flex;
    gap: var(--s2);
    cursor: pointer;
  }
  label small {
    display: block;
    font-weight: 450;
  }
  .off {
    color: var(--muted);
    cursor: default;
  }
  .losing {
    max-height: 4.5rem;
    margin: calc(-1 * var(--s1)) 0 0 1.5rem;
    overflow-y: auto;
    font-size: var(--text-s);
  }
  .panel > .unseen {
    margin: 0;
  }
  /* Stays in view when the panel has to scroll. */
  footer {
    position: sticky;
    bottom: calc(-1 * var(--s5));
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--s2);
    margin-bottom: calc(-1 * var(--s5));
    padding: var(--s1) 0 var(--s5);
    background: var(--bar);
  }
  .reset {
    margin-right: auto;
    padding: 0;
    border: 0;
    background: none;
    text-decoration: underline;
  }
  footer .primary[aria-disabled='true'] {
    border-color: var(--line);
    background: var(--hover);
    color: var(--muted);
    cursor: default;
    transform: none;
  }
</style>
