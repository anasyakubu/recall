import type { ComponentType } from 'react';
import { createBrowserRouter, redirect } from 'react-router';
import { useSession } from '../lib/session';
import { Broken, Root } from './root';

const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({ Component: (await load()).default });
const signedOutOnly = () => (useSession.getState().user && !useSession.getState().ended ? redirect('/today') : null);

export const router = createBrowserRouter([{
  Component: Root, ErrorBoundary: Broken, HydrateFallback: () => null,
  children: [
    { index: true, loader: signedOutOnly, lazy: page(() => import('../screens/landing/landing')) },
    { path: 'sign-up', loader: signedOutOnly, lazy: page(() => import('../screens/auth/sign-up')) },
    { path: 'sign-in', loader: signedOutOnly, lazy: page(() => import('../screens/auth/sign-in')) },
    { path: 'verify-email', lazy: page(() => import('../screens/auth/verify')) },
    { path: 'reset-password', lazy: page(() => import('../screens/auth/reset')) },
    { path: 'unsubscribe', lazy: page(() => import('../screens/auth/unsubscribe')) },
    { path: 'privacy', lazy: page(() => import('../screens/privacy')) },
    {
      lazy: async () => ({ Component: (await import('./shell')).AppShell }),
      loader: ({ request }) => { const s = useSession.getState(), u = new URL(request.url); return s.user && !s.ended ? null : redirect(`/sign-in?next=${encodeURIComponent(u.pathname + u.search)}`); },
      children: [{ ErrorBoundary: Broken, children: [
        { path: 'welcome', handle: { bare: true }, lazy: page(() => import('../screens/onboarding')) },
        { path: 'today', lazy: page(() => import('../screens/today')) },
        { path: 'materials', lazy: page(() => import('../screens/materials/library')) },
        { path: 'materials/add', lazy: page(() => import('../screens/materials/add')) },
        { path: 'materials/:id', lazy: page(() => import('../screens/materials/detail')) },
        { path: 'generate', lazy: page(() => import('../screens/generate')) },
        { path: 'drafts', lazy: page(() => import('../screens/drafts')) },
        { path: 'decks', lazy: page(() => import('../screens/decks/list')) },
        { path: 'decks/:id', lazy: page(() => import('../screens/decks/detail')) },
        { path: 'decks/:deckId/import', lazy: page(() => import('../screens/decks/import')) },
        { path: 'decks/:deckId/cards/:id', lazy: page(() => import('../screens/decks/editor')) },
        { path: 'review', handle: { bare: true }, lazy: page(() => import('../screens/review/session')) },
        { path: 'quizzes', lazy: page(() => import('../screens/quizzes/list')) },
        { path: 'quizzes/new', lazy: page(() => import('../screens/quizzes/builder')) },
        { path: 'quizzes/:id', handle: { bare: true }, lazy: page(() => import('../screens/quizzes/runner')) },
        { path: 'results/:id', lazy: page(() => import('../screens/quizzes/results')) },
        { path: 'statistics', lazy: page(() => import('../screens/statistics')) },
        { path: 'settings/:section?', lazy: page(() => import('../screens/settings')) },
      ] }],
    },
    { path: '*', lazy: page(() => import('../screens/not-found')) },
  ],
}]);
