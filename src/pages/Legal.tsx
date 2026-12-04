import type { ReactNode } from 'react';
import { AVISO_DO_PREDIO } from '../config/entregaNaPorta';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { contatoSuporte, EMPRESA, identificacaoEmpresa } from '../config/empresa';

const versao = () => new Date(`${EMPRESA.versaoDocumentos}T12:00:00`).toLocaleDateString('pt-BR');

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="legal-page">
      <header>
        <Link to="/">
          <Logo />
        </Link>
      </header>
      <article>
        <p className="eyebrow">{EMPRESA.marca}</p>
        <h1>{title}</h1>
        <p className="legal-version">Versão de {versao()}</p>
        {children}
        <nav className="legal-links">
          <Link to="/termos">Termos de uso</Link>
          <Link to="/privacidade">Política de privacidade</Link>
          <Link to="/">Página inicial</Link>
        </nav>
      </article>
    </main>
  );
}

export function TermsOfUse() {
  return (
    <LegalPage title="Termos de uso">
      <p>
        Estes termos regulam o uso do {EMPRESA.marca} (o “Sistema”), oferecido por {identificacaoEmpresa()} (a
        “Empresa”), por estabelecimentos que vendem comida e outros produtos por delivery, retirada ou consumo no local
        (o “Cliente”). Ao criar uma conta ou usar o Sistema, o Cliente concorda com estes termos e com a{' '}
        <Link to="/privacidade">Política de privacidade</Link>.
      </p>

      <h2>1. O que o Sistema faz</h2>
      <p>
        O Sistema reúne ferramentas para a operação do estabelecimento: cardápio digital, ponto de venda (PDV), tela da
        cozinha, controle de entregadores, cupons, avaliações de clientes, relatórios, cópias de segurança e integrações
        opcionais (como WhatsApp e Meta). Áreas marcadas como “Em breve” ainda não estão disponíveis e não fazem parte
        do serviço contratado até serem lançadas.
      </p>
      <p>
        O Sistema <strong>não processa pagamentos online</strong> dos pedidos: o recebimento dos valores dos clientes
        finais continua sob responsabilidade do Cliente. A emissão de NFC-e é opcional e feita por um emissor terceiro
        (Focus NFe), com conta, certificado digital e CSC do próprio Cliente. As informações fiscais (CNPJ, NCM, CFOP,
        regime tributário) são definidas pelo Cliente e seu contador, que respondem por elas perante o fisco.
      </p>

      <h2>2. Conta e acesso</h2>
      <p>
        O Cliente é responsável pelas informações cadastradas, por manter a senha em sigilo e por todas as ações feitas
        com seu acesso. Ao perceber uso indevido, deve trocar a senha imediatamente e avisar o suporte. A Empresa pode
        suspender contas usadas para fraude, abuso ou atividades ilegais.
      </p>

      <h2>3. Planos, pagamento e cancelamento</h2>
      <p>
        Os planos, valores e formas de pagamento são os informados na contratação. A falta de pagamento pode levar à
        suspensão do acesso aos recursos pagos. O Cliente pode cancelar quando quiser; o acesso pago continua até o fim
        do período já pago, salvo outro acordo por escrito. Antes de encerrar a conta, o Cliente pode baixar uma cópia
        dos seus dados pelo próprio Sistema ou pedi-la ao suporte.
      </p>

      <h2>4. Responsabilidades do Cliente</h2>
      <ul>
        <li>
          Usar o Sistema conforme a lei, inclusive a legislação de defesa do consumidor, sanitária, fiscal e a Lei Geral
          de Proteção de Dados (LGPD).
        </li>
        <li>
          Conferir preços, taxas, cupons, áreas de entrega e informações do cardápio publicadas aos seus clientes.
        </li>
        <li>
          Tratar os dados dos seus clientes apenas para atender os pedidos e para as finalidades que informar a eles.
        </li>
        <li>
          Manter cópias de segurança: o Sistema faz cópias automáticas, mas recomendamos guardar também uma cópia fora
          do computador ou servidor (ex.: a pasta extra de cópias).
        </li>
      </ul>

      <h2>5. Disponibilidade e suporte</h2>
      <p>
        A Empresa se esforça para manter o Sistema funcionando continuamente, mas não garante funcionamento sem
        interrupções: podem ocorrer manutenções, falhas de internet, de servidores ou de serviços de terceiros (como
        mapas, WhatsApp e envio de e-mail). Para suporte, fale com {contatoSuporte()}.
      </p>

      <h2>6. Limitação de responsabilidade</h2>
      <p>
        Na medida permitida pela lei, a Empresa não responde por lucros cessantes, perda de vendas ou danos indiretos
        decorrentes de indisponibilidade, de informações cadastradas incorretamente pelo Cliente ou de falhas de
        serviços de terceiros. A responsabilidade total da Empresa fica limitada ao valor pago pelo Cliente nos 12 meses
        anteriores ao fato.
      </p>

      <h2>7. Pedidos pelo app e entrega pela rede de entregadores</h2>
      <p>
        Estas regras valem para quem pede pelo app do Delivery das Quebradas e para as entregas feitas pela rede de
        entregadores da plataforma:
      </p>
      <ul>
        <li>
          <strong>Prédios e apartamentos:</strong> {AVISO_DO_PREDIO} A entrega é feita na portaria ou no portão.
        </li>
        <li>
          <strong>Cliente que não atende:</strong> o entregador espera 10 minutos no endereço, com aviso no
          acompanhamento do pedido, e registra uma foto do local com a localização. O pedido volta para a loja.
        </li>
        <li>
          <strong>Pedido recusado na porta:</strong> o entregador registra a foto do local e o pedido volta para a loja.
        </li>
        <li>
          <strong>Reembolso:</strong> com as provas da entrega (horário, foto e localização no endereço), o pedido não
          recebido por ausência ou recusa não é reembolsado. O cliente pode contestar com um atendente pelo
          acompanhamento do pedido. Sem provas, o Delivery das Quebradas reembolsa; por erro do entregador, reembolsa e
          o valor vira débito do entregador.
        </li>
        <li>
          <strong>Recusas repetidas:</strong> na segunda recusa ou ausência em 60 dias, o cliente recebe um aviso; a
          partir da terceira, a entrega só sai com o pagamento antecipado.
        </li>
        <li>
          <strong>Código de entrega:</strong> pedidos pagos pelo app e pedidos de R$ 100 ou mais pedem um código de 4
          números, mostrado no acompanhamento, que o cliente informa ao entregador.
        </li>
        <li>
          <strong>Avaliações:</strong> o cliente e a loja podem avaliar o entregador depois da entrega.
        </li>
      </ul>

      <h2>8. Propriedade intelectual</h2>
      <p>
        O Sistema, sua marca e seu código pertencem à Empresa. O Cliente recebe uma licença de uso não exclusiva e
        intransferível enquanto durar a contratação. Os dados cadastrados pelo Cliente (cardápio, pedidos, clientes)
        continuam sendo do Cliente.
      </p>

      <h2>9. Alterações destes termos</h2>
      <p>
        Estes termos podem ser atualizados. Mudanças importantes serão avisadas com antecedência pelo Sistema ou pelos
        contatos cadastrados. Continuar usando o Sistema depois da mudança significa concordar com a nova versão.
      </p>

      <h2>10. Foro</h2>
      <p>
        Fica eleito o foro da comarca {EMPRESA.cidade ? `de ${EMPRESA.cidade}` : 'da sede da Empresa'} para resolver
        questões sobre estes termos, salvo quando a lei garantir outro foro ao Cliente.
      </p>
    </LegalPage>
  );
}

