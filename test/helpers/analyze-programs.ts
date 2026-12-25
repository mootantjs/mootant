import type { Program, Node } from 'oxc-parser'

import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import type { TemplateExpression } from '../../types/source/template-expression'
import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'

import { parseComponentTemplate } from '../../core/parser/parse-component-template'
import { getSharedScopes } from '../../core/parser/get-shared-scopes'
import { getSourceBlocks } from '../../core/parser/get-source-blocks'
import { analyzeScopes } from '../../core/hints/analyze-scopes'
import { parseFile } from '../../core/parser/parse-file'

/**
 * Program of a file with its scope analysis.
 */
export interface AnalyzedProgram {
  /**
   * Code of the template in source order, or null for a script.
   */
  expressions: readonly TemplateExpression[] | null

  /**
   * Scopes of the program whose names code outside it may read and write.
   */
  shared: ReadonlySet<Node>

  /**
   * Scope analysis of the program.
   */
  scopes: ScopeAnalysis

  /**
   * Root of the program.
   */
  program: Program
}

/**
 * Analyzes the scopes of every program of a file, as generateFileMutants splits
 * it: the whole text of a JavaScript or TypeScript file, or every script block
 * and the template of a component. A program that does not parse fails the
 * test.
 *
 * @param file - Path of the file, whose extension tells the framework.
 * @param source - Text of the file.
 * @returns Every program with its scope analysis and shared scopes, the
 *   template last.
 * @throws Error - When a program does not parse.
 */
export function analyzePrograms(
  file: string,
  source: string,
): AnalyzedProgram[] {
  let programs: AnalyzedProgram[] = getSourceBlocks(file, source).map(block => {
    let outcome = parseFile(file, block.text, block)
    if (outcome.kind === 'failed') {
      throw new Error(`A script block of ${file} does not parse.`)
    }
    let { program } = outcome.parsed
    return {
      scopes: analyzeScopes(program, block.typeParameters),
      shared: getSharedScopes(file, program, null),
      expressions: null,
      program,
    }
  })
  let template = parseComponentTemplate(
    { svelte, vue },
    { lang: 'js', source, file },
  )
  if (template.kind === 'failed') {
    throw new Error(`The template of ${file} does not parse.`)
  }
  if (template.kind === 'parsed') {
    let { program } = template.parsed
    programs.push({
      shared: getSharedScopes(file, program, template.expressions),
      expressions: template.expressions,
      scopes: analyzeScopes(program),
      program,
    })
  }
  return programs
}
