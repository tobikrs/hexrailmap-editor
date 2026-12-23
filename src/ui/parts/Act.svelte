<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { Action } from '../shell.ts';

  let { action, class: look = '' }: { action: Action; class?: string } = $props();
</script>

<!-- Der Name steht immer im Text; `icon` blendet ihn nur aus. -->
<button
  type="button"
  class={look}
  title={action.title}
  disabled={action.disabled}
  aria-pressed={action.pressed}
  data-testid={action.testId}
  onclick={action.run}
>
  <Icon name={action.icon} />
  <span class="label">{action.name}</span>
  {#if action.count}<span class="count tabular" aria-hidden="true">{action.count}</span>{/if}
  {#if action.detail}<span class="unseen">{action.detail}</span>{/if}
</button>
