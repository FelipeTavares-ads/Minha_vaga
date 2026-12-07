// Comunicação ASSÍNCRONA: publica no RabbitMQ os eventos gravados na tabela `outbox`.
//
// Padrão "Transactional Outbox": a reserva e o evento são gravados na MESMA transação.
// Este laço publica o que ainda não foi enviado. Assim, se o RabbitMQ estiver fora do ar,
// a reserva continua funcionando e o evento é enviado quando a fila voltar.
const amqp = require('amqplib');
const log = require('./log');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672';
const EXCHANGE = 'reservas.eventos';
const INTERVALO_MS = 2000;

let conexao = null;
let canal = null;
let rabbitOk = false;

async function conectar() {
  conexao = await amqp.connect(RABBITMQ_URL);
  conexao.on('close', () => {
    log.aviso('conexao com rabbitmq fechada');
    rabbitOk = false;
    conexao = null;
    canal = null;
  });
  conexao.on('error', (e) => log.erro('erro na conexao rabbitmq', { erro: e.message }));
  canal = await conexao.createConfirmChannel();
  await canal.assertExchange(EXCHANGE, 'topic', { durable: true });
  rabbitOk = true;
  log.info('conectado ao rabbitmq', { exchange: EXCHANGE });
}

function publicar(routingKey, conteudo) {
  return new Promise((resolve, reject) => {
    canal.publish(
      EXCHANGE,
      routingKey,
      Buffer.from(JSON.stringify(conteudo)),
      { persistent: true, contentType: 'application/json', messageId: conteudo.eventId },
      (erro) => (erro ? reject(erro) : resolve())
    );
  });
}

async function enviarPendentes(pool) {
  if (!canal) await conectar();
  const { rows } = await pool.query(
    'SELECT id, event_id, tipo, payload FROM outbox WHERE publicado_em IS NULL ORDER BY id LIMIT 50'
  );
  for (const ev of rows) {
    const routingKey = ev.tipo === 'AssentoReservado' ? 'reserva.criada' : 'reserva.cancelada';
    await publicar(routingKey, { eventId: ev.event_id, tipo: ev.tipo, ...ev.payload });
    await pool.query('UPDATE outbox SET publicado_em = NOW() WHERE id = $1', [ev.id]);
    log.info('evento publicado', { tipo: ev.tipo, eventId: ev.event_id });
  }
}

function iniciarPublicador(pool) {
  const ciclo = async () => {
    try {
      await enviarPendentes(pool);
    } catch (e) {
      rabbitOk = false;
      log.erro('nao foi possivel publicar eventos agora; nova tentativa em breve', { erro: e.message });
      if (conexao) { try { await conexao.close(); } catch (_) { /* ignorar */ } }
      conexao = null;
      canal = null;
    } finally {
      setTimeout(ciclo, INTERVALO_MS);
    }
  };
  ciclo();
}

module.exports = { iniciarPublicador, rabbitConectado: () => rabbitOk };
