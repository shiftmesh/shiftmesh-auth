const { cleanupLocalFixture } = require("./local-stack.cjs");

module.exports = function globalTeardown() {
  cleanupLocalFixture();
};
