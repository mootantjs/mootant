export let limits = { attempts: 3, delay: 5 }

if (limits.attempts < 1) {
  throw new Error('No attempts')
}

export let total = limits.attempts * limits.delay
