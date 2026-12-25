/**
 * Key of the registered symbol under which `globalThis` holds the function that
 * the module after each preload of the project calls, which puts mootant's last
 * plugin behind the plugins registered so far.
 */
export const LAST_PLUGIN_KEY = 'mootant.last-plugin'
