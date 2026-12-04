<script lang="ts">
  // Localized interface
  import { translator as t } from './i18n';

  import { onMount } from 'svelte'
  import { X } from '@lucide/svelte'
  import type { Snippet } from 'svelte'
  let { title, close, children, wide = false }: { title: string; close: () => void; children: Snippet; wide?: boolean } = $props()
  let dialog: HTMLDialogElement
  onMount(() => dialog.showModal())
</script>

<dialog bind:this={dialog} class:wide aria-label={title} oncancel={event => { event.preventDefault(); close() }}>
  <header class="dialog-header"><h2>{$t(title)}</h2><button class="icon" aria-label={$t("Закрыть")} onclick={close}><X size={17}/></button></header>
  {@render children()}
</dialog>
