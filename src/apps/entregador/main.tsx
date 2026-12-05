import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { iniciarAppNativo, noAppNativo } from '../appNativo';
import { App } from './App';
import { AvisoDeAtualizacao } from './Atualizacao';
import { AvisoAtualizacao } from '../../components/AvisoAtualizacao';
import './entregador.css';

/**
 * App do entregador da rede (/entregador). Pacote próprio, separado do sistema da loja e da Central: não carrega
 * nada do gestor, e o gestor não carrega nada daqui.
 *
 * Dentro do app Android as telas vêm do próprio .apk (na raiz "/"): os dados continuam no servidor (ver appNativo).
 */
iniciarAppNativo('entregador', () => ['/', ''].includes(window.location.pathname));

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={noAppNativo ? '/' : '/entregador'}>
      <App />
      {/* No site, avisa quando há telas novas para recarregar; no app, as telas novas chegam sozinhas. */}
      {!noAppNativo && <AvisoDeAtualizacao />}
      {/* Versão nova do .apk (só dentro do app Android). */}
      <AvisoAtualizacao app="entregador" />
    </BrowserRouter>
  </React.StrictMode>
);
