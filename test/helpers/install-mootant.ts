import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { locatePackage } from '../../core/files/locate-package'
import { dependencies } from '../../package.json'
import { linkPackage } from './link-package'
import { runScript } from './run-script'

/**
 * Root of the repository, whose package is installed.
 */
let repository = path.resolve(import.meta.dirname, '../..')

/**
 * Builds the package and installs it with its dependencies into a
 * `node_modules` folder, as a package manager does. Test files that run at the
 * same time may each do so: every build writes to a folder of its own, so it
 * goes without the lock with which Vite refuses a second build of a project.
 *
 * @param modules - The `node_modules` folder.
 * @returns Absolute path of the installed package.
 */
export async function installMootant(modules: string): Promise<string> {
  let mootant = path.join(modules, 'mootant')
  await runScript(repository, [
    path.join(locatePackage('vite', repository)!, 'bin/vite.js'),
    'build',
    '--bypass-lock',
    '--outDir',
    path.join(mootant, 'dist'),
    '--logLevel',
    'error',
  ])
  await mkdir(path.join(mootant, 'bin'))
  await copyFile(
    path.join(repository, 'bin/mootant.js'),
    path.join(mootant, 'bin/mootant.js'),
  )
  await copyFile(
    path.join(repository, 'package.json'),
    path.join(mootant, 'package.json'),
  )
  await Promise.all(
    Object.keys(dependencies).map(name => linkPackage(modules, name)),
  )
  return mootant
}
