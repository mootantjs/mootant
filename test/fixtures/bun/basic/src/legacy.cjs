'use strict'

let counts = { calls: 0 }

function greet(name) {
  counts.calls += 1
  return 'Hello, ' + (name || 'you')
}

exports.greet = greet
exports.countCalls = () => counts.calls
