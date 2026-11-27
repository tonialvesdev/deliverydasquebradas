import { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeToggle } from '../components/ThemeToggle';
import { lazyNamed } from '../utils/lazyNamed';
import { RedirectIfAuthenticated, RequireAuth } from './RequireAuth';
import { PageTransition } from './PageTransition';
import { RouteFallback } from './RouteFallback';

// Cada tela vira um pedaço separado: quem só visita a landing não baixa o
// dashboard, o onboarding nem a tela de planos.
const Landing = lazyNamed(() => import('../pages/Landing'), 'Landing');
const Download = lazyNamed(() => import('../pages/Download'), 'Download');
const Auth = lazyNamed(() => import('../pages/Auth'), 'Auth');
const Onboarding = lazyNamed(() => import('../pages/Onboarding'), 'Onboarding');
const Processing = lazyNamed(() => import('../pages/Processing'), 'Processing');
const Dashboard = lazyNamed(() => import('../pages/Dashboard'), 'Dashboard');
const Plans = lazyNamed(() => import('../pages/Plans'), 'Plans');
const Storefront = lazyNamed(() => import('../pages/Storefront'), 'Storefront');
const StorefrontOrderTracking = lazyNamed(() => import('../pages/Storefront'), 'StorefrontOrderTracking');
const ForgotPassword = lazyNamed(() => import('../pages/PasswordRecovery'), 'ForgotPassword');
const ResetPassword = lazyNamed(() => import('../pages/PasswordRecovery'), 'ResetPassword');
const ConfirmEmail = lazyNamed(() => import('../pages/PasswordRecovery'), 'ConfirmEmail');
const TermsOfUse = lazyNamed(() => import('../pages/Legal'), 'TermsOfUse');
const PrivacyPolicy = lazyNamed(() => import('../pages/Legal'), 'PrivacyPolicy');
const CourierPage = lazyNamed(() => import('../pages/CourierPage'), 'CourierPage');
const Admin = lazyNamed(() => import('../pages/Admin'), 'Admin');
const PainelWhatsApp = lazyNamed(() => import('../pages/PainelWhatsApp'), 'PainelWhatsApp');

// Landing, download e painel já têm o botão de tema no próprio cabeçalho.
const ROUTES_WITH_OWN_THEME_TOGGLE = new Set(['/', '/download', '/dashboard', '/painel-whatsapp']);
/** Cardápio digital: o botão de tema fica no rodapé (flutuando, ele cobria os botões "Escolher" no celular). */
const isStorefrontMenu = (pathname: string) =>
  pathname.startsWith('/pedido/') && !pathname.startsWith('/pedido/status/');

/** Telas que esperam a abertura (index.html) até ficarem prontas: o painel e o login avisam sozinhos. */
const TELAS_COM_ABERTURA = /^\/(dashboard|login)(\/|$)/;

export function AppRouter() {
  const { pathname } = useLocation();
  // Foi para outra página (equipe MaisPedidos no /admin, cadastro, planos): a abertura sai na hora, sem esperar.
  useEffect(() => {
    if (!TELAS_COM_ABERTURA.test(pathname)) window.maispedidoAbertura?.pronto();
  }, [pathname]);
  return (
    <PageTransition>
      {!ROUTES_WITH_OWN_THEME_TOGGLE.has(pathname) && !isStorefrontMenu(pathname) && <ThemeToggle floating />}
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/download" element={<Download />} />
          <Route path="/pedido/status/:token" element={<StorefrontOrderTracking />} />
          <Route path="/pedido/:slug" element={<Storefront />} />
          <Route path="/entregador/:token" element={<CourierPage />} />
          <Route path="/termos" element={<TermsOfUse />} />
          <Route path="/privacidade" element={<PrivacyPolicy />} />
          <Route
            path="/esqueci-senha"
            element={
              <RedirectIfAuthenticated>
                <ForgotPassword />
              </RedirectIfAuthenticated>
            }
          />
          <Route path="/redefinir-senha/:token" element={<ResetPassword />} />
          <Route path="/confirmar-email/:token" element={<ConfirmEmail />} />
          {/* Painel ao lado do WhatsApp no app desktop (robô e PDV compacto). */}
          <Route
            path="/painel-whatsapp"
            element={
              <RequireAuth>
                <PainelWhatsApp />
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <Admin />
              </RequireAuth>
            }
          />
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
