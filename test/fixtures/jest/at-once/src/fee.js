const { stop } = require('../lib/stop')

exports.fee = total => (total >= 100 ? 0 : 5)

exports.check = ready => ready || stop()
