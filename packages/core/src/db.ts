import mongoose from 'mongoose';

/** Kept on globalThis so that warm function invocations reuse one connection. */
const cache = globalThis as unknown as { __recallDb?: { uri: string; dbName: string; promise: Promise<typeof mongoose> } };

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', false);

/** `dbName` decides the database, even when the address names another one. */
export function connectDb(uri: string, dbName: string): Promise<typeof mongoose> {
  if (cache.__recallDb?.uri === uri && cache.__recallDb.dbName === dbName) return cache.__recallDb.promise;
  const promise = mongoose.connect(uri, { dbName, maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 60_000, serverSelectionTimeoutMS: 8_000, autoIndex: process.env.MONGO_AUTO_INDEX !== 'off' });
  cache.__recallDb = { uri, dbName, promise };
  promise.catch(() => { delete cache.__recallDb; });
  return promise;
}
export async function closeDb() { delete cache.__recallDb; await mongoose.disconnect(); }
