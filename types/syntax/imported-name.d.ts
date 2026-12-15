/**
 * What a name declared by an import declaration refers to: one export of a
 * module, or the namespace object of the whole module.
 */
export type ImportedName =
  | {
      /**
       * Module specifier of the import declaration.
       */
      source: string

      /**
       * Import of one export: a named or a default import.
       */
      kind: 'named'

      /**
       * Exported name the import reads: the imported name of a named import,
       * even a string such as `'*'`, or `default` for a default import.
       */
      name: string
    }
  | {
      /**
       * Namespace import, `import * as name`, which reads the namespace object
       * of the module rather than one export.
       */
      kind: 'namespace'

      /**
       * Module specifier of the import declaration.
       */
      source: string

      /**
       * No exported name, as a namespace import reads none.
       */
      name: null
    }
