import { VERSAO_TERMO } from '../../utils/redeEntregadores';

/**
 * Termo do entregador da rede (versão em VERSAO_TERMO: mudar o texto exige nova versão, e todos aceitam de novo).
 * Texto de 2026-12-04 com as regras decididas pelo dono: revisar com um advogado antes de abrir a rede ao público.
 */
export function TermoDoEntregador() {
  return (
    <>
      <h2>Termo do entregador · versão {VERSAO_TERMO.split('-').reverse().join('/')}</h2>
      <h3>1. Quem somos e o que é a rede</h3>
      <p>
        O Delivery das Quebradas liga lojas do bairro a clientes e a entregadores independentes. Você não é funcionário
        da plataforma nem das lojas: escolhe quando fica online e quais entregas aceita.
      </p>
      <h3>2. Requisitos</h3>
      <p>
        Ter 18 anos ou mais. Para moto ou carro: CNH válida da categoria certa, com a observação “Exerce Atividade
        Remunerada” (EAR), e o documento do veículo (CRLV) em dia. Para bicicleta ou a pé: um documento com foto. Para
        todos: a certidão de antecedentes criminais da Polícia Federal, renovada a cada 12 meses, e uma selfie com o
        documento. Quando um documento vence, você recebe o aviso 15 dias antes; vencido, as entregas param até a
        equipe conferir o novo.
      </p>
      <h3>3. Seus dados e documentos (LGPD)</h3>
      <p>
        Usamos nome, CPF, nascimento, celular, e-mail, cidade, bairros, veículo, chave Pix e as fotos dos documentos
        para conferir sua identidade, permitir as entregas e fazer os pagamentos. As fotos ficam guardadas de forma
        criptografada e só a equipe de verificação do Delivery das Quebradas vê, com registro de quem abriu e quando. As
        lojas veem só o seu nome, a foto, o veículo e a placa. Não vendemos nem repassamos seus dados.
      </p>
      <p>
        A localização só é usada quando você estiver online ou com uma entrega em andamento, para receber ofertas
        próximas e para o cliente acompanhar a entrega. Ao ficar offline, ela deixa de ser enviada.
      </p>
      <p>
        Prazos de guarda: enquanto você estiver ativo, guardamos tudo. Cadastro recusado ou não terminado é apagado em
        90 dias. Se você excluir a conta (em “Conta”), sai na hora; as fotos dos documentos ficam guardadas por 6 meses
        (para uma eventual contestação) e o nome, o CPF e a chave Pix por 5 anos (pagamentos e obrigações fiscais).
        Depois, tudo é apagado.
      </p>
      <h3>4. Pagamentos</h3>
      <p>
        Cada entrega mostra quanto você recebe antes de aceitar. O repasse é semanal, toda quarta-feira, por Pix na
        chave do seu próprio CPF. Pedido extraviado ou entregue errado por erro seu vira débito, descontado das próximas
        entregas. Se o cliente não atender ou recusar o pedido na porta, você recebe a viagem, desde que registre a foto
        no local pelo app.
      </p>
      <h3>5. Conduta</h3>
      <p>
        Tratar lojas e clientes com respeito, seguir as leis de trânsito e não pedir nem compartilhar dados dos clientes
        fora do app. Você não tem obrigação de subir em apartamentos ou prédios: a entrega é na portaria ou no
        portão. Fraudes, documentos falsos ou reclamações graves podem levar à suspensão ou ao encerramento do
        cadastro, sempre com o motivo informado.
      </p>
    </>
  );
}
