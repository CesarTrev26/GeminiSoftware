import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_STATUSES, CONVERSATION_STATUSES, QUOTE_STATUSES, normalizeStatus } from './statuses';

test('normalizeStatus accepts current values in any case', () => {
  assert.equal(normalizeStatus('contacted', CONTACT_STATUSES), 'CONTACTED');
  assert.equal(normalizeStatus(' HOT_LEAD ', CONVERSATION_STATUSES), 'HOT_LEAD');
});

test('normalizeStatus maps spellings saved by older admin panels', () => {
  assert.equal(normalizeStatus('PENDING', CONTACT_STATUSES), 'NEW');
  assert.equal(normalizeStatus('RESOLVED', CONTACT_STATUSES), 'CONVERTED');
  assert.equal(normalizeStatus('pending', QUOTE_STATUSES), 'NEW');
  assert.equal(normalizeStatus('accepted', QUOTE_STATUSES), 'WON');
  assert.equal(normalizeStatus('rejected', QUOTE_STATUSES), 'LOST');
});

test('normalizeStatus rejects unknown values', () => {
  assert.equal(normalizeStatus('DELETED', CONTACT_STATUSES), null);
  assert.equal(normalizeStatus('WON', CONTACT_STATUSES), null);
  assert.equal(normalizeStatus(undefined, QUOTE_STATUSES), null);
});
