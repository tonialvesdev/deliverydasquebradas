import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Landing } from '../pages/Landing';
import { RedirectIfAuthenticated, RequireAuth } from './RequireAuth';
import { PageTransition } from './PageTransition';
import { RouteFallback } from './RouteFallback';

// Cada tela vira um pedaço separado: quem só visita a landing não baixa o
// dashboard, o onboarding nem a tela de planos.
const Auth = lazy(() => import('../pages/Auth').then((module) => ({ default: module.Auth })));
const Onboarding = lazy(() => import('../pages/Onboarding').then((module) => ({ default: module.Onboarding })));
const Processing = lazy(() => import('../pages/Processing').then((module) => ({ default: module.Processing })));
const Dashboard = lazy(() => import('../pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const Plans = lazy(() => import('../pages/Plans').then((module) => ({ default: module.Plans })));
const Storefront = lazy(() => import('../pages/Storefront').then((module) => ({ default: module.Storefront })));
const StorefrontOrderTracking = lazy(() => import('../pages/Storefront').then((module) => ({ default: module.StorefrontOrderTracking })));

export function AppRouter() {
  return (
    <PageTransition>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/pedido/status/:token" element={<StorefrontOrderTracking />} />
          <Route path="/pedido/:slug" element={<Storefront />} />
          <Route
            path="/cadastro"
            element={
              <RedirectIfAuthenticated>
                <Auth mode="register" />
              </RedirectIfAuthenticated>
            }
          />
          <Route
            path="/login"
            element={
              <RedirectIfAuthenticated>
                <Auth mode="login" />
              </RedirectIfAuthenticated>
            }
          />
          <Route
            path="/onboarding"
            element={
              <RequireAuth>
                <Onboarding />
              </RequireAuth>
            }
          />
          <Route
            path="/processando"
            element={
              <RequireAuth>
                <Processing />
              </RequireAuth>
            }
          />
          <Route
            path="/dashboard"
            element={
              <RequireAuth>
                <Dashboard />
              </RequireAuth>
            }
          />
          <Route
            path="/planos"
            element={
              <RequireAuth>
                <Plans />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </PageTransition>
  );
}
