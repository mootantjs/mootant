import type { KnipConfig } from 'knip'

export default {
  ignoreDependencies: [
    '@sveltejs/vite-plugin-svelte',
    '@vitejs/plugin-vue',
    'bun',
  ],
  ignore: ['test/fixtures/**'],
} satisfies KnipConfig
