import { QueryClientProvider } from '@tanstack/react-query';
import { LazyMotion, MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from './app/router';
import { queries } from './data/queries';
import { registerPwa } from './lib/pwa';
import './lib/theme';
import './styles.css';
import { Toasts } from './ui/toast';

const features = () => import('./lib/motion').then((m) => m.default);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <LazyMotion features={features} strict>
        <MotionConfig reducedMotion="user"><RouterProvider router={router} /><Toasts /></MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  </StrictMode>,
);
void registerPwa();
