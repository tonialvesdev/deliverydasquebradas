import { useEffect, useState } from 'react';
import { noAppNativo, SERVIDOR } from '../apps/appNativo';
import './aviso-atualizacao.css';

/**
 * "Tem uma versão nova do app": dentro dos apps Android (Capacitor), compara a versão instalada com a publicada em
 * /downloads/<app>/versao.json (gerada pelo npm run apk:<app>). Atualização comum: aviso que dá para deixar para depois
 * (volta no dia seguinte). Abaixo do "minimo" (publicada com --obrigatoria): tela que bloqueia o app até atualizar.
 *
 * Os apps antigos (cliente até 1.0.2, entregador até 1.4.1) não sabem informar a versão nem baixar arquivos: para eles
 * o aviso mostra o endereço para copiar e abrir no navegador do celular.
 */

type AppDdq = 'cliente' | 'entregador';
type Publicada = { versao: string; codigo: number; minimo?: number };
type Aviso = { publicada: Publicada; obrigatoria: boolean; appAntigo: boolean };

interface CapacitorNoApp {
  isNativePlatform?: () => boolean;
  Plugins?: { App?: { getInfo?: () => Promise<{ version: string; build: string }> } };
}

const ARQUIVO: Record<AppDdq, string> = {
  cliente: '/downloads/cliente/cliente-ddq.apk',
  entregador: '/downloads/entregador/entregador-ddq.apk'
};
const DEPOIS_MS = 24 * 60 * 60 * 1000;
const chaveDepois = (app: AppDdq) => `ddq-atualizar-depois:${app}`;

async function versaoInstalada(capacitor: CapacitorNoApp) {
  const info = await capacitor.Plugins?.App?.getInfo?.().catch(() => undefined);
  const codigo = Number(info?.build);
  return Number.isFinite(codigo) && codigo > 0 ? codigo : null;
}

export function AvisoAtualizacao({ app }: { app: AppDdq }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const capacitor = (window as Window & { Capacitor?: CapacitorNoApp }).Capacitor;
    if (!capacitor?.isNativePlatform?.()) return;
    let ativo = true;
    (async () => {
      const resposta = await fetch(`/downloads/${app}/versao.json`, { cache: 'no-store' }).catch(() => null);
      if (!resposta?.ok) return;
      const publicada = (await resposta.json().catch(() => null)) as Publicada | null;
      if (!publicada || !Number.isFinite(publicada.codigo)) return;
      const instalada = await versaoInstalada(capacitor);
      // Sem o plugin de versão, é um app de antes do aviso: está desatualizado com certeza.
      const codigoInstalado = instalada ?? 0;
      if (codigoInstalado >= publicada.codigo) return;
      const obrigatoria = codigoInstalado < (publicada.minimo ?? 0);
      if (!obrigatoria) {
        try {
          const adiado = JSON.parse(window.localStorage.getItem(chaveDepois(app)) || 'null') as {
            codigo: number;
            em: number;
          } | null;
          if (adiado && adiado.codigo === publicada.codigo && Date.now() - adiado.em < DEPOIS_MS) return;
        } catch {
          /* sem armazenamento: mostra o aviso */
        }
      }
      if (ativo) setAviso({ publicada, obrigatoria, appAntigo: instalada === null });
    })();
    return () => {
      ativo = false;
    };
  }, [app]);

  if (!aviso) return null;
  const endereco = `${noAppNativo ? SERVIDOR : window.location.origin}${ARQUIVO[app]}`;
  const deixarParaDepois = () => {
    try {
      window.localStorage.setItem(chaveDepois(app), JSON.stringify({ codigo: aviso.publicada.codigo, em: Date.now() }));
    } catch {
      /* sem armazenamento: só fecha agora */
    }
    setAviso(null);
  };
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(endereco);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <div
      className={`aa${aviso.obrigatoria ? ' is-obrigatoria' : ''}`}
      role={aviso.obrigatoria ? 'alertdialog' : 'dialog'}
      aria-modal={aviso.obrigatoria || undefined}
      aria-labelledby="aa-titulo"
    >
      <div className="aa-caixa">
        <img src={app === 'cliente' ? '/cliente-192.png?v=2' : '/entregador-192.png'} alt="" width={56} height={56} />
        <div className="aa-texto">
          <strong id="aa-titulo">
            {aviso.obrigatoria ? 'Atualize o app para continuar' : 'Tem uma versão nova do app'}
          </strong>
          <p>
            Versão {aviso.publicada.versao}.{' '}
            {aviso.obrigatoria
              ? 'Esta atualização é necessária para o app continuar funcionando.'
              : 'Atualize para ter as últimas melhorias. Você não perde nada.'}
          </p>
        </div>
        {aviso.appAntigo ? (
          <div className="aa-antigo">
            <p>
              Desta vez, abra o <b>navegador do celular</b> (Chrome), cole o endereço abaixo, baixe e instale por cima.
              Nas próximas, é só tocar em Atualizar.
            </p>
            <code>{endereco}</code>
            <button type="button" className="aa-principal" onClick={() => void copiar()}>
              {copiado ? 'Endereço copiado' : 'Copiar o endereço'}
            </button>
          </div>
        ) : (
          <a className="aa-principal" href={ARQUIVO[app]} download>
            Atualizar
          </a>
        )}
        {!aviso.obrigatoria && (
          <button type="button" className="aa-depois" onClick={deixarParaDepois}>
            Agora não
          </button>
        )}
      </div>
    </div>
  );
}
