// The default timeout of a test is 1 s, under the wait of test/long.test.js.
export default {
  test: {
    setupFiles: ['./test/setup.js'],
    include: ['test/*.test.js'],
    testTimeout: 1000,
  },
}
