import type { Runtime } from 'node:inspector'

/**
 * Makes a portable self-time bucket and stack markers for one V8 frame. Keep
 * module loading (including V8 compilation) separate from source
 * transformation. Ancestors of the leaf can be from a different bucket.
 *
 * @param frame - One named or anonymous frame, with a zero-based line.
 * @param project - Name of the prepared benchmark checkout.
 * @returns Portable frame label, exclusive group and overlapping markers.
 */
export function classifyFrame(frame: Runtime.CallFrame, project: string) {
  let { functionName: name, url, lineNumber } = frame
  let local =
    url.includes('/projects/' + project + '/') &&
    !url.includes('/node_modules/')
  let dependency = url.includes('/node_modules/')
  let file =
    dependency ? url.split('/node_modules/').at(-1)!
    : local ? url.split('/projects/' + project + '/').at(-1)!
    : url.startsWith('node:') ? url
    : url.match(/\/mootant-[^/]+\/jest\/[^/]+$/u) ?
      'mootant/tmp/jest/' + url.split('/').at(-1)
    : url ? '(external)'
    : '(V8)'
  let source =
    local && /(^|\/)tests?\/|\.(test|spec)\.[cm]?[jt]sx?$/u.test(file)
  let loader =
    /^node:(internal\/(modules|bootstrap|vm)|vm)/u.test(url) ||
    (!url &&
      /^(compile|Compile|ModuleWrap|internalModuleStat|getPackageScopeConfig)/u.test(
        name,
      ))
  let compile =
    /^(compileSourceTextModule|compileForInternalLoader|compileFunctionForCJSLoader|internalCompileFunction|wrapSafe)$/u.test(
      name,
    )
  let transform =
    (file === 'node:internal/deps/amaro/dist/index' &&
      name === 'transformSync') ||
    (dependency &&
      /^(?:vite|vitest|@vitest|rolldown|@vitejs|ts-jest|ts-node|typescript|@jest\/transform|@babel|esbuild|@swc)\//u.test(
        file,
      ) &&
      /^(?:transform(?:Async|Sync|Source|SourceAsync|WithOxc|WithEsbuild|Script|Request)?|ssrTransform(?:Script)?|doTransform|loadAndTransform|transpileModule|processWithTs|getCompiledOutput|transpileOnly|emit)$/u.test(
        name,
      ))
  let runner =
    ((file.endsWith('/mocha/lib/runnable.js') ||
      file === 'mocha/lib/runnable.js') &&
      name === 'callFn') ||
    (file.startsWith('node:internal/test_runner/test') && name === 'run') ||
    // Vitest 5 inlines the runner. Its withCancel wrapper is installed on
    // the task handler. The separate runWithSuite also covers collection.
    (file.startsWith('vitest/dist/chunks/run.') && name === 'runWithCancel') ||
    (file.startsWith('@vitest/runner/') &&
      /^(?:runTest|runTask)$/u.test(name)) ||
    (file.startsWith('jest-circus/') &&
      /^(?:callAsyncCircusFn|_callCircusTest)$/u.test(name))
  let self =
    !url && name === '(idle)' ? 'idle'
    : !url && name === '(garbage collector)' ? 'gc'
    : !url && name === '(program)' ? 'program'
    : loader ? 'loader'
    : !url ? 'native'
    : file.startsWith('mootant/') ? 'mootant'
    : file.startsWith('node:internal/test_runner') || file === 'node:test' ?
      'runner'
    : file.startsWith('node:') ? 'node'
    : /^(?:@vitest|vitest|mocha|jest|@jest|jest-[^/]+|tinypool)\//u.test(file) ?
      'runner'
    : (
      /^(?:vite|rolldown|@vitejs|ts-jest|ts-node|typescript|@babel|esbuild|@swc)\//u.test(
        file,
      )
    ) ?
      'tools'
    : source ? 'testFile'
    : local ? 'project'
    : dependency ? 'thirdParty'
    : 'external'
  return {
    label: [name || '(anonymous)', file, lineNumber + 1] as const,
    location:
      file.startsWith('jest-circus/') && name === 'makeSingleTestResult',
    quickSort:
      file === 'source-map/lib/quick-sort.js' && name === 'doQuickSort',
    transform,
    compile,
    runner,
    source,
    self,
  }
}
