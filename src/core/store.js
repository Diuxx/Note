import { record, revise, importRecords } from './notebook.js';

export class NotebookStore extends EventTarget {
  constructor(storage, account = 'anonymous') {
    super(); this.storage = storage; this.account = account; this.records = [];
  }
  async load() {
    const account = this.account;
    const data = await this.storage.read(account);
    if (account !== this.account) return;
    this.records = data.records;
    this.dispatchEvent(new Event('change'));
  }
  async switchAccount(account) {
    const data = await this.storage.read(account);
    this.account = account; this.records = data.records;
    this.dispatchEvent(new Event('change'));
  }
  async change(callback, backup) {
    const account = this.account;
    await this.storage.update(account, data => ({ ...data, records: callback(data.records) }), backup);
    if (this.account === account) await this.load();
    this.dispatchEvent(new Event('saved'));
  }
  add(note) { return this.change(records => [...records, record(note)]); }
  edit(id, changes, expectedRevision) {
    return this.change(records => records.map(note => {
      if (note.id !== id) return note;
      if (expectedRevision && note.revision !== expectedRevision) throw new Error('Cette note a changé. Votre saisie est conservée ; rechargez la note avant de réessayer.');
      return revise(note, changes);
    }));
  }
  import(notes, source) { return this.change(records => importRecords(records, notes), source); }
}
