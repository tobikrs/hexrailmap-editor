<script lang="ts">
  /** Small squares, one per die in reading order, with a number on each. */
  let { values }: { values: readonly number[] } = $props();
</script>

<span class="dice" aria-hidden="true">
  {#each values as value, i (i)}<b class="tabular">{value}</b>{/each}
</span>

<style>
  .dice {
    display: inline-flex;
    flex: none;
    gap: var(--s2);
  }
  b {
    display: grid;
    place-items: center;
    width: 1.875rem;
    height: 1.875rem;
    border: 1px solid var(--ink);
    border-radius: 7px;
    background: var(--ink);
    color: var(--paper);
  }
  b:first-child {
    border-color: var(--die);
    background: var(--die);
  }
  b:nth-child(3) {
    background: var(--paper);
    color: var(--ink);
  }
</style>
