// Comunicação SÍNCRONA (HTTP/REST) com o microsserviço Rotas.
// Usa timeout para que uma falha em Rotas não deixe a requisição presa.
const log = require('./log');

const ROTAS_URL = process.env.ROTAS_URL || 'http://rotas:3001';
const TIMEOUT_MS = Number(process.env.ROTAS_TIMEOUT_MS || 3000);

class ErroRotas extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

async function buscarViagem(viagemId) {
  const url = `${ROTAS_URL}/viagens/${encodeURIComponent(viagemId)}`;
  let resposta;
  try {
    resposta = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const motivo = e.name === 'TimeoutError' ? `sem resposta em ${TIMEOUT_MS} ms (timeout)` : e.message;
    log.erro('falha ao consultar servico rotas', { url, motivo });
    throw new ErroRotas(503, 'Serviço de rotas indisponível. Tente novamente em instantes.');
  }

  if (resposta.status === 404) throw new ErroRotas(404, 'Viagem não encontrada');
  if (resposta.status === 400) throw new ErroRotas(400, 'Id de viagem inválido');
  if (!resposta.ok) {
    log.erro('servico rotas respondeu com erro', { url, status: resposta.status });
    throw new ErroRotas(502, 'Serviço de rotas respondeu com erro');
  }
  return resposta.json();
}

module.exports = { buscarViagem, ErroRotas };
