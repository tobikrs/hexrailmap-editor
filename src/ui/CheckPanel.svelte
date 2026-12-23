<script lang="ts">
  import type { Finding } from '../core/check.ts';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';

  let { editor, findings }: { editor: Editor; findings: Finding[] } = $props();
</script>

{#if findings.length === 0}
  <p class="alert"><Icon name="ok" /> Alles in Ordnung. Auf diesem Plan kann gespielt werden.</p>
{:else}
  <ul>
    {#each findings as { severity, text, target }, i (i)}
      <li>
        {#if target}
          <button
            type="button"
            class="quiet"
            title="Zur Stelle auf der Karte"
            onclick={() => editor.jumpTo(target)}
          >
            {@render finding(severity, text)}
          </button>
        {:else}
          <div>{@render finding(severity, text)}</div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

{#snippet finding(severity: Finding['severity'], text: string)}
  <span class="alert {severity}">
    <Icon name={severity} />
    <span class="unseen">{severity === 'error' ? 'Fehler:' : 'Warnung:'}</span>
    <span>{text}</span>
  </span>
{/snippet}

<style>
  p {
    padding: var(--s1) var(--s4) var(--s3);
  }
  ul {
    padding: 0 var(--s2) var(--s2);
  }
  button,
  div {
    padding: 0.375rem var(--s2);
  }
  button {
    justify-content: flex-start;
    width: 100%;
    text-align: left;
    white-space: normal;
  }
</style>
