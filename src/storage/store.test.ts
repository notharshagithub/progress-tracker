import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { upsertCheckpoint } from './store';
import type { Checkpoint } from '../types';

const checkpoint = (overrides: Partial<Checkpoint> = {}): Checkpoint => ({
  id: 'one', activityId: 'chatgpt:abc', url: 'https://chatgpt.com/c/abc', domain: 'chatgpt.com', title: 'Study', site: 'chatgpt', favicon: '', createdAt: 10, updatedAt: 10, status: 'in-progress', notes: '', scrollX: 0, scrollY: 100, scrollPercent: 25, containerSelector: '', anchor: { exact: 'old', before: '', after: '', heading: '', selector: '' }, selectedText: '', metadata: {}, schemaVersion: 1, ...overrides
});

describe('checkpoint lifecycle storage rules', () => {
  it('updates the same unfinished activity without making a duplicate and preserves notes', () => {
    const previous = checkpoint({ notes: 'Remember the proof' });
    const next = checkpoint({ id: 'two', createdAt: 99, updatedAt: 20, scrollY: 500, anchor: { exact: 'new', before: '', after: '', heading: '', selector: '' } });
    const result = upsertCheckpoint([previous], next);
    assert.equal(result.rows.length, 1);
    assert.equal(result.saved.id, 'one');
    assert.equal(result.saved.createdAt, 10);
    assert.equal(result.saved.notes, 'Remember the proof');
    assert.equal(result.saved.scrollY, 500);
  });
  it('creates a separate activity for a different conversation', () => {
    const result = upsertCheckpoint([checkpoint()], checkpoint({ id: 'two', activityId: 'chatgpt:def' }));
    assert.equal(result.rows.length, 2);
  });
  it('starts a fresh unfinished record after the prior activity was completed', () => {
    const result = upsertCheckpoint([checkpoint({ status: 'completed' })], checkpoint({ id: 'two' }));
    assert.equal(result.rows.length, 2);
    assert.equal(result.saved.id, 'two');
  });
});
