// Runs tests/tests.js in Node.js (no dependencies).
const path = require('path');
for (const f of ['js/physics.js', 'js/rules.js', 'tests/tests.js']) require(path.join(__dirname, '..', f));
const failed = globalThis.Billiards.tests.runAll(console.log);
process.exit(failed ? 1 : 0);
