import type { TemplateOutcome } from './template-outcome'
import type { ParsedFile } from './parsed-file'

/**
 * File whose text parsed, with everything in it that holds code.
 */
export interface ParsedSource {
  /**
   * Template of a Svelte or Vue component, or null when the file has none, its
   * compiler is not given or the template does not parse.
   */
  template: Extract<TemplateOutcome, { kind: 'parsed' }> | null

  /**
   * The whole JavaScript or TypeScript file, or each script block of a
   * component in source order.
   */
  scripts: readonly ParsedFile[]

  /**
   * Name of the file.
   */
  file: string
}
