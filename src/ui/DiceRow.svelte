<script lang="ts">
  /** Which dice a plan is played with, and the way to change them. */
  import { diceName, townNumbers, type Dice } from '../core/dice.ts';
  import DiceFaces from './DiceFaces.svelte';

  let { dice, onchange }: { dice: Dice; onchange: () => void } = $props();
</script>

<div class="dicerow" data-testid="wuerfelzeile">
  <p class="head">
    <b>Würfel</b>
    <button type="button" aria-label="Würfel ändern" onclick={onchange}>Ändern</button>
  </p>
  <p class="which">
    <DiceFaces values={dice} />
    <span>{diceName(dice)} <small>bis {townNumbers(dice).length} Nummern</small></span>
  </p>
</div>

<style>
  .dicerow {
    display: grid;
    gap: var(--s1);
  }
  .head {
    display: flex;
    justify-content: space-between;
  }
  button {
    min-height: 1.5rem;
    padding: 0;
    border: 0;
    background: none;
    text-decoration: underline;
  }
  .which {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  small {
    display: inline-block;
  }
</style>
