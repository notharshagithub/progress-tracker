import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchAnchor } from './restore';

describe('text anchor matching', () => {
  const nodes = [
    { id: 'message-1', text: 'Earlier paragraph about something else.' },
    { id: 'message-2', text: 'We stopped near the attention mechanism explanation.' },
    { id: 'heading', text: 'Attention mechanism' }
  ];
  it('prefers a stable message identifier', () => assert.equal(matchAnchor(nodes, { messageId: 'message-1', exact: 'attention mechanism', heading: '' }), 0));
  it('finds normalized exact text when identifiers are unavailable', () => assert.equal(matchAnchor(nodes, { exact: '  STOPPED near the   attention mechanism explanation. ', heading: '' }), 1));
  it('falls back to the matching heading', () => assert.equal(matchAnchor(nodes, { exact: 'content no longer present', heading: 'Attention mechanism' }), 2));
  it('uses overlapping text words when exact wording changed', () => assert.equal(matchAnchor(nodes, { exact: 'We stopped with attention mechanism discussion revised', heading: '' }), 1));
  it('returns no match when saved content is gone', () => assert.equal(matchAnchor(nodes, { exact: 'not here', heading: 'missing heading' }), -1));
});
