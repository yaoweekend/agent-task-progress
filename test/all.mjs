// Run with `node test/all.mjs`. Each file registers its node:test cases on
// import; the process exits non-zero when any of them fails. Avoids
// `node --test`, whose Windows child-process launch is blocked in this sandbox.
import './core.test.mjs';
import './client.test.mjs';
import './index.test.mjs';
