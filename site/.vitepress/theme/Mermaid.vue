<script setup lang="ts">
import { useData } from 'vitepress';
import { computed, onMounted, ref, shallowRef, watchEffect } from 'vue';
import { diagramConfig } from '../mermaid';

/**
 * A ```mermaid block of a document, drawn in the browser. Until the drawing is ready, and where scripts do not
 * run, the diagram's source is shown as the code block it is in the repository.
 */
const props = defineProps<{ code: string; id: string }>();
const source = computed(() => decodeURIComponent(props.code));
const { isDark } = useData();
const host = ref<HTMLElement>();
const mount = shallowRef<typeof import('mermaid').mount>();
const drawn = ref(false);

onMounted(async () => {
  mount.value = (await import('mermaid')).mount;
});

watchEffect(async onCleanup => {
  if (!mount.value || !host.value) return;
  const diagram = mount.value(host.value, source.value, {
    id: props.id,
    config: { ...diagramConfig(isDark.value), suppressErrorRendering: true },
    availableWidth: true,
  });
  // Release Mermaid's resize and font listeners on a theme change or navigation.
  onCleanup(() => diagram.destroy());
  await diagram.ready;
  if (diagram.result) drawn.value = true;
});
</script>

<template>
  <div ref="host" />
  <div v-if="!drawn" class="language-mermaid">
    <pre><code>{{ source }}</code></pre>
  </div>
</template>
