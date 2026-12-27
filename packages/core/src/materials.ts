import { type Material } from '@recall/shared';
import type { Model } from 'mongoose';
import { ArtifactModel, CardModel, DraftModel, JobModel, JobSectionModel, MaterialModel, PassageModel, QuizModel } from './models.js';
import { findMaterial } from './jobs-api.js';
import type { Services } from './services.js';
import { mutate } from './store.js';
import { toClient } from './sync.js';

export const materialPrefix = (userId: string, id: string) => `users/${userId}/materials/${id}/`;
export const mediaKey = (userId: string, id: string) => `users/${userId}/media/${id}`;
export const viewMaterial = (m: object) => toClient('material', m as never) as unknown as Material;

/**
 * Removes the file and its text everywhere. Storage goes first, so a failure leaves something that can be retried.
 * "delete" also removes what was made only from this material: unreviewed cards, cards in decks, quizzes, summaries, terms and answers.
 */
export async function deleteMaterial(s: Services, userId: string, id: string, generated: 'keep' | 'delete') {
  await findMaterial(userId, id);
  await s.storage.deletePrefix(materialPrefix(userId, id));
  const jobs = await JobModel.find({ userId, materialIds: id }, { _id: 1 }).lean();
  await Promise.all([PassageModel.deleteMany({ userId, materialId: id }), JobSectionModel.deleteMany({ userId, jobId: { $in: jobs.map((j) => j._id) } })]);
  const now = Date.now();
  await mutate(userId, async (tx) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- four models with different documents
    const bury = async (model: Model<any>, filter: object) => {
      const docs = await model.find({ userId, deletedAt: null, ...filter }, { _id: 1 }).lean() as { _id: string }[];
      const ops = [];
      for (const d of docs) ops.push({ updateOne: { filter: { _id: d._id, userId }, update: { $set: { deletedAt: now, 'clock.deletedAt': now, seq: await tx.seq() } } } });
      if (ops.length) await model.bulkWrite(ops);
    };
    if (generated === 'delete') {
      await bury(CardModel, { 'source.materialId': id });
      for (const m of [DraftModel, QuizModel, ArtifactModel]) await bury(m, { materialIds: [id] });
    }
    await MaterialModel.updateOne({ _id: id, userId }, { $set: { deletedAt: now, key: null, sha256: null, fileName: '', topics: [], error: null, progress: null, seq: await tx.seq() } });
  });
  await JobModel.deleteMany({ userId, materialIds: id, type: 'extract' });
}
