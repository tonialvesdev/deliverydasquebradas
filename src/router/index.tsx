import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeToggle } from '../components/ThemeToggle';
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
const ForgotPassword = lazy(() => import('../pages/PasswordRecovery').then((module) => ({ default: module.ForgotPassword })));
const ResetPassword = lazy(() => import('../pages/PasswordRecovery').then((module) => ({ default: module.ResetPassword })));
const TermsOfUse = lazy(() => import('../pages/Legal').then((module) => ({ default: module.TermsOfUse })));
const PrivacyPolicy = lazy(() => import('../pages/Legal').then((module) => ({ default: module.PrivacyPolicy })));
const CourierPage = lazy(() => import('../pages/CourierPage').then((module) => ({ default: module.CourierPage })));
const Admin = lazy(() => import('../pages/Admin').then((module) => ({ default: module.Admin })));

// Landing e painel já têm o botão de tema no próprio cabeçalho.
const ROUTES_WITH_OWN_THEME_TOGGLE = new Set(['/', '/dashboard']);

export function AppRouter() {
  const { pathname } = useLocation();
  return (
    <PageTransition>
      {!ROUTES_WITH_OWN_THEME_TOGGLE.has(pathname) && <ThemeToggle floating />}
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/pedido/status/:token" element={<StorefrontOrderTracking />} />
          <Route path="/pedido/:slug" element={<Storefront />} />
          <Route path="/entregador/:token" element={<CourierPage />} />
          <Route path="/termos" element={<TermsOfUse />} />
          <Route path="/privacidade" element={<PrivacyPolicy />} />
          <Route path="/esqueci-senha" element={<RedirectIfAuthenticated><ForgotPassword /></RedirectIfAuthenticated>} />
          <Route path="/redefinir-senha/:token" element={<ResetPassword />} />
          <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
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
