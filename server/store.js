import fs from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { seed } from './seed.js';

export class LocalStore {
  constructor(file) {
    this.file = file;
    this.data = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : seed();
    this.data.checkouts ||= [];
    this.queue = file && !fs.existsSync(file) ? this.persist(this.data) : Promise.resolve();
  }
  async persist(data) {
    if (!this.file) return;
    await mkdir(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    await writeFile(temporary, JSON.stringify(data, null, 2));
    await rename(temporary, this.file);
  }
  async transaction(change) {
    const result = this.queue.then(async () => {
      const next = structuredClone(this.data);
      const value = await change(next);
      await this.persist(next);
      this.data = next;
      return structuredClone(value);
    });
    this.queue = result.catch(() => {});
    return result;
  }
  async all(table) { await this.queue; return structuredClone(this.data[table] || []); }
  async insert(table, data) {
    const row = { id: randomUUID(), ...data };
    return this.transaction(next => { next[table] ||= []; next[table].push(row); return row; });
  }
  async update(table, id, data) {
    return this.transaction(next => { const row = next[table].find(item => item.id === id); if (!row) return null; Object.assign(row, data); return row; });
  }
  async remove(table, id) {
    await this.transaction(next => { next[table] = next[table].filter(row => row.id !== id); return null; });
  }
  async reset() { await this.transaction(next => { Object.keys(next).forEach(k => delete next[k]); Object.assign(next, seed(), { checkouts: [] }); return null; }); }
}

export function supabaseClient(config, token) {
  return createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false }, global: token ? { headers: { Authorization: `Bearer ${token}` } } : {} });
}
export class SupabaseStore {
  constructor(client) { this.client = client; }
  async result(query) {
    const { data, error } = await query;
    if (error) {
      const problem = new Error(error.code === '23505' ? 'This record already exists.' : 'The database could not complete this request. Check your schema and permissions.');
      problem.status = error.code === '23505' ? 409 : 400;
      throw problem;
    }
    return data;
  }
  async all(table) {
    if (table !== 'inquiry_messages') return this.result(this.client.from(table).select('*'));
    const rows=[];
    for(let offset=0;;offset+=500) {
      const page=await this.result(this.client.from(table).select('*').order('created_at').order('id').range(offset,offset+499));
      rows.push(...page);
      if(page.length<500)return rows;
    }
  }
  async findStudent(email) { const rows = await this.result(this.client.rpc('find_student_by_email', { student_email: email })); return rows[0] || null; }
  insert(table, data) { return this.result(this.client.from(table).insert(data).select().single()); }
  update(table, id, data) { return this.result(this.client.from(table).update(data).eq('id', id).select().single()); }
  async remove(table, id) { await this.result(this.client.from(table).delete().eq('id', id)); }
}