export function PrivacyPolicy() {
  return (
    <LegalPage title="Política de privacidade">
      <p>
        Esta política explica como o {EMPRESA.marca}, oferecido por {identificacaoEmpresa()}, trata dados pessoais,
        conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD).
      </p>

      <h2>1. Quem é responsável pelos dados</h2>
      <ul>
        <li>
          <strong>Dados da conta do estabelecimento</strong> (nome, e-mail, dados do negócio): a Empresa é a{' '}
          <em>controladora</em>.
        </li>
        <li>
          <strong>Dados dos clientes do estabelecimento</strong> (quem faz pedidos pelo cardápio digital, PDV ou
          WhatsApp): o estabelecimento é o <em>controlador</em> e a Empresa atua como <em>operadora</em>, tratando esses
          dados só para fazer o Sistema funcionar, conforme as instruções do estabelecimento.
        </li>
      </ul>

      <h2>2. Quais dados tratamos e para quê</h2>
      <ul>
        <li>
          <strong>Conta:</strong> nome, e-mail, senha (guardada de forma criptografada, que nem a Empresa consegue ler)
          e foto opcional — para dar acesso ao Sistema.
        </li>
        <li>
          <strong>Estabelecimento:</strong> nome, cidade, canais de venda, cardápio e configurações — para montar o
          cardápio digital, o PDV e os relatórios.
        </li>
        <li>
          <strong>Clientes do estabelecimento:</strong> nome, telefone (WhatsApp), endereço de entrega, itens pedidos,
          forma de pagamento escolhida, cupom usado e avaliação do pedido — para receber, preparar, entregar e
          acompanhar os pedidos. Quando o pagamento em Pix exige, também o CPF, informado no cardápio ou na conversa do
          WhatsApp.
        </li>
        <li>
          <strong>Conta de quem pede pelo app:</strong> nome, e-mail, celular e senha (criptografada) ou a confirmação
          do e-mail pelo Google — para entrar no app, preencher os pedidos e a loja e o entregador falarem com você. A
          localização do aparelho só é lida quando você toca em &quot;Usar minha localização&quot;, para achar o
          endereço e as lojas que entregam nele. Você pode excluir a conta a qualquer momento em &quot;Minha
          conta&quot;.
        </li>
        <li>
          <strong>Entregadores:</strong> nome, telefone e veículo, cadastrados pelo estabelecimento — para organizar as
          entregas e o relatório de pagamentos.
        </li>
        <li>
          <strong>Dados técnicos:</strong> endereço IP e registros de acesso — para segurança (por exemplo, bloquear
          tentativas repetidas de senha) e para corrigir falhas.
        </li>
      </ul>
      <p>
        As bases legais são a execução do contrato com o estabelecimento, o atendimento do pedido feito pelo cliente
        final, o cumprimento de obrigações legais e o legítimo interesse em manter o Sistema seguro.
      </p>

      <h2>3. Com quem os dados são compartilhados</h2>
      <p>Não vendemos dados pessoais. Alguns serviços de terceiros são usados para o Sistema funcionar:</p>
      <ul>
        <li>
          <strong>Mapas (OpenStreetMap / Nominatim):</strong> recebe o endereço de entrega, sem nome nem telefone, para
          calcular a taxa de entrega.
        </li>
        <li>
          <strong>Consulta de CEP (BrasilAPI):</strong> recebe apenas o CEP digitado, para preencher o endereço.
        </li>
        <li>
          <strong>Envio de e-mail</strong>, quando configurado: recebe o e-mail do usuário para enviar o link de
          redefinição de senha.
        </li>
        <li>
          <strong>WhatsApp e Meta</strong>, só se o estabelecimento ativar essas integrações: as mensagens e eventos
          seguem as políticas da Meta.
        </li>
        <li>
          <strong>Inteligência artificial</strong>, só nos recursos de IA que o estabelecimento usar:
          <ul>
            <li>
              <strong>Anthropic (Claude)</strong>: recebe as mensagens do WhatsApp quando o Atendente de IA está ligado
              (incluindo o nome e o texto do cliente), o cardápio enviado na importação com IA e as perguntas feitas aos
              agentes da Equipe de IA, com dados da loja.
            </li>
            <li>
              <strong>OpenAI, Google (Gemini) e DeepSeek</strong>: recebem as perguntas feitas aos agentes da Equipe de
              IA e números agregados da loja (cardápio, faturamento, quantidade de pedidos), <em>sem</em> nome, telefone
              ou endereço de clientes.
            </li>
            <li>
              <strong>OpenAI e Black Forest Labs (FLUX)</strong>: recebem só a descrição da imagem pedida ao agente de
              criativos.
            </li>
          </ul>
          Esses serviços ficam fora do Brasil (Estados Unidos e, no caso do DeepSeek, China): há transferência
          internacional de dados, feita para executar o serviço contratado (art. 33 da LGPD). Por isso o DeepSeek só
          recebe números agregados.
        </li>
        <li>
          <strong>Hospedagem</strong>: o provedor onde o Sistema está instalado guarda o banco de dados.
        </li>
      </ul>

      <h2>4. Armazenamento no navegador</h2>
      <p>
        O Sistema guarda no navegador a sessão de acesso, preferências (como o modo noite), o carrinho do cardápio
        digital e rascunhos de pedidos. Não usamos cookies de publicidade.
      </p>

      <h2>5. Por quanto tempo guardamos</h2>
      <p>
        Os dados ficam guardados enquanto forem necessários para a finalidade de cada um, e são apagados automaticamente
        nestes prazos:
      </p>
      <ul>
        <li>
          <strong>Conversas do WhatsApp:</strong> 6 meses, ou o prazo escolhido pelo estabelecimento (30 dias, 90 dias,
          6 meses ou 1 ano).
        </li>
        <li>
          <strong>CPF digitado na conversa do WhatsApp:</strong> fica escondido na mensagem depois de 24 horas.
        </li>
        <li>
          <strong>Pedidos começados no WhatsApp e não confirmados:</strong> 24 horas.
        </li>
        <li>
          <strong>Checkouts abandonados no cardápio:</strong> 90 dias.
        </li>
      </ul>
      <p>
        <strong>Entregadores da rede:</strong> o cadastro e as fotos dos documentos ficam guardados enquanto o
        entregador estiver ativo; cadastro recusado ou não terminado é apagado em 90 dias. Quando o entregador exclui a
        conta, as fotos dos documentos ficam por 6 meses e o nome, o CPF e a chave Pix por 5 anos (pagamentos e
        obrigações fiscais), e depois são apagados. Só a equipe de verificação vê os documentos, com registro de quem
        abriu. Fotos de prova de entrega (cliente ausente ou recusa) ficam junto da entrega, para uma eventual
        contestação.
      </p>
      <p>
        Pedidos, cobranças e notas fiscais são registros financeiros e fiscais: ficam guardados enquanto a conta do
        estabelecimento estiver ativa e, depois do cancelamento, pelo prazo exigido por lei ou para exercício de
        direitos, e então são apagados. Se o cliente pedir a exclusão, os dados que o identificam são retirados e só os
        valores permanecem. Cópias de segurança automáticas são substituídas com o tempo (as diárias mais antigas são
        apagadas após 7 dias), e o que foi apagado pode permanecer nelas até lá.
      </p>

      <h2>6. Segurança</h2>
      <p>
        Usamos senhas criptografadas, sessões com prazo de validade, limite de tentativas de login, separação dos dados
        de cada estabelecimento e criptografia das credenciais de integrações. Nenhum sistema é totalmente imune a
        falhas; se houver um incidente que possa trazer risco aos titulares, avisaremos os afetados e a ANPD conforme a
        LGPD.
      </p>
      <p>
        Cada pessoa com acesso ao Sistema pode ligar a <strong>verificação em duas etapas</strong> (Conta → Segurança):
        além da senha, o login pede um código do aplicativo autenticador do celular. O segredo do aplicativo é guardado
        criptografado e os códigos de recuperação, só de forma irreversível (como as senhas). Recomendamos fortemente a
        verificação para o dono do estabelecimento e para administradores.
      </p>

      <h2>7. Seus direitos</h2>
      <p>
        O titular pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade, eliminação e
        informações sobre compartilhamento, além de revogar consentimentos. Clientes de um estabelecimento devem fazer o
        pedido diretamente ao estabelecimento; a Empresa o ajudará a atender. Para dados da conta, fale com{' '}
        {contatoSuporte()}.
      </p>
      <p>
        <strong>Como o cliente de um estabelecimento faz o pedido:</strong> ele fala com o estabelecimento (WhatsApp,
        telefone ou balcão), que confirma que o pedido vem mesmo do titular — por exemplo, pelo mesmo número de WhatsApp
        usado nos pedidos. Na ficha do cliente (CRM), o estabelecimento pode:
      </p>
      <ul>
        <li>
          <strong>Exportar os dados</strong>: um arquivo com o cadastro, os pedidos, o saldo de cashback, as avaliações,
          os checkouts não finalizados, os leads e as mensagens trocadas pelo WhatsApp, para entregar ao titular (acesso
          e portabilidade).
        </li>
        <li>
          <strong>Excluir/anonimizar os dados</strong>: apaga nome, telefone, endereço, e-mail, observações e conversas.
          Os registros que a lei manda guardar — valores dos pedidos, notas fiscais (NFC-e) emitidas e o fechamento de
          caixa — continuam, mas sem identificar a pessoa (o nome passa a ser “Cliente removido”).
        </li>
      </ul>
      <p>
        Cada exportação e exclusão fica registrada (quem fez, quando e quais pedidos), sem guardar os dados apagados,
        para o estabelecimento comprovar que atendeu o pedido. A LGPD dá prazo de até 15 dias para responder a um pedido
        de acesso completo.
      </p>
      <p>
        <strong>Para o dono da conta:</strong> em Conta → Segurança, “Exportar meus dados” baixa os dados da conta e da
        loja (cardápio, pedidos, clientes e configurações), sem senhas nem credenciais de integrações. Para corrigir
        dados, use as próprias telas do Sistema; para excluir a conta, fale com {contatoSuporte()}.
      </p>

      <h2>8. Encarregado e contato</h2>
      <p>Dúvidas sobre esta política ou sobre dados pessoais: {contatoSuporte()}.</p>

      <h2>9. Alterações</h2>
      <p>Esta política pode ser atualizada. A data da versão atual aparece no início da página.</p>
    </LegalPage>
  );
}
