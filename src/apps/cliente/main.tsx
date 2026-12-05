import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { iniciarAppNativo } from '../appNativo';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { PageTransition } from '../../router/PageTransition';
import { RouteFallback } from '../../router/RouteFallback';
import { lazyNamed } from '../../utils/lazyNamed';
import { installDialogMotion } from '../../utils/transicoes';
import '../../styles/publico.generated.css';

/**
 * App do cliente (pacote de telas do .apk): só o que quem pede usa — lojas, loja, sacola, acompanhamento, termos e
 * contato. Dentro do app Android as telas vêm do próprio .apk e os dados do servidor (ver appNativo). No site, as
 * mesmas telas continuam no pacote principal (index.html).
 */
iniciarAppNativo('cliente', () => ['/', '/pedir', ''].includes(window.location.pathname));
installDialogMotion();

const Marketplace = lazyNamed(() => import('../../pages/Marketplace'), 'Marketplace');
const Storefront = lazyNamed(() => import('../../pages/Storefront'), 'Storefront');
const StorefrontOrderTracking = lazyNamed(() => import('../../pages/Storefront'), 'StorefrontOrderTracking');
const TermsOfUse = lazyNamed(() => import('../../pages/Legal'), 'TermsOfUse');
const PrivacyPolicy = lazyNamed(() => import('../../pages/Legal'), 'PrivacyPolicy');
const Contato = lazyNamed(() => import('../../pages/Contato'), 'Contato');

function AppCliente() {
  return (
    <PageTransition>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/pedir" element={<Marketplace />} />
          <Route path="/pedido/status/:token" element={<StorefrontOrderTracking />} />
          <Route path="/pedido/:slug" element={<Storefront />} />
          <Route path="/termos" element={<TermsOfUse />} />
          <Route path="/privacidade" element={<PrivacyPolicy />} />
          <Route path="/contato" element={<Contato />} />
          <Route path="*" element={<Navigate to="/pedir" replace />} />
        </Routes>
      </Suspense>
    </PageTransition>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AppCliente />
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
