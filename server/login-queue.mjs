import { errors } from '../src/lib/errors.ts';

// Bound both queued passwords and concurrent scrypt memory (128 MiB per job).
export function loginQueue(workers = 8, capacity = 512) {
  let active = 0;
  const waiting = [];
  let charges = [];

  function drain() {
    while (active < workers && waiting.length) {
      const job = waiting.shift();
      job.cleanup();
      if (job.cancelled()) {
        job.reject(errors.rateLimited(1000));
        continue;
      }
      active++;
      run(job).then(job.resolve, job.reject).finally(() => {
        active--;
        drain();
      });
    }
  }

  async function run({ client, task, signIn }) {
    const now = Date.now();
    charges = charges.filter(c => c.until > now);
    const local = charges.filter(c => c.client === client);
    const blocked = charges.length >= 25 ? charges : local.length >= 15 ? local : null;
    if (blocked) throw errors.rateLimited(Math.min(...blocked.map(c => c.until)) - now);
    // Reserve before hashing so parallel failures cannot exceed either budget.
    const charge = { client, until: now + 60000 };
    charges.push(charge);
    const result = await task();
    if (signIn) charges = charges.filter(c => c !== charge);
    return result;
  }

  return (client, signIn, cancelled, task, response) => {
    if (waiting.length + active >= capacity) throw errors.rateLimited(1000);
    return new Promise((resolve, reject) => {
      const job = { client, signIn, cancelled, task, resolve, reject };
      // A disconnected client must not hold a queue slot or retain its password.
      const remove = () => {
        const index = waiting.indexOf(job);
        if (index < 0) return;
        waiting.splice(index, 1);
        job.cleanup();
        reject(errors.rateLimited(1000));
      };
      const timer = setTimeout(remove, 45000);
      job.cleanup = () => {
        clearTimeout(timer);
        response?.off('close', remove);
      };
      if (cancelled()) {
        clearTimeout(timer);
        reject(errors.rateLimited(1000));
        return;
      }
      response?.once('close', remove);
      waiting.push(job);
      drain();
    });
  };
}
