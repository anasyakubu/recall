import { expect, inject, it } from 'vitest';
import mongoose from 'mongoose';
import { closeDb, connectDb } from '../src/index.js';

it('connects to the database it is told to, whatever the address says', async () => {
  await closeDb();
  await connectDb(`${inject('mongo')}from-address`, 'from-setting');
  expect(mongoose.connection.db?.databaseName).toBe('from-setting');
  await closeDb();
});
