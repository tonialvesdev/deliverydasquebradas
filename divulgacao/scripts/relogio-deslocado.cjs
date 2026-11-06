// Só para preparar a conta de demonstração do vídeo: faz o servidor temporário achar que está N dias no passado.
// Assim os pedidos antigos passam pelo código real e o CRM calcula sozinho "Recorrente", "Em risco" etc.
const dias = Number(process.env.MP_DIAS_ATRAS || 0);
if (dias > 0) {
  const deslocamento = dias * 86_400_000;
  const DataReal = Date;
  class DataDeslocada extends DataReal {
    constructor(...args) {
      if (args.length === 0) super(DataReal.now() - deslocamento);
      else super(...args);
    }
    static now() {
      return DataReal.now() - deslocamento;
    }
  }
  globalThis.Date = DataDeslocada;
}
