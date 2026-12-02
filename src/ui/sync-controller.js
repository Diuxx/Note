// Keeps full refreshes (foreground, reconnect, manual) distinct from local
// edit uploads. A full refresh takes precedence when requests overlap.
export class SyncController {
  constructor({ store, sync, status, canSync, onChange }) {
    Object.assign(this, { store, sync, status, canSync, onChange });
    this.running = false;
    this.queued = null;
    this.timer = null;
    this.account = null;
  }

  clearQueue() {
    clearTimeout(this.timer);
    this.queued = null;
  }

  schedule(dirtyOnly = true) {
    if (this.store.account === 'anonymous') { this.status('Local'); return; }
    this.status('À synchroniser');
    this.queued = this.queued === false ? false : dirtyOnly;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.runQueued(); }, 1500);
  }

  async runQueued() {
    if (this.queued === null) return;
    const dirtyOnly = this.queued;
    this.queued = null;
    await this.run(dirtyOnly);
  }

  async run(dirtyOnly = false) {
    if (!this.canSync() || this.store.account === 'anonymous') return;
    if (!navigator.onLine) { this.status('Hors ligne'); return; }
    if (this.running) { this.schedule(dirtyOnly); return; }
    if (this.queued === false) dirtyOnly = false;
    this.clearQueue();
    this.running = true;
    this.account = this.store.account;
    try {
      await this.sync.run(this.account, { dirtyOnly });
    } catch { /* SyncService already reports the failure and preserves pending data. */ }
    finally {
      try {
        // Successful months can change even when another month's sync fails.
        await this.store.load();
        this.onChange();
      } catch (error) {
        this.status(error.message, true);
      } finally {
        this.running = false;
        this.account = null;
        if (this.queued !== null) this.schedule(this.queued);
      }
    }
  }
}
