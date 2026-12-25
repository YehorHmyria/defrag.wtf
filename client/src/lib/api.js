import axios from 'axios';

const http = axios.create({ baseURL: '/api', timeout: 25000 });
const data = (p) => p.then((r) => r.data);
const stackParam = (stack) => (stack && stack.length ? stack.join(',') : undefined);

/**
 * GET with a short in-memory cache, so going back to a tab shows its data at once instead of
 * reloading (the server caches the same queries for 45-120 s anyway). Failed requests are not kept.
 */
const cache = new Map();
const cachedGet = (url, params, ttl = 60_000) => {
  const key = `${url}?${JSON.stringify(params || {})}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.promise;
  const promise = data(http.get(url, { params }));
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
};

export const getEvents = ({ stack, ...params }) => cachedGet('/events', { ...params, stack: stackParam(stack) });
export const getMap = (params) => cachedGet('/map', params, 120_000);
export const getEvent = (id) => cachedGet(`/event/${encodeURIComponent(id)}`);
export const getEntity = (slug, days = 30) => cachedGet(`/entity/${encodeURIComponent(slug)}`, { days }, 120_000);
export const getEntities = (params) => cachedGet('/entities', params, 120_000);
export const getPicks = () => cachedGet('/picks', {}, 5 * 60_000);
export const getMarkets = ({ symbol, days }) => cachedGet('/markets', { symbol, days }, 5 * 60_000);
export const getCoffeed = ({ date, stack } = {}) => cachedGet('/coffeed', { date, stack: stackParam(stack) }, 5 * 60_000);
export const getGraph = (params) => cachedGet('/graph', params);
export const getTrends = (params) => cachedGet('/trends', params);
export const getAlerts = ({ stack, ...params }) => cachedGet('/alerts', { ...params, stack: stackParam(stack) });
export const getStats = () => cachedGet('/stats');
export const getMe = () => data(http.get('/me'));
export const requestCode = (body) => data(http.post('/auth/code', body));
export const verifyCode = (body) => data(http.post('/auth/verify', body));
export const saveAccount = (fields) => data(http.put('/account', fields));
export const getSaved = () => data(http.get('/account/saved'));
export const signOut = () => data(http.post('/auth/logout'));
export const deleteAccount = () => data(http.delete('/account'));
export const getSources = () => data(http.get('/sources'));
export const searchArticles = (q) => data(http.get('/articles', { params: { q, type: 'all', days: 30, limit: 20 } }));
export const askDefrag = (question) => data(http.post('/ask', { question }));
export const runIngest = (secret) => data(http.post('/defrag/run', null, { headers: { 'x-defrag-secret': secret } }));
