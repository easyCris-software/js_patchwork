import { defineConfig } from 'tsup'

export default defineConfig({
  entry: { index: 'src/index.ts', editor: 'src/editor/index.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  // Shared chunks for CommonJS too, so both entries use one RecipeError and ComposeError class.
  splitting: true,
})
