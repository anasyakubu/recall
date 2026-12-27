import type { Services } from './services.js';
import { ENTITY_MODELS, JobModel, MediaModel, PassageModel, ReviewLogModel, SyncStateModel, USER_COLLECTIONS, UserModel } from './models.js';
import { toClient, toLog } from './sync.js';

/** Everything Recall holds about a person. Runs as a job, and running it twice is harmless. */
export async function deleteAccount(s: Services, userId: string) {
  await s.storage.deletePrefix(`users/${userId}/`);
  await Promise.all(USER_COLLECTIONS.filter((m) => m !== (JobModel as unknown)).map((m) => m.deleteMany({ userId })));
  await SyncStateModel.deleteOne({ _id: userId });
  await UserModel.deleteOne({ _id: userId });
  await JobModel.deleteMany({ userId });
}

/** Streams the whole account as one JSON document, a piece at a time. */
export async function* exportAccount(userId: string): AsyncGenerator<string> {
  const user = await UserModel.findById(userId).lean();
  yield `{\n"format": "recall-export-1",\n"exportedAt": ${JSON.stringify(new Date().toISOString())},\n"account": ${JSON.stringify({ email: user?.email, createdAt: user?.createdAt })}`;
  const list = async function* (name: string, cursor: AsyncIterable<unknown>, map: (d: never) => unknown) {
    yield `,\n${JSON.stringify(name)}: [`;
    let first = true;
    for await (const d of cursor) { yield `${first ? '\n' : ',\n'}${JSON.stringify(map(d as never))}`; first = false; }
    yield '\n]';
  };
  const strip = ({ seq: _s, clock: _c, ...rest }: Record<string, unknown>) => rest;
  for (const [entity, model] of Object.entries(ENTITY_MODELS)) {
    yield* list(entity, model.find({ userId, deletedAt: { $in: [null] } }).lean().cursor(), (d) => strip(toClient(entity as never, d)));
  }
  yield* list('reviewLog', ReviewLogModel.find({ userId }).sort({ reviewedAt: 1 }).lean().cursor(), (d) => strip(toLog(d) as never));
  yield* list('passage', PassageModel.find({ userId }).sort({ materialId: 1, index: 1 }).lean().cursor(), ({ _id: _i, userId: _u, ...d }: Record<string, unknown>) => d);
  yield* list('image', MediaModel.find({ userId }).lean().cursor(), (d: { _id: string; mime: string; size: number; createdAt: number }) => ({ id: d._id, mime: d.mime, size: d.size, createdAt: d.createdAt }));
  yield '\n}\n';
}
