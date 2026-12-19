REPO=https://github.com/vercel/ms
SHA=4ff48cec099f0514c3e9bbca18706c9c21122bfb
RUNNER=jest
MUTATE=(src/index.ts)
TEST_CMD=(node node_modules/jest/bin/jest.js --runInBand --env node --no-coverage)
install_deps() {
  sed -i 's/collectCoverage: true/collectCoverage: false/' jest.config.ts
  npm pkg set scripts.test='jest --env node'
}
add_tools() {
  npm install -D --save-exact --ignore-scripts --legacy-peer-deps "$MOOTANT_TGZ" ts-node@10.9.2 "@stryker-mutator/core@$STRYKER_VERSION" "@stryker-mutator/jest-runner@$STRYKER_VERSION"
}
