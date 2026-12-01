/**
 * Novidades: o que mudou para a loja em cada atualização. Aparece uma vez para quem já usava o sistema antes da
 * data da nota (conta nova não vê o histórico) e fica guardada em "Novidades", no Início.
 *
 * A cada atualização que muda algo para o cliente, acrescente uma nota NO TOPO, com id novo. Só o que o lojista
 * percebe. Mudança interna da empresa (painel de administração, equipe interna) vai com `audience: 'admin'`:
 * aparece só para os administradores, nunca para o lojista.
 */

export type Novidade = {
  /** Único e em ordem (data + sequência): é o que marca a nota como vista. */
  id: string;
  /** Dia da atualização (AAAA-MM-DD). */
  date: string;
  title: string;
  items: { title: string; text: string }[];
  /** 'admin': só os administradores do sistema veem (novidade do painel de administração). */
  audience?: 'admin';
};

/** Notas que esta pessoa vê: o lojista nunca vê as dos administradores. */
export const novidadesPara = (isAdmin: boolean, all = NOVIDADES) =>
  all.filter((note) => isAdmin || note.audience !== 'admin');

export const NOVIDADES: Novidade[] = [
  {
    id: '2026-12-01-1',
    date: '2026-12-01',
    title: 'Aviso quando o WhatsApp desconectar',
    items: [
      {
        title: 'QR Code de volta',
        text: 'A conexão do WhatsApp pelo QR Code voltou a mostrar o QR. Antes, a tela parava em "A conexão não foi concluída".'
      },
      {
        title: 'Você fica sabendo na hora',
        text: 'Se o WhatsApp conectado pelo QR Code ou pelo número cair (desconectado pelo celular, aberto em outro lugar ou sem voltar sozinho em alguns minutos), o dono da loja recebe um e-mail e o painel mostra uma faixa vermelha com o botão "Conectar de novo". Enquanto ele está desconectado, o robô, os avisos de pedido e os códigos de login pelo WhatsApp ficam parados.'
      },
      {
        title: 'Faixa do PDV mais fiel',
        text: 'No PDV, o item WhatsApp só mostra "Conectado" quando a conexão está funcionando de verdade.'
      }
    ]
  },
  {
    id: '2026-11-30-4',
    date: '2026-11-30',
    title: 'Comandas sem símbolos nas impressoras simples',
    items: [
      {
        title: 'No ritmo do papel',
        text: 'No app para Windows (versão 0.4.23), a comanda vai para a impressora no ritmo em que ela consegue imprimir, mais devagar nas faixas pretas. As térmicas simples de 58 mm não perdem mais o meio de uma comanda comprida, que saía como uma folha de símbolos ("ÿÿÿÿ"), mesmo quando a folha de teste saía certa.'
      },
      {
        title: 'Uma folha de cada vez',
        text: 'Quando saem várias folhas seguidas (a comanda e as dos setores, ou dois pedidos juntos), o app espera a impressora terminar uma antes de mandar a próxima.'
      }
    ]
  },
  {
    id: '2026-11-30-3',
    date: '2026-11-30',
    title: 'Revisão do painel de administração',
    audience: 'admin',
    items: [
      {
        title: 'Busca pelo nome da loja',
        text: 'A busca do topo acha a loja pelo nome dela, além do nome do responsável e do e-mail, e o cartão mostra o nome da loja.'
      },
      {
        title: 'Planilhas seguras',
        text: 'Nome de loja que começa com =, +, - ou @ sai como texto nas planilhas: não vira fórmula ao abrir no Excel.'
      },
      {
        title: 'Cartão e cupons',
        text: 'A cobrança atrasada de uma assinatura de cartão já cancelada soma o mês pago, mas não a reativa nem cancela a assinatura atual. O cupom de primeiro pagamento não vale para quem já pagou no cartão.'
      }
    ]
  },
  {
    id: '2026-11-30-2',
    date: '2026-11-30',
    title: 'Ajustes no pagamento do plano e na impressora',
    items: [
      {
        title: 'Entrar e voltar para onde estava',
        text: 'Ao abrir um link do sistema sem estar logado (como o "Pagar agora" do lembrete de vencimento), depois de entrar você vai direto para aquela tela, e não para o Início.'
      },
      {
        title: 'Largura da comanda respeitada',
        text: 'A largura da bobina escolhida na tela Impressora não é mais trocada sozinha pelo que o driver do Windows diz (há impressoras de 58 mm instaladas com driver de 80). A conferência pelo driver também não atrasa mais a primeira comanda do dia.'
      },
      {
        title: 'Cupom no pagamento do plano',
        text: 'O campo do cupom aparece em todos os planos, e o valor com desconto mostrado antes de gerar o Pix é exatamente o valor cobrado.'
      }
    ]
  },
  {
    id: '2026-11-30-1',
    date: '2026-11-30',
    title: 'Comanda sem letras estranhas nas impressoras simples',
    items: [
      {
        title: 'Impressora de 58 mm sem "ÿÿÿÿ"',
        text: 'No app para Windows (versão 0.4.22), a comanda vai para a impressora no ritmo em que ela imprime e em partes menores. As térmicas mais simples não perdem mais o meio da comanda, que antes saía como uma folha cheia de símbolos.'
      }
    ]
  },
  {
    id: '2026-11-29-3',
    date: '2026-11-29',
    title: 'Administração: vendas e retenção',
    audience: 'admin',
    items: [
      {
        title: 'A cobrar e lojas paradas',
        text: 'Em Assinaturas: quem vence nos próximos 5 dias (ou venceu há até 7) e as lojas sem pedido há 7 dias, com o botão "Chamar no WhatsApp" e a mensagem pronta.'
      },
      {
        title: 'Conversão, implantação, valor por cliente e satisfação',
        text: 'Testes que viraram pagantes, quem parou de pagar, o que cada loja já configurou, quanto cada cliente já pagou e a nota que os lojistas dão ao sistema.'
      },
      {
        title: 'Cupons, recebimentos fora do sistema e planilhas',
        text: 'Crie cupons de desconto para o Pix dos planos, lance tráfego pago e outros recebimentos no lucro do mês e baixe as planilhas das contas e do resultado mensal.'
      },
      {
        title: 'Avisos e impressoras',
        text: 'Cada pagamento de plano chega para você como os chamados. No cartão de cada loja aparece a impressora dela e se a largura da comanda bate com a bobina.'
      }
    ]
  },
  {
    id: '2026-11-29-2',
    date: '2026-11-29',
    title: 'Instagram no cardápio e o nº de pedidos na comanda',
    items: [
      {
        title: 'Instagram no topo do cardápio',
        text: 'Em Configurações → Seu cardápio digital, informe o Instagram da loja: o ícone aparece no topo do cardápio e o cliente toca para abrir o seu perfil.'
      },
      {
        title: 'Quantos pedidos o cliente já fez',
        text: 'A comanda impressa mostra "1º pedido na loja (cliente novo)" ou "5º pedido na loja". Em Clientes, filtre pelo número de pedidos: só 1, 2 a 4, 5 ou mais, 10 ou mais.'
      },
      {
        title: 'Comanda na largura certa',
        text: 'No app para Windows (versão nova), o sistema confere a bobina da impressora pelo driver (58 ou 80 mm) e corrige sozinho a largura quando a comanda saía cortada.'
      },
      {
        title: 'Plano: cupom e lembrete',
        text: 'Ao pagar o Pix do plano, dá para usar um cupom de desconto. E o sistema avisa pelo WhatsApp e por e-mail 3 dias antes e no dia em que o plano ou o teste vence.'
      }
    ]
  },
  {
    id: '2026-11-29-1',
    date: '2026-11-29',
    title: 'Cardápio digital mais rápido',
    items: [
      {
        title: 'Abre mais rápido no celular',
        text: 'O cardápio digital, o acompanhamento do pedido e o link do entregador baixam bem menos arquivos para abrir: no 4G, o seu cliente vê o cardápio antes. Nada mudou no visual.'
      },
      {
        title: 'Limites das IAs no mês de Brasília',
        text: 'Os usos das IAs do mês voltam a contar à meia-noite do dia 1º, no horário de Brasília (antes viravam às 21h do último dia). Em Conta, o "Ciclo atual" mostra do dia 1º ao último dia do mês.'
      }
    ]
  },
  {
    id: '2026-11-28-5',
    date: '2026-11-28',
    title: 'iFood e 99Food só no CRM',
    items: [
      {
        title: 'Sem comanda para iFood e 99Food',
        text: 'Os pedidos do iFood e do 99Food não entram mais no PDV, na cozinha nem na impressora: eles só somam nas vendas do CRM. Aceite e acompanhe os pedidos no aplicativo de cada plataforma, como de costume.'
      },
      {
        title: 'Como as vendas entram',
        text: 'Com a integração do iFood ligada, cada venda soma sozinha (e sai da soma se for cancelada). Para o 99Food, em Clientes → Quadro por etapa, toque em "Lançar vendas do 99Food ou iFood" e informe o dia, quantos pedidos e quanto vendeu, como no relatório do app.'
      }
    ]
  },
  {
    id: '2026-11-28-4',
    date: '2026-11-28',
    title: 'Vendas por plataforma no CRM',
    items: [
      {
        title: 'Quanto você vendeu em cada lugar',
        text: 'Em Clientes → Quadro por etapa, o gráfico "Vendas por plataforma" mostra quanto entrou pelo cardápio digital, WhatsApp, balcão, iFood e 99Food nos últimos 7, 30 ou 90 dias. Os pedidos do iFood contam mesmo sem o telefone do cliente.'
      },
      {
        title: 'Clientes do Instagram e do Facebook',
        text: 'Com o Pixel da Meta no plano, o sistema reconhece quem chegou ao cardápio pelo Instagram ou pelo Facebook (e se foi por um anúncio). No CRM, filtre os clientes pela origem dos pedidos.'
      }
    ]
  },
  {
    id: '2026-11-28-3',
    date: '2026-11-28',
    title: 'Cartão de crédito e gráficos no CRM',
    items: [
      {
        title: 'Pague o plano no cartão de crédito',
        text: 'Em Planos → "Pagar agora", escolha "Cartão de crédito": o plano é cobrado sozinho todo mês, sem precisar lembrar de pagar. Para parar, toque em "Cancelar renovação"; o plano continua valendo até o fim do mês já pago. O Pix continua disponível.'
      },
      {
        title: 'Gráficos no CRM',
        text: 'Em Clientes → Quadro por etapa, uma pizza mostra como seus clientes se dividem (primeiro pedido, recorrentes, em risco...) e as barras mostram há quantos dias eles não pedem. Tudo se atualiza sozinho com os pedidos.'
      }
    ]
  },
  {
    id: '2026-11-28-2',
    date: '2026-11-28',
    title: 'Pixel da Meta nos planos',
    items: [
      {
        title: 'Incluído no CRM e no CRM AI',
        text: 'O Pixel da Meta (que mede os pedidos vindos dos seus anúncios no Instagram e no Facebook) já vem nos planos CRM e CRM AI.'
      },
      {
        title: 'Adicional no Essencial',
        text: 'No Essencial, o Pixel é um adicional de R$ 30 por mês. Na hora de pagar o plano, marque a caixa "Pixel da Meta" para pagar os dois no mesmo Pix; eles vencem no mesmo dia. Também dá para pagar só o Pixel na tela de planos.'
      }
    ]
  },
  {
    id: '2026-11-28-1',
    date: '2026-11-28',
    title: 'Mais IAs no plano CRM',
    items: [
      {
        title: 'Nina, Bruno e Lia chegaram ao CRM',
        text: 'No plano CRM agora você usa a Nina (fidelização) 50 vezes por mês, o Bruno (financeiro) 30 e a Lia (criativos e imagens) 15. Antes eram só do CRM AI.'
      },
      {
        title: 'CRM AI com mais usos',
        text: 'No CRM AI o limite por mês subiu: Leo 150, Nina 100, Lia 60 e Bruno 60. O teste grátis inclui um gostinho de Nina e Lia (5 usos cada).'
      },
      {
        title: 'Limites na tela de planos',
        text: 'A tabela de planos mostra quantos usos de cada IA vêm em cada plano, e em "Suas IAs" você acompanha quantos ainda restam no mês.'
      }
    ]
  },
  {
    id: '2026-11-27-3',
    date: '2026-11-27',
    title: 'Equipe de IA e Robô do WhatsApp',
    items: [
      {
        title: 'Robô do WhatsApp com as respostas automáticas',
        text: 'O WhatsApp da loja responde os clientes pelas respostas automáticas (palavras-chave) e pelos avisos de cada etapa do pedido. O atendente de IA saiu do sistema.'
      },
      {
        title: 'Imagens da Lia pelo ChatGPT',
        text: 'As imagens da Lia agora saem sempre pelo ChatGPT, que faz tanto arte com texto quanto foto do produto. Não precisa mais escolher o tipo.'
      },
      {
        title: 'Leo e Bia com limite por mês',
        text: 'Leo e Bia têm um número de conversas por mês conforme o plano: 30 no Essencial e 80 no CRM e no CRM AI. O contador volta a zero todo mês.'
      },
      {
        title: 'Importar cardápio com IA saiu',
        text: 'O botão "Importar com IA" do Gestor de cardápio foi retirado. Cadastre os produtos pelo próprio Gestor, como de costume.'
      }
    ]
  },
  {
    id: '2026-11-27-2',
    date: '2026-11-27',
    title: 'Pague o plano por Pix',
    items: [
      {
        title: 'Botão "Pagar agora" na tela de planos',
        text: 'Escolha o plano e toque em "Pagar agora": aparece o QR Code e o Pix copia e cola. Assim que o pagamento cai, o plano é liberado sozinho, sem precisar falar com a gente. Cada pagamento vale 1 mês e, se você pagar antes de vencer, os dias que faltavam não se perdem.'
      },
      {
        title: 'Aviso antes de vencer',
        text: 'Nos últimos 5 dias do plano, o painel mostra um aviso com o botão "Pagar agora", para os pedidos não pararem.'
      }
    ]
  },
  {
    id: '2026-11-27-1',
    date: '2026-11-27',
    title: 'App do computador: versão 0.4.20',
    items: [
      {
        title: 'Comanda com letras estranhas na impressora USB',
        text: 'Na impressora ligada por cabo USB, o fim de uma comanda grande podia se perder: a seguinte saía com letras estranhas até desligar a impressora. Agora o app espera a comanda terminar de sair antes de soltar a impressora, e se acontecer de novo a próxima comanda já arruma a impressora sozinha. Atualize o app quando ele perguntar.'
      }
    ]
  },
  {
    id: '2026-11-26-13',
    date: '2026-11-26',
    title: 'Correções',
    items: [
      {
        title: 'Entregador: troca e volta avisam o cliente',
        text: 'Se você trocar o entregador e depois voltar para o primeiro, o cliente fica sabendo de novo de quem vai levar. "Mandar a entrega de novo" para o mesmo entregador não repete o aviso para o cliente.'
      },
      {
        title: 'Fila de impressão: comanda parada pode ser cancelada',
        text: 'Se o computador da impressora fechar no meio da impressão, a comanda que ficou em "Imprimindo" agora tem "Cancelar impressão".'
      },
      {
        title: 'Fotos do cardápio digital mais rápidas',
        text: 'As fotos dos produtos chegam mais rápido para os seus clientes, principalmente em cardápios com muitas fotos.'
      },
      {
        title: 'App do computador: versão 0.4.19',
        text: 'Durante o download de uma atualização, a aba do WhatsApp continua livre para usar, e o aviso "Pronto!" aparece uma vez só, depois da abertura.'
      }
    ]
  },
  {
    id: '2026-11-26-12',
    date: '2026-11-26',
    title: 'Cardápio digital de visual novo',
    items: [
      {
        title: 'O cardápio com a cara do Delivery das Quebradas',
        text: 'O cardápio que seus clientes abrem ganhou o visual da nossa página: papel com pontinhos, botões e cartões novos e o modo noite em verde-oliva escuro. Nada muda no jeito de pedir.'
      }
    ]
  },
  {
    id: '2026-11-26-11',
    date: '2026-11-26',
    title: 'Abertura do sistema',
    items: [
      {
        title: 'O sistema abre com uma comanda',
        text: 'Ao abrir o Delivery das Quebradas, o logo aparece no meio da tela enquanto o sistema carrega. Quando fica pronto, a comanda é destacada e mostra o painel, ou a tela de entrar se você não estiver logado.'
      }
    ]
  },
  {
    id: '2026-11-26-10',
    date: '2026-11-26',
    title: 'Link do cardápio acompanha o nome da loja',
    items: [
      {
        title: 'Trocou o nome, o link muda junto',
        text: 'Ao mudar o nome da loja, o endereço do cardápio digital passa a usar o nome novo, e as mensagens do robô já mandam o link novo.'
      },
      {
        title: 'Os links antigos continuam funcionando',
        text: 'QR Codes impressos e mensagens já enviadas com o endereço antigo abrem o cardápio normalmente, já no endereço novo.'
      }
    ]
  },
  {
    id: '2026-11-26-9',
    date: '2026-11-26',
    title: 'Logo novo do Delivery das Quebradas',
    items: [
      {
        title: 'O Delivery das Quebradas de cara nova',
        text: 'O logo ganhou um degradê do limão ao verde, com o hambúrguer em destaque. Ele já aparece no sistema, no cardápio digital, na aba do navegador, no ícone do celular e na imagem do link compartilhado.'
      },
      {
        title: 'App do computador: versão 0.4.18',
        text: 'O ícone do app, da bandeja (perto do relógio) e do instalador também mudou, agora sem fundo. Atualize o app quando ele perguntar.'
      }
    ]
  },
  {
    id: '2026-11-26-8',
    date: '2026-11-26',
    title: 'Cancelar reimpressão',
    items: [
      {
        title: 'Desistiu de reimprimir? Cancele na fila',
        text: 'Em Fila de impressão, a comanda que está esperando para sair tem o botão "Cancelar reimpressão". Ela não sai e volta a constar como impressa, com o horário do cancelamento. Se já estiver saindo na impressora, o sistema avisa que não dá mais para cancelar.'
      }
    ]
  },
  {
    id: '2026-11-26-7',
    date: '2026-11-26',
    title: 'App do computador: versão 0.4.16',
    items: [
      {
        title: 'Atualização em forma de comanda',
        text: 'Ao clicar em "Atualizar agora", aparece uma comanda saindo da impressora com a versão nova e cada etapa marcada: baixar (com a porcentagem e os MB), instalar e abrir de novo. Se a internet cair, a comanda avisa e o sistema continua funcionando. Vale a partir da próxima atualização depois desta.'
      }
    ]
  },
  {
    id: '2026-11-26-6',
    date: '2026-11-26',
    title: 'Cardápio digital mais rápido',
    items: [
      {
        title: 'Abre mais rápido no celular',
        text: 'As fotos dos produtos agora carregam à parte, conforme o cliente rola o cardápio, e ficam guardadas no celular dele. O cardápio aparece antes, e o cliente gasta menos internet enquanto ele fica aberto.'
      },
      {
        title: 'Telefone fácil de ler na comanda',
        text: 'No PDV, o telefone do cliente aparece como (21) 98765-4321 na comanda e no detalhe do pedido.'
      },
      {
        title: 'Campo do CEP igual aos outros',
        text: 'Na finalização do pedido, o CEP digitado pelo cliente aparece no mesmo tamanho dos outros campos.'
      }
    ]
  },
  {
    id: '2026-11-26-5',
    date: '2026-11-26',
    title: 'Cliente que já comprou aparece no PDV',
    items: [
      {
        title: 'Histórico pelo telefone',
        text: 'No novo pedido do PDV, digite o celular do cliente: aparece quantos pedidos ele já fez, quanto gastou na loja, a média por pedido e quando foi o último.'
      },
      {
        title: 'Endereços salvos para escolher',
        text: 'Os endereços que o cliente já usou aparecem como botões. Um toque preenche tudo e calcula a taxa; "Outro endereço" limpa para digitar um novo.'
      },
      {
        title: 'Repetir último pedido',
        text: 'Um botão coloca no carrinho os mesmos itens da última compra, com as mesmas escolhas (tamanho, sabores, borda). O que saiu do cardápio ou está esgotado fica de fora e o PDV avisa.'
      }
    ]
  },
  {
    id: '2026-11-26-4',
    date: '2026-11-26',
    title: 'Entregador escolhido pela comanda',
    items: [
      {
        title: 'Capacete em cada comanda de entrega',
        text: 'No quadro do PDV, toque no capacete da comanda e escolha quem leva o pedido. O nome do entregador fica na comanda.'
      },
      {
        title: 'O entregador recebe a entrega no WhatsApp',
        text: 'Ao ser escolhido, ele recebe no WhatsApp: cliente, telefone, endereço com o link do mapa, itens, observação e o que cobrar (com o troco). Se precisar, "Mandar a entrega de novo" reenvia.'
      },
      {
        title: 'O cliente sabe quem vai levar',
        text: 'O cliente recebe "Quem fará a entrega do seu pedido é o entregador…" com o contato do entregador, e o aviso de "saiu para entrega" também leva o nome e o contato. Trocou o entregador, ele fica sabendo do novo.'
      },
      {
        title: 'Pedido entregue com agradecimento',
        text: 'Quando o pedido vai para Entregues, o cliente recebe "Pedido entregue! ✅ … Agradecemos a preferência e bom apetite! 😋". O texto pode ser mudado em Robô do WhatsApp › Avisos do pedido › Pedido entregue.'
      }
    ]
  },
  {
    id: '2026-11-26-3',
    date: '2026-11-26',
    title: 'Robô do WhatsApp responde a taxa pelo CEP',
    items: [
      {
        title: 'Pergunta de entrega pede o CEP ou a localização',
        text: 'Quando o cliente pergunta "vocês entregam?", "qual a taxa?" ou "entrega no Centro?", o robô pede o CEP (ou a localização pelo clipe 📎) e confere nas suas áreas de entrega.'
      },
      {
        title: 'Taxa certa da área',
        text: 'CEP dentro de uma área: o robô responde que entrega e a taxa daquela área. Fora: "Sinto muito, não entregamos no seu endereço. 😢". CEP que não existe: pede para conferir os números ou mandar a localização.'
      },
      {
        title: 'Textos editáveis',
        text: 'Em Robô do WhatsApp › Respostas automáticas você muda as frases, incluindo a nova "CEP não encontrado".'
      }
    ]
  },
  {
    id: '2026-11-26-2',
    date: '2026-11-26',
    title: 'WhatsApp: pedido só com a sua confirmação',
    items: [
      {
        title: 'Mensagens não viram pedido sozinhas',
        text: 'Antes, uma conversa com "anota aí" ou "quero uma pizza" podia cair sozinha no quadro do PDV. Agora ela aparece em cima do quadro como "Possível pedido no WhatsApp", com o nome e a mensagem.'
      },
      {
        title: 'Você decide',
        text: '"Registrar como pedido" coloca no quadro (confira os itens e o valor); "Não é pedido" tira da lista. Pedidos do cardápio digital e do robô continuam entrando normalmente.'
      }
    ]
  },
  {
    id: '2026-11-26-1',
    date: '2026-11-26',
    title: 'Integrações: Pixel da Meta no seu cardápio',
    items: [
      {
        title: 'Nova tela Integrações',
        text: 'Em Configurações › Integrações ficam a Meta (Facebook e Instagram) e o iFood, cada um na sua aba. O atalho antigo do iFood continua abrindo a aba certa.'
      },
      {
        title: 'Pixel da Meta com só o número',
        text: 'Cole o ID do seu Pixel e o cardápio digital passa a avisar a Meta das visitas, dos itens vistos, do carrinho e dos pedidos. A compra só conta quando o pedido é pago ou concluído, nunca quando é cancelado.'
      },
      {
        title: 'Envio pelo servidor (opcional)',
        text: 'Com o token da Conversions API, os mesmos eventos também saem pelo servidor, alcançando quem bloqueia o Pixel, sem contar em dobro. O token fica guardado criptografado. Telefone, nome e cidade do cliente vão sempre embaralhados; avise na política de privacidade do seu cardápio que você usa o Pixel da Meta.'
      }
    ]
  },
  {
    id: '2026-11-25-9',
    date: '2026-11-25',
    title: 'Borda perguntada em cada pizza',
    items: [
      {
        title: 'Você decide se a pizza tem borda',
        text: 'Na janela da pizza, "Esta pizza tem borda?": marque Sim e cadastre as bordas com o preço, ou Não para a pizza sem borda.'
      },
      {
        title: 'O cliente sempre responde',
        text: 'Na pizza com borda, nada vem marcado: o cliente escolhe "Sem borda" ou uma das bordas. Pedindo 2 ou mais, aparece a pergunta para cada pizza ("Pizza 1 · Borda", "Pizza 2 · Borda"), e no pedido cada uma sai com a sua borda. A escolha vem obrigatória; se preferir, desmarque "Cliente precisa escolher a borda" na pizza e a borda fica opcional.'
      },
      {
        title: 'Sua categoria de pizzas antiga vira de pizza',
        text: 'Se a categoria de pizzas foi criada como itens comuns, a janela do item mostra o botão "Transformar em categoria de pizza" (ou mude o tipo em Editar categoria). As pizzas que já tinham o grupo Tamanho abrem com os tamanhos e preços preenchidos.'
      },
      {
        title: 'Borda e adicionais nos combos',
        text: 'Nos complementos de um combo, use o modelo "Borda" (já vem com "Sem borda" e sempre pergunta) e o modelo "Adicionais" em cada pizza do combo. O exemplo de combo de pizzas já vem assim.'
      }
    ]
  },
  {
    id: '2026-11-25-8',
    date: '2026-11-25',
    title: 'Pizza do jeito fácil',
    items: [
      {
        title: 'Categoria de pizza',
        text: 'Ao criar uma categoria, escolha "Pizza". A primeira pizza já abre para você cadastrar.'
      },
      {
        title: 'Tudo numa janela só',
        text: 'Em cada pizza você digita o nome, os tamanhos (ex.: 35 cm) com o preço, e depois as bordas, os complementos e os adicionais, um por um, com o mínimo e o máximo que o cliente pode escolher. Pelo menos um tamanho é obrigatório.'
      },
      {
        title: 'Pizzas uma atrás da outra',
        text: '"Salvar e criar outra" abre a próxima já com os mesmos tamanhos, bordas e adicionais: é só trocar o nome e os preços. "Duplicar pizza" copia uma pizza inteira.'
      },
      {
        title: 'Meio a meio claro para o cliente',
        text: 'O cliente escolhe o tamanho e, se o tamanho aceitar mais de um sabor, as outras pizzas da categoria com o mesmo tamanho, vendo quanto custa a mais. A pizza sai pelo sabor mais caro.'
      },
      {
        title: 'Complementos mais simples',
        text: 'Nos outros itens, crie o grupo, digite o nome e o preço de cada opção (Enter já abre a próxima) e diga o mínimo e o máximo de escolhas. O resto ficou em "Mais opções".'
      }
    ]
  },
  {
    id: '2026-11-25-7',
    date: '2026-11-25',
    title: 'Menu mais enxuto',
    items: [
      {
        title: 'Telas que faziam a mesma coisa viraram abas',
        text: 'Robô do WhatsApp junta as Respostas automáticas, os Avisos do pedido e o Atendente de IA. Mensagens para clientes junta as Automações, as Campanhas e os Carrinhos abandonados (o antigo Recuperador). Desempenho do cardápio junta a Engenharia e o Relatório do cardápio.'
      },
      {
        title: 'Clientes em lista ou em quadro',
        text: 'O antigo Relacionamento agora é o botão "Quadro por etapa" dentro de Clientes. A Previsão e compras virou uma aba do Estoque.'
      },
      {
        title: 'O que ainda não está pronto saiu do menu',
        text: 'Clube de assinatura, Cashback (em pausa) e Comparar com o mercado voltam ao menu quando estiverem prontos. Links e atalhos antigos continuam funcionando e abrem a tela certa.'
      }
    ]
  },
  {
    id: '2026-11-25-6',
    date: '2026-11-25',
    title: 'Correções no PDV',
    items: [
      {
        title: 'Aceite automático igual em todos os aparelhos',
        text: 'Abrir o PDV num celular ou computador novo podia religar o "Aceitar pedidos automaticamente" da loja sem ninguém ver. Agora a escolha vale para a loja inteira e só muda quando alguém mexe no botão.'
      },
      {
        title: 'Tempo de preparo igual em todos os aparelhos',
        text: 'O tempo de preparo do PDV (balcão e delivery) agora é da loja: o mesmo pedido mostra o mesmo cronômetro no caixa, no celular e na cozinha.'
      },
      {
        title: 'Mesas do QR Code no PDV',
        text: 'As mesas cadastradas em Configurações → Mesas passam a aparecer também na hora de lançar um pedido de mesa no PDV.'
      }
    ]
  },
  {
    id: '2026-11-25-5',
    date: '2026-11-25',
    title: 'Visual Comanda em todas as telas',
    items: [
      {
        title: 'Telas de gestão',
        text: 'Caixa, Clientes, Funil, Cupons, Estoque, Conta e as demais telas ganharam o mesmo visual: números grandes, tabelas com linhas tracejadas, abas marcadas em verde e os cupons em forma de cupom recortado.'
      },
      {
        title: 'Cardápio do cliente',
        text: 'No cardápio digital, o resumo do pedido virou um recibo e a página de acompanhamento ficou com cara de comanda. O jeito de pedir continua o mesmo.'
      }
    ]
  },
  {
    id: '2026-11-25-4',
    date: '2026-11-25',
    title: 'Visual novo: Comanda',
    items: [
      {
        title: 'Cara de balcão',
        text: 'O painel ganhou um visual novo, inspirado na comanda: fundo de papel, menu lateral verde-oliva, títulos mais fortes e números grandes para faturamento, pedidos e tempos.'
      },
      {
        title: 'Pedidos como comandas',
        text: 'No PDV e na Cozinha, cada pedido aparece como uma comanda com picote, número grande e as etapas destacadas com cor de marca-texto. O modo noite também foi refeito.'
      },
      {
        title: 'Tempo de atraso legível',
        text: 'Pedidos muito atrasados mostravam "2069:09". Agora aparece "2h 15min" ou "2 dias", e os cartões do PDV não saem mais cortados do lado direito.'
      }
    ]
  },
  {
    id: '2026-11-25-3',
    date: '2026-11-25',
    title: 'Novo jeito de editar os produtos',
    items: [
      {
        title: 'Janela no centro da tela',
        text: 'Ao adicionar ou editar um item do cardápio, abre uma janela grande no meio da tela, com abas: Detalhes do item (foto, nome, descrição, categoria e preço), Complementos e Disponibilidade. Os botões Cancelar e Salvar ficam sempre à vista, e o sistema pergunta antes de fechar sem salvar.'
      },
      {
        title: 'WhatsApp da loja confirmado sozinho',
        text: 'Se o número cadastrado em Conta for o mesmo conectado na tela WhatsApp, ele aparece como confirmado sem precisar de código.'
      }
    ]
  },
  {
    id: '2026-11-25-2',
    date: '2026-11-25',
    title: 'Robô confere se entrega no endereço',
    items: [
      {
        title: '"Entrega no meu bairro?"',
        text: 'Com as respostas automáticas ligadas, quando o cliente pergunta "entrega no Centro?" ou "vocês entregam no meu bairro?", o robô pede a localização. Se ela estiver numa das suas áreas de entrega, ele confirma e diz a taxa daquela área; se não estiver, avisa que não entrega no endereço. Os três textos dá para mudar em Respostas automáticas.'
      },
      {
        title: 'Cancelar volta para o PDV',
        text: 'Depois de cancelar um pedido, o sistema volta sozinho para o quadro do PDV.'
      }
    ]
  },
  {
    id: '2026-11-25-1',
    date: '2026-11-25',
    title: 'Ponto da loja pelo Google Maps',
    items: [
      {
        title: 'Loja no lugar certo do mapa',
        text: 'Em Áreas de entrega → Endereço da loja, cole o link do Google Maps da loja (botão Compartilhar) ou as coordenadas. O pino vai para o ponto exato e as distâncias e taxas passam a sair dele.'
      },
      {
        title: 'Avisos do Dante',
        text: 'Em Conta, o nome do Dante e a explicação dos avisos não aparecem mais colados.'
      }
    ]
  },
  {
    id: '2026-11-24-5',
    date: '2026-11-24',
    title: 'Impressora: comanda certa em mais modelos',
    items: [
      {
        title: 'Confirme a largura da bobina',
        text: 'Quando a impressora foi achada sozinha, o PDV mostra um aviso para confirmar se a bobina é de 58 ou de 80 mm. Clique em "Imprimir o teste" e responda as perguntas: a comanda passa a sair inteira, sem cortar do lado direito.'
      },
      {
        title: 'Modo de compatibilidade (app 0.4.15)',
        text: 'Algumas térmicas mais simples imprimiam símbolos estranhos no lugar da comanda. Com o app atualizado, o teste da impressora tenta sozinho um segundo jeito de enviar a comanda, que essas impressoras entendem. Atualize pelo aviso "Atualização disponível" ao abrir o app.'
      }
    ]
  },
  {
    id: '2026-11-24-4',
    date: '2026-11-24',
    title: 'Impressora de 58 mm e dados da loja',
    items: [
      {
        title: 'Comanda certa na bobina de 58 mm',
        text: 'A comanda saía cortada do lado direito (ou com símbolos estranhos) nas impressoras de bobina estreita. Agora o sistema reconhece a largura pelo nome da impressora e o "Verificar impressora" descobre sozinho se a bobina é de 58 ou de 80 mm. Se ainda sair cortada, em Impressora escolha a largura 58 mm.'
      },
      {
        title: 'Nome e endereço da loja em Conta',
        text: 'Em Conta → Dados da loja dá para trocar o nome, a cidade e o estado. O endereço da loja aparece logo abaixo, com o botão para alterar.'
      },
      {
        title: 'Endereço salva mesmo sem o CEP no mapa',
        text: 'Alguns CEPs não trazem a localização e o endereço não salvava. Agora o sistema localiza pela rua e pelo número; se não achar, é só clicar no ponto da loja no mapa.'
      }
    ]
  },
  {
    id: '2026-11-24-3',
    date: '2026-11-24',
    title: 'Ajustes no cardápio e no painel',
    items: [
      {
        title: 'Fotos do cardápio no celular',
        text: 'Em alguns itens com descrição maior, a foto cobria o começo do nome do produto no celular do cliente. Agora a foto fica no tamanho certo.'
      },
      {
        title: 'Preço com "R$" e milhar',
        text: 'No cadastro do item e dos adicionais, o preço pode ser digitado como "R$ 12,50" ou "1.200,00" sem dar "preço inválido".'
      },
      {
        title: 'Acompanhamento do pedido mais leve',
        text: 'A página em que o cliente acompanha o pedido marca a última etapa como feita e para de atualizar quando o pedido é concluído ou cancelado, poupando a internet do cliente.'
      },
      {
        title: 'Menu lateral em telas menores',
        text: 'Em notebooks pequenos e tablets, o botão de recolher o menu ficava cortado. Agora cabe inteiro.'
      }
    ]
  },
  {
    id: '2026-11-24-2',
    date: '2026-11-24',
    title: 'Mais vendas e clientes voltando',
    items: [
      {
        title: 'Mensagem pronta no funil',
        text: 'No Funil de vendas, cada contato tem o botão Mensagem: o texto já vem pronto pela etapa do contato e abre direto no WhatsApp. Com o Leo ligado, ele escreve a mensagem usando a sua anotação. Quem estava em Novo passa sozinho para Em contato.'
      },
      {
        title: 'Avaliação junto com o "Pedido entregue"',
        text: 'A mensagem de pedido entregue ou retirada feita agora traz o link para o cliente dar a nota. Quem já recebeu esse pedido não recebe de novo pela automação de avaliação.'
      },
      {
        title: 'Formas de pagamento da loja',
        text: 'Em Pagamentos, marque o que a loja aceita (Pix, cartão, dinheiro) e os detalhes, como bandeiras e vale-refeição. O cardápio mostra só o que você aceita e o robô do WhatsApp responde com essa lista.'
      },
      {
        title: 'Cupom de primeira compra',
        text: 'Em Cupons, marque "Só na primeira compra": o cardápio mostra o cupom para o cliente novo, e quem já pediu na loja não consegue usar.'
      },
      {
        title: 'Comanda por setor (opcional)',
        text: 'Na Impressora, além da comanda única de sempre, dá para separar por setor: a cozinha recebe só a comida, o bar só as bebidas, e, se quiser, sai também a comanda completa.'
      },
      {
        title: 'Nina, de fidelização',
        text: 'A Nina chegou na Equipe de IA: mostra quem sumiu, quem pediu só uma vez e sugere a ação e a mensagem para cada caso.'
      },
      {
        title: 'Lista de ignorados no funil',
        text: 'Ignorou alguém sem querer? Em "Ver os ignorados" dá para desfazer.'
      }
    ]
  },
  {
    id: '2026-11-24-1',
    date: '2026-11-24',
    title: 'Funil de vendas mais certeiro',
    items: [
      {
        title: 'Só possíveis clientes',
        text: 'No Funil de vendas, a lista de conversas do WhatsApp agora mostra só quem perguntou de cardápio, preço, entrega ou horário e ainda não pediu. Áudios, links e conversas pessoais ficam de fora.'
      },
      {
        title: 'Botão Ignorar',
        text: 'Quem não é cliente pode ser ignorado com um toque e não aparece mais na lista.'
      }
    ]
  },
  {
    id: '2026-11-23-5',
    date: '2026-11-23',
    title: 'Pix: cadastre só a sua chave',
    items: [
      {
        title: 'Pix online em breve',
        text: 'Em Pagamentos, a loja agora só cadastra a chave Pix. O Pix online, com QR Code e confirmação automática, chega com o gateway de pagamentos do Delivery das Quebradas. Até lá, quem escolhe Pix no cardápio paga na entrega ou na retirada.'
      }
    ]
  },
  {
    id: '2026-11-23-4',
    date: '2026-11-23',
    title: 'Fila de impressão',
    items: [
      {
        title: 'Veja todas as comandas e imprima de novo',
        text: 'Na nova tela Fila de impressão (menu Operação) aparecem as comandas automáticas: as que já saíram, as que estão na fila e as que deram erro, com o botão para imprimir de novo. Se alguma falhar, o menu mostra um número vermelho.'
      }
    ]
  },
  {
    id: '2026-11-23-3',
    date: '2026-11-23',
    title: 'Suporte pelo sistema, aviso no celular do cliente e cashback mais seguro',
    items: [
      {
        title: 'Suporte: abra um chamado',
        text: 'Em Configurações → Suporte, conte o que aconteceu e a equipe Delivery das Quebradas é avisada na hora. A resposta chega na mesma tela e no WhatsApp do responsável pela loja.'
      },
      {
        title: 'Aviso no celular do cliente',
        text: 'Na página de acompanhamento do pedido, o cliente toca em "Avisar no celular" e recebe uma notificação a cada etapa, mesmo com a página fechada e sem depender do WhatsApp.'
      },
      {
        title: 'Cashback só para o dono do número',
        text: 'No cardápio, o saldo de cashback aparece e pode ser usado depois que o cliente confirma o WhatsApp com um código. Ninguém mais vê ou gasta o saldo de outra pessoa só por saber o telefone dela.'
      }
    ]
  },
  {
    id: '2026-11-23-2',
    date: '2026-11-23',
    title: 'Correções: número do pedido, alarme e privacidade',
    items: [
      {
        title: 'Um número só para cada pedido',
        text: 'Com a numeração da comanda recomeçando todo dia, a página de acompanhamento, a confirmação e o Pix no WhatsApp, a mensagem do entregador e o aviso "Chegou um pedido" agora mostram o mesmo número da comanda e do PDV.'
      },
      {
        title: 'Alarme só para pedido novo',
        text: 'Mensagens como "quero acompanhar meu pedido", "cadê meu pedido?" ou "quero cancelar o pedido" não tocam mais o alarme de pedido novo.'
      },
      {
        title: 'Mais privacidade no robô',
        text: 'Quem pergunta por um pedido que não foi feito pelo próprio número não recebe mais o link nem os dados desse pedido.'
      }
    ]
  },
  {
    id: '2026-11-23-1',
    date: '2026-11-23',
    title: 'Primeiros passos, aviso de pedido entregue e impressora mais esperta',
    items: [
      {
        title: 'Primeiros passos no Início',
        text: 'Um guia com o passo a passo para deixar a loja pronta: dados, cardápio, horários, entrega, Pix, WhatsApp, impressora e mais. Cada passo abre a tela certa e fica marcado quando estiver feito.'
      },
      {
        title: '"Pedido entregue" e "Retirada feita" no WhatsApp',
        text: 'Quando o pedido vai para Entregues, o cliente recebe a mensagem certa: "Pedido entregue" na entrega e "Retirada feita" na retirada. Ligue em Avisos ao cliente.'
      },
      {
        title: 'Pausar e retomar o robô pelo painel do WhatsApp',
        text: 'No painel ao lado do WhatsApp (app do computador), pause o robô numa conversa ou em todas e retome quando quiser, também com as respostas automáticas grátis.'
      },
      {
        title: 'Impressora volta sozinha',
        text: 'Se a impressora desligar, faltar energia ou o cabo sair, as comandas saem sozinhas quando ela voltar. Se o Windows travar a impressora, o sistema avisa o que fazer.'
      },
      {
        title: 'Respostas automáticas grátis e "Acompanhar pelo WhatsApp"',
        text: 'O robô responde sem IA horário, entrega, pagamento, link do cardápio e "cadê meu pedido". Depois de pedir no cardápio, o cliente pode acompanhar o pedido pelo WhatsApp da loja.'
      }
    ]
  }
];

/** Notas que a pessoa ainda não viu: mais novas que a última vista e de depois da criação da conta. */
export function novidadesPendentes(lastSeenId: string | null, accountCreatedAt: string, all: Novidade[] = NOVIDADES) {
  const createdDay = accountCreatedAt.slice(0, 10);
  return all.filter((note) => (!lastSeenId || note.id > lastSeenId) && note.date > createdDay);
}
