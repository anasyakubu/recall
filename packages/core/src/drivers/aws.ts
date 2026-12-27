import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';
import type { Env } from '../env.js';

/** On Vercel, short-lived credentials come from OIDC. Everywhere else the standard AWS credential chain applies. */
export function awsConfig(env: Env) {
  return { region: env.AWS_REGION, ...(process.env.VERCEL && env.AWS_ROLE_ARN ? { credentials: awsCredentialsProvider({ roleArn: env.AWS_ROLE_ARN }) } : {}) };
}
