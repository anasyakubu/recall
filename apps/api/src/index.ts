import { createServices, loadEnv } from '@recall/core';
import express from 'express';
import { createApp } from './create-app.js';

/**
 * Vercel runs this export as a function. Local development starts in local.ts instead.
 * Vercel finds its entry by name and by an import of express: a file called app.ts or server.ts would be chosen before this one.
 */
export default createApp(createServices(loadEnv()), express());
