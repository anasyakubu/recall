import metrics from './metrics.config';

export default { ...metrics, testMatch: 'states.spec.ts', workers: 3 };
