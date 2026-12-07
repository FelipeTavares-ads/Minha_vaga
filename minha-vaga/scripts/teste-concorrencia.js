// Teste de CONCORRÊNCIA: dispara várias reservas AO MESMO TEMPO para o mesmo assento.
// Resultado esperado: apenas UMA resposta 201 (confirmada); as outras 409 (conflito).
//
// Uso:  node scripts/teste-concorrencia.js [viagemId] [assento] [quantidade]
// Ex.:  node scripts/teste-concorrencia.js 3 2 5
// (a viagem 3 usa a van de teste, com apenas 2 lugares)

const BASE = process.env.BASE_URL || 'http://localhost:8080/api/reservas';
const viagemId = Number(process.argv[2] || 3);
const assento = Number(process.argv[3] || 2);
const quantidade = Number(process.argv[4] || 2);

async function reservar(i) {
  const passageiro = `Teste Concorrencia ${i}`;
  const r = await fetch(`${BASE}/reservas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ viagemId, assento, passageiro }),
  });
  const corpo = await r.json().catch(() => ({}));
  return { passageiro, status: r.status, resposta: corpo.erro || `reserva #${corpo.id} confirmada` };
}

(async () => {
  console.log(`Enviando ${quantidade} reservas simultâneas: viagem ${viagemId}, assento ${assento}\n`);
  const resultados = await Promise.all(Array.from({ length: quantidade }, (_, i) => reservar(i + 1)));
  console.table(resultados);
  const confirmadas = resultados.filter((r) => r.status === 201).length;
  console.log(`\nConfirmadas: ${confirmadas} | Recusadas: ${resultados.length - confirmadas}`);
  console.log(confirmadas <= 1 ? 'OK: a regra impediu a dupla confirmação.' : 'FALHA: mais de uma reserva confirmada!');
})().catch((e) => { console.error('Erro ao executar o teste:', e.message); process.exit(1); });
