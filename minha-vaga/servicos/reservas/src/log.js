// Log simples em JSON (uma linha por evento), visível em `docker compose logs`
const SERVICO = process.env.SERVICE_NAME || 'reservas';

function escrever(nivel, mensagem, dados = {}) {
  const linha = { hora: new Date().toISOString(), servico: SERVICO, nivel, mensagem, ...dados };
  (nivel === 'ERRO' ? console.error : console.log)(JSON.stringify(linha));
}

module.exports = {
  info: (m, d) => escrever('INFO', m, d),
  aviso: (m, d) => escrever('AVISO', m, d),
  erro: (m, d) => escrever('ERRO', m, d),
};
