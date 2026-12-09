// Private media request scheduler. No persistent cache or shared object URLs.
const MAX_ACTIVE = 3;
const jobs = new Map();
const queue = [];
let active = 0;
const abortError = () => new DOMException('Media request cancelled', 'AbortError');

function settle(job, error, blob) {
  if (jobs.get(job.key) === job) jobs.delete(job.key);
  for (const sub of job.subs) {
    sub.signal?.removeEventListener('abort', sub.cancel);
    if (error) sub.reject(error); else sub.resolve(blob);
  }
  job.subs.clear();
}
function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.shift();
    if (!job.subs.size) continue;
    job.started = true;
    active++;
    const timeout = setTimeout(() => job.controller.abort(), 45000);
    (async () => {
      try {
        const response = await fetch(job.url, {
          headers: { Authorization: `Bearer ${job.token}` },
          cache: 'no-store', signal: job.controller.signal,
        });
        if (!response.ok) throw new Error(`Could not load media (${response.status})`);
        const blob = await response.blob();
        if (!blob.size) throw new Error('The file is empty');
        settle(job, null, blob);
      } catch (error) {
        settle(job, error.name === 'AbortError' && job.subs.size ? new Error('Media request timed out. Please retry.') : error);
      } finally {
        clearTimeout(timeout);
        active--;
        pump();
      }
    })();
  }
}
export function fetchPrivateMedia(url, token, { signal, priority = false } = {}) {
  if (!token) return Promise.reject(new Error('Please log in again.'));
  if (signal?.aborted) return Promise.reject(abortError());
  // Same account + exact URL only; never reuse completed downloads.
  const key = JSON.stringify([token, url]);
  let job = jobs.get(key);
  if (!job) {
    job = {key, url, token, controller:new AbortController(), subs:new Set(), started:false};
    jobs.set(key, job);
    if (priority) queue.unshift(job); else queue.push(job);
  } else if (priority && !job.started) {
    const index = queue.indexOf(job);
    if (index >= 0) { queue.splice(index, 1); queue.unshift(job); }
  }
  return new Promise((resolve, reject) => {
    const sub = {resolve, reject, signal, cancel:null};
    sub.cancel = () => {
      job.subs.delete(sub);
      signal?.removeEventListener('abort', sub.cancel);
      reject(abortError());
      if (!job.subs.size) {
        if (jobs.get(key) === job) jobs.delete(key);
        if (job.started) job.controller.abort();
        else { const i = queue.indexOf(job); if (i >= 0) queue.splice(i, 1); }
      }
    };
    job.subs.add(sub);
    signal?.addEventListener('abort', sub.cancel, {once:true});
    pump();
  });
}
