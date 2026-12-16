import type { Checkpoint, Status } from '../types';
import { CURRENT_SCHEMA } from '../types';

const KEY = 'checkpoints';
export function upsertCheckpoint(rows: Checkpoint[], input: Checkpoint): { rows: Checkpoint[]; saved: Checkpoint } {
  const copy = [...rows];
  const index = copy.findIndex(row => row.activityId === input.activityId && row.status === 'in-progress');
  let saved = input;
  if (index >= 0) {
    const prior = copy[index];
    saved = { ...prior, ...input, id: prior.id, createdAt: prior.createdAt, notes: prior.notes, title: prior.customTitle ? prior.title : input.title, status: 'in-progress', schemaVersion: CURRENT_SCHEMA };
    copy[index] = saved;
  } else copy.unshift(input);
  return { rows: copy, saved };
}
export async function allCheckpoints(): Promise<Checkpoint[]> {
  const value = (await chrome.storage.local.get(KEY))[KEY];
  return Array.isArray(value) ? value as Checkpoint[] : [];
}
export async function saveCheckpoint(input: Checkpoint, auto = false): Promise<Checkpoint | undefined> {
  const existing = await allCheckpoints();
  const prior = existing.find(row => row.activityId === input.activityId && row.status === 'in-progress');
  if (auto && (!prior || (!input.anchor.exact && !(Number(input.metadata.currentTime) > 0)))) return;
  if (auto && prior && prior.anchor.exact === input.anchor.exact && Math.abs(prior.scrollY-input.scrollY) < 12
      && prior.metadata.codeSnapshot === input.metadata.codeSnapshot
      && Math.abs(Number(prior.metadata.currentTime ?? 0)-Number(input.metadata.currentTime ?? 0)) < 5) return prior;
  if (prior?.metadata.codeSnapshot && !input.metadata.codeSnapshot) input.metadata.codeSnapshot = prior.metadata.codeSnapshot;
  const { rows, saved: result } = upsertCheckpoint(existing, input);
  await chrome.storage.local.set({ [KEY]: rows });
  await updateBadge(rows);
  return result;
}
export async function updateCheckpoint(id: string, patch: Partial<Checkpoint>): Promise<void> {
  const rows = await allCheckpoints(); const i = rows.findIndex(row => row.id === id); if (i < 0) return;
  if (patch.status === 'in-progress' && rows.some(row => row.id !== id && row.activityId === rows[i].activityId && row.status === 'in-progress')) {
    throw new Error('There is already an unfinished checkpoint for this activity.');
  }
  rows[i] = { ...rows[i], ...patch, updatedAt: Date.now() };
  await chrome.storage.local.set({ [KEY]: rows }); await updateBadge(rows);
}
export async function changeStatus(id: string, status: Status): Promise<void> {
  await updateCheckpoint(id, { status, completedAt: status === 'completed' ? Date.now() : undefined });
}
export async function removeCheckpoint(id: string): Promise<void> {
  const rows = (await allCheckpoints()).filter(row => row.id !== id);
  await chrome.storage.local.set({ [KEY]: rows }); await updateBadge(rows);
}
export async function updateBadge(rows?: Checkpoint[]): Promise<void> {
  const count = (rows ?? await allCheckpoints()).filter(row => row.status === 'in-progress').length;
  await chrome.action.setBadgeText({ text: count ? String(count) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#144fd6' });
}
export async function migrate(): Promise<void> {
  const rows = await allCheckpoints(); let dirty = false;
  for (const row of rows) if (!row.schemaVersion) { row.schemaVersion = CURRENT_SCHEMA; dirty = true; }
  if (dirty) await chrome.storage.local.set({ [KEY]: rows });
  await updateBadge(rows);
}
export function validateBackup(value: unknown): Checkpoint[] {
  const envelope = value as { version?: unknown; checkpoints?: unknown } | null;
  if (envelope?.version !== 1 || !Array.isArray(envelope.checkpoints) || envelope.checkpoints.length > 10000) {
    throw new Error('Expected a version 1 Resume My Work backup.');
  }
  return envelope.checkpoints.map((row: Checkpoint) => {
    const validString = (value: unknown, limit = 10000) => typeof value === 'string' && value.length <= limit;
    if (!row || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.id) || typeof row.id !== 'string'
        || ![row.activityId,row.title,row.url,row.notes,row.containerSelector,row.selectedText].every(v => validString(v))
        || !['chatgpt','leetcode','youtube','other'].includes(row.site)
        || !['in-progress','completed','archived'].includes(row.status)
        || ![row.createdAt,row.updatedAt,row.scrollX,row.scrollY,row.scrollPercent].every(Number.isFinite)
        || row.scrollPercent < 0 || row.scrollPercent > 100
        || !row.anchor || ![row.anchor.exact,row.anchor.before,row.anchor.after,row.anchor.heading,row.anchor.selector].every(v => validString(v))
        || !row.metadata || typeof row.metadata !== 'object' || Array.isArray(row.metadata)) {
      throw new Error('Backup contains an invalid checkpoint.');
    }
    const url = new URL(row.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Backup contains an unsupported URL.');
    const metadata: Record<string, unknown> = {};
    for (const key of ['codeSnapshot','language','videoId','problemSlug','conversationId']) {
      if (validString(row.metadata[key], key === 'codeSnapshot' ? 50000 : 300)) metadata[key] = row.metadata[key];
    }
    for (const key of ['currentTime','duration']) {
      if (Number.isFinite(row.metadata[key]) && Number(row.metadata[key]) >= 0) metadata[key] = row.metadata[key];
    }
    return { ...row, domain: url.hostname, favicon: '', metadata, schemaVersion: CURRENT_SCHEMA };
  });
}

export async function importCheckpoints(value: unknown) {
  const incoming = validateBackup(value);
  const rows = new Map((await allCheckpoints()).map(row => [row.id, row]));
  for (const row of incoming) {
    const prior = rows.get(row.id);
    if (!prior || prior.updatedAt < row.updatedAt) rows.set(row.id, row);
  }
  const activities = new Set<string>();
  const merged = [...rows.values()].sort((a,b) => b.updatedAt - a.updatedAt).map(row => {
    if (row.status !== 'in-progress') return row;
    if (activities.has(row.activityId)) return { ...row, status: 'archived' as const };
    activities.add(row.activityId);
    return row;
  });
  await chrome.storage.local.set({ [KEY]: merged });
  await updateBadge(merged);
}
