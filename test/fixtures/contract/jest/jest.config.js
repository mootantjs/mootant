// The default timeout of a test is 1 s, under the wait of test/long.test.js.
export default {
  setupFiles: ['<rootDir>/test/setup.js'],
  testMatch: ['<rootDir>/test/*.test.js'],
  testEnvironment: 'node',
  testTimeout: 1000,
  transform: {},
}
