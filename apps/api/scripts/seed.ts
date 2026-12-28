/**
 * Fills the local database with one demo account: four decks, nine weeks of reviews, materials, quizzes and drafts.
 * Running it again replaces that account and touches nothing else. It refuses to run in production.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { applyOps, closeDb, connectDb, createServices, deleteAccount, DraftModel, ensureIndexes, getJob, hashPassword, loadEnv, type LocalQueue, materialPrefix, QuizModel, serverInsert, serverPatch, startExtraction, startGeneration, UserModel, uuid } from '@recall/core';
import { handleMessage } from '@recall/core/jobs';
import { applyRating, DEFAULT_SETTINGS, generateSchema, newUnit, unitOrds, type GenerateRequest, type RatingValue, type SyncOp } from '@recall/shared';

const EMAIL = 'demo@example.com', PASSWORD = 'correct horse battery', DAY = 86_400_000;
const env = loadEnv();
if (env.production || env.STORAGE_DRIVER !== 'local') throw new Error('The seed script only runs with local drivers, never in production.');
await connectDb(env.MONGODB_URI, env.MONGODB_DB);
await ensureIndexes();
const s = createServices(env);
const queue = s.queue as LocalQueue;
queue.handler = (m) => handleMessage(s, m);

let state = 7;
/** A fixed sequence, so every run gives the same account. */
const random = () => { state = (state * 1_103_515_245 + 12_345) % 2_147_483_648; return state / 2_147_483_648; };

const old = await UserModel.findOne({ email: EMAIL }).lean();
if (old) await deleteAccount(s, old._id);
const user = uuid(), now = Date.now(), today = Math.floor(now / DAY) * DAY;
await UserModel.create({ _id: user, email: EMAIL, passwordHash: await hashPassword(PASSWORD), verifiedAt: now, createdAt: now - 63 * DAY });
await serverInsert('settings', user, [{ _id: user, ...DEFAULT_SETTINGS, name: 'Demo student', studying: 'First year sciences', onboardedAt: now - 63 * DAY, reminderAt: null }]);

const push = async (ops: SyncOp[]) => { for (let i = 0; i < ops.length; i += 200) { const r = await applyOps(user, ops.slice(i, i + 200)); if (r.rejected.length) throw new Error(r.rejected[0]!.message); } };
const put = (entity: 'course' | 'deck' | 'card' | 'attempt', id: string, patch: Record<string, unknown>, at: number): SyncOp => ({ type: 'patch', opId: uuid(), entity, id, patch, clock: Object.fromEntries(Object.keys(patch).map((k) => [k, at])) });

const course = uuid();
await push([put('course', course, { name: 'Biology 101', color: 'sage', createdAt: now - 62 * DAY }, now - 62 * DAY)]);
const materials: Record<string, string> = {};
for (const [file, title, inCourse] of [['cell-biology.pdf', 'Cell biology', true], ['networks.pptx', 'Computer networks', false], ['french-revolution.docx', 'The French Revolution', false], ['economics-notes.jpg', 'Economics notes', false]] as const) {
  const id = uuid(), key = `${materialPrefix(user, id)}original`, bytes = new Uint8Array(await readFile(resolve(import.meta.dirname, '../../../samples', file)));
  await s.storage.put(key, bytes, '');
  await serverInsert('material', user, [{ _id: id, title, fileName: file, courseId: inCourse ? course : null, kind: null, size: bytes.length, status: 'queued', unitName: 'page', createdAt: now - 60 * DAY, deletedAt: null, key }]);
  await startExtraction(s, user, id); await queue.drain();
  if (file !== 'economics-notes.jpg') await serverPatch('material', user, id, { ocrReviewed: true });
  materials[file] = id;
}
const make = async (input: GenerateRequest) => { const j = await startGeneration(s, user, generateSchema.parse(input)); await queue.drain(); const done = await getJob(user, j.id); if (done.status !== 'done') throw new Error(done.error?.message ?? 'Generation failed'); return done; };

const decks = [
  { title: 'Cell biology', color: 'lilac', file: 'cell-biology.pdf', start: 60 }, { title: 'Networks', color: 'sky', file: 'networks.pptx', start: 41 },
  { title: 'French Revolution', color: 'coral', file: 'french-revolution.docx', start: 30 }, { title: 'Spanish verbs', color: 'sage', file: null, start: 52 },
] as const;
const spanish = [['hablar', 'to speak'], ['comer', 'to eat'], ['vivir', 'to live'], ['tener', 'to have'], ['hacer', 'to do, to make'], ['poder', 'to be able to'], ['decir', 'to say'], ['ir', 'to go'], ['ver', 'to see'], ['dar', 'to give'], ['saber', 'to know a fact'], ['conocer', 'to know a person or place'], ['querer', 'to want, to love'], ['llegar', 'to arrive'], ['pasar', 'to pass, to happen'], ['deber', 'to owe, must'], ['poner', 'to put'], ['parecer', 'to seem'], ['quedar', 'to stay, to be left'], ['creer', 'to believe'], ['llevar', 'to carry, to wear'], ['dejar', 'to leave, to let'], ['seguir', 'to follow, to continue'], ['encontrar', 'to find'], ['llamar', 'to call'], ['venir', 'to come'], ['pensar', 'to think'], ['salir', 'to go out'], ['volver', 'to return'], ['tomar', 'to take, to drink'], ['escribir', 'to write'], ['perder', 'to lose'], ['aprender', 'to learn'], ['olvidar', 'to forget'], ['recordar', 'to remember'], ['correr', 'to run']];
const extra: Record<string, [string, string][]> = {
  'Cell biology': [['What does the nucleus hold?', 'The cell’s **DNA**, which controls what the cell does'], ['What do ribosomes make?', 'Proteins'], ['Write the word equation for respiration', 'glucose + oxygen → carbon dioxide + water'], ['Magnification formula', '$\\text{magnification} = \\dfrac{\\text{image size}}{\\text{actual size}}$'], ['What does a vacuole store?', 'Cell sap'], ['Which cells have a cell wall?', 'Plant, fungal and bacterial cells']],
  Networks: [['Which port does HTTPS use?', '`443`'], ['What does DNS do?', 'It turns a name such as `example.com` into an IP address'], ['Name the four layers of TCP/IP', '- Link\n- Internet\n- Transport\n- Application']],
};

