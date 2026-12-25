import mongoose from 'mongoose';

mongoose.set('strictQuery', 'throw');
mongoose.set('sanitizeFilter', true);

export async function connect(uri: string): Promise<void> {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000, autoIndex: false });
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName) {
    await mongoose.disconnect();
    throw new Error('MongoDB must run as a replica set. See README, "Database".');
  }
}

export async function createIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
}

export async function ping(): Promise<boolean> {
  try {
    await mongoose.connection.db?.admin().command({ ping: 1 }, { timeoutMS: 2_000 });
    return mongoose.connection.readyState === 1;
  } catch {
    return false;
  }
}

export const disconnect = () => mongoose.disconnect();
