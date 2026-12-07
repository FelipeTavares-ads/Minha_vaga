// Todas as chamadas passam pelo API Gateway (Nginx) em /api/<servico>/...
async function chamar(url, opcoes = {}) {
  let resposta;
  try {
    resposta = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      ...opcoes,
    });
  } catch (e) {
    throw new Error('Não foi possível falar com o servidor. Verifique se os serviços estão rodando.');
  }
  let corpo = null;
  try { corpo = await resposta.json(); } catch (_) { /* resposta sem JSON */ }
  if (!resposta.ok) {
    const msg = (corpo && corpo.erro) || (resposta.status >= 502 ? 'Serviço indisponível no momento' : `Erro ${resposta.status}`);
    const erro = new Error(msg);
    erro.status = resposta.status;
    throw erro;
  }
  return corpo;
}

const q = (passageiro) => `passageiro=${encodeURIComponent(passageiro)}`;

export const api = {
  viagens: () => chamar('/api/rotas/viagens'),
  assentosOcupados: (viagemId) => chamar(`/api/reservas/viagens/${viagemId}/assentos`),
  reservar: (dados) => chamar('/api/reservas/reservas', { method: 'POST', body: JSON.stringify(dados) }),
  minhasReservas: (passageiro) => chamar(`/api/reservas/reservas?${q(passageiro)}`),
  cancelar: (id) => chamar(`/api/reservas/reservas/${id}`, { method: 'DELETE' }),
  avisos: (passageiro) => chamar(`/api/avisos/avisos?${q(passageiro)}`),
  saude: async (servico) => {
    try {
      const r = await fetch(`/api/${servico}/health`, { signal: AbortSignal.timeout(4000) });
      return r.ok ? 'UP' : 'DOWN';
    } catch (_) {
      return 'DOWN';
    }
  },
};
