<script lang="ts">
  import { checkPlan, type Severity } from '../core/check.ts';
  import type { Editor } from './editor.svelte.ts';

  let { editor }: { editor: Editor } = $props();

  /** Erst nach einer Pause prüfen, damit das Malen nicht bei jedem Feld rechnet. */
  const DELAY = 250;
  // svelte-ignore state_referenced_locally
  let findings = $state.raw(checkPlan(editor.plan));
  $effect(() => {
    const { plan } = editor;
    const timer = setTimeout(() => (findings = checkPlan(plan)), DELAY);
    return () => clearTimeout(timer);
  });

  const GROUPS: { severity: Severity; title: string; one: string }[] = [
    { severity: 'error', title: 'Fehler', one: 'Fehler' },
    { severity: 'warning', title: 'Warnungen', one: 'Warnung' },
  ];
  const groups = $derived(
    GROUPS.map((g) => ({ ...g, list: findings.filter((f) => f.severity === g.severity) })).filter(
      (g) => g.list.length,
    ),
  );
  const summary = $derived(
    groups.map((g) => `${g.list.length} ${g.list.length === 1 ? g.one : g.title}`).join(', '),
  );
</script>

<details data-testid="pruefung">
  <summary>
    <b>Prüfung</b>
    <span class={{ bad: groups[0]?.severity === 'error' }}>{summary || 'alles passt'}</span>
  </summary>
  {#if findings.length === 0}
    <p>Alles in Ordnung: Auf diesem Plan kann gespielt werden.</p>
  {/if}
  {#each groups as group (group.severity)}
    <h3 class={group.severity}>{group.title}</h3>
    <ul>
      {#each group.list as finding, i (i)}
        <li>
          {#if finding.target}
            <button type="button" onclick={() => editor.jumpTo(finding.target!)}>{finding.text}</button>
          {:else}
            <span>{finding.text}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/each}
</details>

<style>
  details {
    flex: none;
    max-height: 40%;
    overflow-y: auto;
    padding: 0.5rem 0.9rem;
    border-bottom: 1px solid var(--line);
  }
  summary {
    cursor: pointer;
  }
  summary span {
    margin-left: 0.4rem;
    color: var(--muted);
  }
  summary .bad {
    color: var(--error);
  }
  h3 {
    margin: 0.7rem 0 0.2rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--muted);
  }
  h3.error {
    color: var(--error);
  }
  p {
    line-height: 1.4;
    color: var(--muted);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.85rem;
    line-height: 1.35;
  }
  li button,
  li span {
    display: block;
    width: 100%;
    padding: 0.22rem 0.4rem;
    text-align: left;
  }
  li button {
    border: 0;
    background: none;
  }
  li button:hover {
    background: var(--hover);
  }
</style>
