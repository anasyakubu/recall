import mongoose from 'mongoose';

/** Kept on globalThis so that warm function invocations reuse one connection. */
const cache = globalThis as unknown as { __recallDb?: { uri: string; promise: Promise<typeof mongoose> } };

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', false);

export function connectDb(uri: string): Promise<typeof mongoose> {
  if (cache.__recallDb?.uri === uri) return cache.__recallDb.promise;
  const promise = mongoose.connect(uri, { maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 60_000, serverSelectionTimeoutMS: 8_000, autoIndex: process.env.MONGO_AUTO_INDEX !== 'off' });
  cache.__recallDb = { uri, promise };
  promise.catch(() => { delete cache.__recallDb; });
  return promise;
}
export async function closeDb() { delete cache.__recallDb; await mongoose.disconnect(); }
