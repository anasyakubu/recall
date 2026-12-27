/** Everything only a worker needs. Kept apart so that the API does not load file parsers. */
export { handleMessage, type WorkerContext } from './runner.js';
export { detectType } from './extract/detect.js';
