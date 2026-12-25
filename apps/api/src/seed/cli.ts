import { randomBytes } from 'node:crypto';
import { connect, disconnect } from '../db/connect';
import { hashPassword } from '../services/auth';
import { buildSeed, SEED_USERS } from './data';
import { loadSeed } from './load';

const uri = process.env.MONGODB_URI ?? '';
const local = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri);
if (process.env.DEMO_MODE !== 'true' || process.env.NODE_ENV === 'production' || !local) {
  console.error(
    'Seeding deletes data. It only runs with DEMO_MODE=true, outside production, on a local database.',
  );
  process.exit(1);
}

const password = process.env.SEED_USER_PASSWORD || randomBytes(12).toString('base64url');
await connect(uri);
console.table(await loadSeed(buildSeed(await hashPassword(password))));
await disconnect();
console.log(
  `Accounts: ${SEED_USERS.filter((u) => u.role !== 'viewer')
    .map((u) => u.email)
    .join(', ')}`,
);
console.log(
  process.env.SEED_USER_PASSWORD ? 'Password: from SEED_USER_PASSWORD' : `Password: ${password}`,
);
