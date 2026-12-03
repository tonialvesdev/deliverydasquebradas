import { VERSAO_TERMO } from '../../utils/redeEntregadores';

/**
 * Termo do entregador da rede (versão em VERSAO_TERMO: mudar o texto exige nova versão, e todos aceitam de novo).
 * Texto provisório para a fase de testes: revisar com um advogado antes de abrir a rede ao público.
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
        Ter 18 anos ou mais. Para moto ou carro, CNH válida da categoria certa; para moto, com a observação “Exerce
        Atividade Remunerada” (EAR). Manter os dados e documentos atualizados.
      </p>
      <h3>3. Seus dados e documentos (LGPD)</h3>
      <p>
        Usamos nome, CPF, nascimento, celular, e-mail, cidade, bairros, veículo, chave Pix e as fotos dos documentos
        para conferir sua identidade, permitir as entregas e fazer os pagamentos. As fotos ficam guardadas de forma
        criptografada e só a equipe de verificação vê, com registro de quem abriu. Não vendemos nem repassamos seus
        dados.
      </p>
      <p>
        A localização só é usada quando você estiver online ou com uma entrega em andamento, para receber ofertas
        próximas e para o cliente acompanhar a entrega. Ao ficar offline, ela deixa de ser enviada.
      </p>
      <p>
        Você pode excluir a conta a qualquer momento em “Minha conta”: o cadastro e as fotos são apagados, exceto o que
        a lei mandar guardar (por exemplo, registros de pagamentos).
      </p>
      <h3>4. Pagamentos</h3>
      <p>
        Cada entrega mostra quanto você recebe antes de aceitar. O pagamento é semanal, na chave Pix cadastrada, que
        precisa estar no seu nome.
      </p>
      <h3>5. Conduta</h3>
      <p>
        Tratar lojas e clientes com respeito, seguir as leis de trânsito e não pedir nem compartilhar dados dos clientes
        fora do app. Fraudes, documentos falsos ou reclamações graves podem levar à suspensão ou ao encerramento do
        cadastro, sempre com o motivo informado.
      </p>
    </>
  );
}
