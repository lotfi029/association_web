// The part of the check's self-test that needs no browser (`rules/self-test.mjs`), so that it runs among the fast checks too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listsTest } from './self-test.mjs';

test('a new page is checked from its first day, and an exception holds only with its reason', () => assert.deepEqual(listsTest().faults, []));
