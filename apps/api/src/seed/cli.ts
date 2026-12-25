import { randomBytes } from 'node:crypto';
import { connect, disconnect } from '../db/connect';
import { hashPassword } from '../services/auth';
import { buildSeed, SEED_USERS } from './data';
import { loadFirstSeed, loadSeed } from './load';

const uri = process.env.MONGODB_URI ?? '';
const local = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri);
/** For a new database anywhere. It refuses one that holds data. */
const first = process.argv.includes('--first');
const replace = process.env.NODE_ENV !== 'production' && local;
if (process.env.DEMO_MODE !== 'true' || !(first || replace)) {
  console.error(
    'Seeding deletes data. It only runs with DEMO_MODE=true, outside production, on a local database.\n' +
      'To fill a new, empty database elsewhere, add --first.',
  );
  process.exit(1);
}

const password = process.env.SEED_USER_PASSWORD || randomBytes(12).toString('base64url');
await connect(uri);
const data = buildSeed(await hashPassword(password));
try {
  console.table(await (first ? loadFirstSeed(data) : loadSeed(data)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
await disconnect();
console.log(
  `Accounts: ${SEED_USERS.filter((u) => u.role !== 'viewer')
    .map((u) => u.email)
    .join(', ')}`,
);
console.log(
  process.env.SEED_USER_PASSWORD ? 'Password: from SEED_USER_PASSWORD' : `Password: ${password}`,
);