const cards: { id: string; ords: number[]; start: number; skill: number }[] = [];
for (const d of decks) {
  const id = uuid(), at = now - d.start * DAY, ops: SyncOp[] = [put('deck', id, { title: d.title, color: d.color, courseId: d.title === 'Cell biology' ? course : null, createdAt: at }, at)];
  const add = (patch: { type: 'basic' | 'reversed' | 'cloze'; front: string; back: string }, i: number, more = {}) => {
    const card = uuid(); ops.push(put('card', card, { deckId: id, ...patch, ...more, createdAt: at + i }, at));
    cards.push({ id: card, ords: unitOrds(patch), start: d.start - Math.floor(i / 5), skill: 0.8 + random() * 0.18 });
  };
  if (d.file) {
    const job = await make({ kind: 'cards', materials: [{ materialId: materials[d.file]! }], count: 30 });
    const drafts = await DraftModel.find({ jobId: job.id }).sort({ createdAt: 1 }).lean();
    drafts.forEach((x, i) => add({ type: x.type, front: x.front, back: x.back }, i, { source: x.source }));
    for (const x of drafts) await serverPatch('draft', user, x._id, { status: 'accepted' });
    (extra[d.title] ?? []).forEach(([front, back], i) => add({ type: 'basic', front, back }, drafts.length + i));
  } else spanish.forEach(([front, back], i) => add({ type: i % 6 ? 'basic' : 'reversed', front: front!, back: back! }, i, { tags: ['verbs'] }));
  await push(ops);
}

// Nine weeks of study, day by day, with a few days off and none in the last eleven.
const logs: SyncOp[] = [], units = cards.flatMap((c) => c.ords.map((ord) => ({ c, u: newUnit(ord, now - c.start * DAY) })));
for (let ago = 62; ago >= 1; ago--) {
  if (ago > 11 && random() < 0.16) continue;
  let clock = today - ago * DAY + (16 + random() * 3) * 3_600_000;
  for (const x of units) {
    if (x.c.start < ago || x.u.due > clock) continue;
    for (let tries = 0; tries < 4 && x.u.due <= clock + 20 * 60_000; tries++) {
      const roll = random(), rating: RatingValue = roll > x.c.skill ? 1 : roll > x.c.skill - 0.12 ? 2 : roll < 0.14 ? 4 : 3, durationMs = Math.round(3000 + random() * 9000);
      clock += durationMs; x.u = applyRating(x.u, rating, Math.round(clock), DEFAULT_SETTINGS.retention);
      logs.push({ type: 'log', opId: uuid(), log: { kind: 'rating', id: uuid(), cardId: x.c.id, ord: x.u.ord, rating, durationMs, retention: DEFAULT_SETTINGS.retention, reviewedAt: Math.round(clock), deviceId: 'seed' } });
    }
  }
}
await push(logs);

await make({ kind: 'summary', materials: [{ materialId: materials['cell-biology.pdf']! }] });
await make({ kind: 'terms', materials: [{ materialId: materials['cell-biology.pdf']! }] });
for (const [n, file] of (['cell-biology.pdf', 'networks.pptx', 'french-revolution.docx'] as const).entries()) {
  const quiz = (await QuizModel.findById((await make({ kind: 'quiz', materials: [{ materialId: materials[file]! }], count: 6 })).result!.quizId).lean())!;
  for (let k = 0; k < (n === 0 ? 3 : 1); k++) {
    const at = now - (14 - n * 4 - k * 3) * DAY, answers = Object.fromEntries(quiz.questions.map((q, i) => { const correct = i > 2 - k - n; return [q.id, { value: correct ? q.answer : (q.options.find((o) => o !== q.answer) ?? 'not sure'), correct, overridden: false }]; }));
    await push([put('attempt', uuid(), { quizId: quiz._id, answers, position: quiz.questions.length, elapsedMs: 95_000 + k * 9000, startedAt: at, completedAt: at + 95_000, score: Object.values(answers).filter((a) => a.correct).length, total: quiz.questions.length }, at)]);
  }
}
await serverPatch('material', user, materials['economics-notes.jpg']!, { ocrReviewed: true });
await make({ kind: 'cards', materials: [{ materialId: materials['economics-notes.jpg']! }], count: 5 });

console.log(`\nDemo account ready.\n  Email     ${EMAIL}\n  Password  ${PASSWORD}\n  ${cards.length} cards, ${logs.length} reviews\n`);
await closeDb();
process.exit(0);
