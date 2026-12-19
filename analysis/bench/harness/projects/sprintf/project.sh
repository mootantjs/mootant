REPO=https://github.com/alexei/sprintf.js
SHA=3a0d8c26d291b5bd9f1974877ecc50739921d6f5
RUNNER=mocha
MUTATE=(src/sprintf.js)
TEST_CMD=(node node_modules/mocha/bin/mocha.js 'test/*.js')
install_deps() {
  npm pkg delete devDependencies
  mv package-lock.json ../sprintf-lock.old
}
add_tools() {
  npm install -D --save-exact --ignore-scripts --legacy-peer-deps "$MOOTANT_TGZ" mocha@12.0.3 "@stryker-mutator/core@$STRYKER_VERSION" "@stryker-mutator/mocha-runner@$STRYKER_VERSION"
}
