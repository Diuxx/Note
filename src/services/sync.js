import { monthlyFiles, recordsForFile, validateRemote, mergeRecords } from '../core/notebook.js';

function readDocument(response, name) {
  if (!Number.isSafeInteger(response.version) || response.version < 0) throw new Error('Version Drive invalide.');
  return { version: response.version, records: validateRemote(response.data, name) };
}

export class SyncService {
  constructor(storage, identity, onStatus = () => {}) {
    this.storage = storage; this.identity = identity; this.onStatus = onStatus;
    this.running = null;
  }
  async verifyAccount(account) {
    const session = await this.identity.session();
    if (!session.authenticated || `google:${session.user?.id}` !== account) throw new Error('Session modifiée ou expirée. Reconnectez le compte ; les notes locales sont conservées.');
    if (!session.driveConnected) throw new Error('Autorisez Google Drive dans les paramètres.');
  }
  run(account) {
    if (account === 'anonymous') return Promise.resolve();
    if (this.running) return this.running;
    const work = () => this.synchronize(account);
    this.running = (globalThis.navigator?.locks
      ? navigator.locks.request(`note-sync:${account}`, work) : work())
      .finally(() => { this.running = null; });
    return this.running;
  }
  async synchronize(account) {
    this.onStatus('Synchronisation…');
    try {
      await this.verifyAccount(account);
      const local = await this.storage.read(account);
      const files = new Set([...monthlyFiles(local.records), ...await this.identity.files()]);
      for (const name of files) await this.syncFile(account, name);
      this.onStatus('Synchronisé');
    } catch (error) { this.onStatus(error.message, true); throw error; }
  }
  async syncFile(account, name) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.verifyAccount(account);
      const remote = readDocument(await this.identity.read(name), name);
      const snapshot = await this.storage.read(account);
      const local = recordsForFile(snapshot.records, name);
      const merged = mergeRecords(snapshot.bases[name]?.records ?? [], local, remote.records);
      // Save both variants before attempting any network write, including a failed/ambiguous one.
      await this.storage.update(account, current => ({ ...current,
        records: [...current.records.filter(note => !recordsForFile([note], name).length),
          ...mergeRecords(local, recordsForFile(current.records, name), merged)] }));
      let acknowledged = remote;
      if (JSON.stringify(merged) !== JSON.stringify(remote.records)) {
        try {
          await this.verifyAccount(account);
          acknowledged = readDocument(await this.identity.write(name, remote.version, merged), name);
        } catch (error) {
          if (error.status === 409 && error.code === 'SYNC_CONFLICT') continue;
          throw error;
        }
      }
      await this.verifyAccount(account);
      await this.storage.update(account, current => ({ ...current,
        records: [...current.records.filter(note => !recordsForFile([note], name).length),
          ...mergeRecords(merged, recordsForFile(current.records, name), acknowledged.records)],
        bases: { ...current.bases, [name]: acknowledged }
      }));
      return;
    }
    throw new Error('Conflits simultanés : les variantes sont conservées. Réessayez la synchronisation.');
  }
}
