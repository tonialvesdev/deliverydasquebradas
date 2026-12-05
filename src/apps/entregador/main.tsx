import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AvisoDeAtualizacao } from './Atualizacao';
import { AvisoAtualizacao } from '../../components/AvisoAtualizacao';
import './entregador.css';

/**
 * App do entregador da rede (/entregador). Pacote próprio, separado do sistema da loja e da Central: não carrega
 * nada do gestor, e o gestor não carrega nada daqui.
 */
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename="/entregador">
      <App />
      <AvisoDeAtualizacao />
      {/* Versão nova do .apk (só dentro do app Android). */}
      <AvisoAtualizacao app="entregador" />
    </BrowserRouter>
  </React.StrictMode>
);
