/**
 * Where accounts live. Two stores with the same methods: Supabase tables (migration 003), and memory for the
 * staging demo and the tests. Sessions are looked up by the hash of the cookie.
 */
import crypto from "crypto";

const DEFAULTS = { lang: "en", types: [], stack: [], saved: [], digest: "off", digest_key: null, consent_at: null };

export function memoryStore({ now = Date.now, maxUsers = 500 } = {}) {
  const users = new Map(); // id -> user
  const sessions = new Map(); // token hash -> { user_id, expires }
  const byEmail = (email) => [...users.values()].find((u) => u.email === email) || null;
  return {
    async findOrCreate(email, fields) {
      const known = byEmail(email);
      if (known) return { user: known, isNew: false };
      if (users.size >= maxUsers) users.delete(users.keys().next().value);
      const user = { id: crypto.randomUUID(), unsub_token: crypto.randomUUID(), ...DEFAULTS, ...fields, email };
      users.set(user.id, user);
      return { user, isNew: true };
    },
    async update(id, fields) {
      const user = users.get(id);
      return user ? Object.assign(user, fields) : null;
    },
    async remove(id) {
      users.delete(id);
      for (const [k, s] of sessions) if (s.user_id === id) sessions.delete(k);
    },
    async addSession(hash, user_id, expires) { sessions.set(hash, { user_id, expires }); },
    async bySession(hash) {
      const s = sessions.get(hash);
      return s && s.expires > now() ? users.get(s.user_id) || null : null;
    },
    async endSession(hash) { sessions.delete(hash); },
    async unsubscribe(token) {
      const user = [...users.values()].find((u) => u.unsub_token === token);
      if (user) user.digest = "off";
      return Boolean(user);
    },
    async subscribers(kind, key) { return [...users.values()].filter((u) => u.digest === kind && u.digest_key !== key); },
    async claim(user, key) {
      const u = users.get(user.id);
      if (!u || u.digest === "off" || u.digest_key === key) return false;
      u.digest_key = key;
      return true;
    },
  };
}

export function supabaseStore(db, prefix) {
  const USERS = `${prefix}_users`, SESSIONS = `${prefix}_sessions`;
  const run = async (query) => {
    const { data, error } = await query;
    if (error) throw new Error(`accounts: ${error.message}`);
    return data;
  };
  const users = () => db.from(USERS);
  const find = (email) => run(users().select("*").eq("email", email).maybeSingle());
  return {
    async findOrCreate(email, fields) {
      const known = await find(email);
      if (known) return { user: known, isNew: false };
      // two sign-ins at the same moment: the second insert does nothing and reads the first one's row
      const added = await run(users().upsert({ ...fields, email }, { onConflict: "email", ignoreDuplicates: true }).select().maybeSingle());
      return added ? { user: added, isNew: true } : { user: await find(email), isNew: false };
    },
    ready: () => run(users().select("id").limit(1)),
    update: (id, fields) => run(users().update(fields).eq("id", id).select().maybeSingle()),
    remove: (id) => run(users().delete().eq("id", id)), // sessions go with it (ON DELETE CASCADE)
    async addSession(token_hash, user_id, expires) {
      await run(db.from(SESSIONS).delete().eq("user_id", user_id).lt("expires_at", new Date().toISOString()));
      await run(db.from(SESSIONS).insert({ token_hash, user_id, expires_at: new Date(expires).toISOString() }));
    },
    async bySession(hash) {
      const row = await run(db.from(SESSIONS).select(`user:${USERS}(*)`).eq("token_hash", hash).gt("expires_at", new Date().toISOString()).maybeSingle());
      return row?.user || null;
    },
    endSession: (hash) => run(db.from(SESSIONS).delete().eq("token_hash", hash)),
    unsubscribe: async (token) => (await run(users().update({ digest: "off" }).eq("unsub_token", token).select("id"))).length > 0,
    subscribers: (kind, key) => run(users().select("*").eq("digest", kind).or(`digest_key.is.null,digest_key.neq.${key}`).order("created_at").limit(1000)),
    // one UPDATE decides who sends: a second server, or a restart, finds the key already set
    claim: async (user, key) =>
      (await run(users().update({ digest_key: key }).eq("id", user.id).neq("digest", "off").or(`digest_key.is.null,digest_key.neq.${key}`).select("id"))).length > 0,
  };
}
