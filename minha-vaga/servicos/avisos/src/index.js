// Microsserviço AVISOS
// Responsável por: consumir os eventos de reserva (RabbitMQ) e registrar as confirmações/avisos.
// Dono exclusivo do banco avisos_db (tabelas avisos e eventos_processados).
const express = require('express');
const amqp = require('amqplib');
const { Pool } = require('pg');
const log = require('./log');

const PORT = process.env.PORT || 3003;
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@rabbitmq:5672';
const EXCHANGE = 'reservas.eventos';
const FILA = 'avisos.reservas';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let consumindo = false;

// ---------- Banco ----------
async function prepararBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS avisos (
      id SERIAL PRIMARY KEY,
      event_id UUID NOT NULL,
      tipo TEXT NOT NULL,
      reserva_id INT NOT NULL,
      passageiro TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      processado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    -- IDEMPOTÊNCIA: cada evento só é processado uma vez, mesmo que chegue repetido.
    CREATE TABLE IF NOT EXISTS eventos_processados (
      event_id UUID PRIMARY KEY,
      processado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function montarMensagem(ev) {
  if (ev.tipo === 'AssentoReservado') {
    const quando = ev.dataHoraViagem ? new Date(ev.dataHoraViagem).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '';
    return `Reserva #${ev.reservaId} confirmada: ${ev.passageiro}, assento ${ev.assento} na viagem "${ev.rota || ev.viagemId}"${quando ? ` em ${quando}` : ''}.`;
  }
  if (ev.tipo === 'ReservaCancelada') {
    return `Reserva #${ev.reservaId} cancelada: o assento ${ev.assento} foi liberado.`;
  }
  return `Evento ${ev.tipo} recebido.`;
}

// Processa um evento dentro de uma transação: grava o aviso e marca o evento como processado.
async function processar(ev) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const novo = await cliente.query(
      'INSERT INTO eventos_processados (event_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id',
      [ev.eventId]
    );
    if (novo.rowCount === 0) {
      await cliente.query('ROLLBACK');
      log.aviso('evento duplicado ignorado', { eventId: ev.eventId, tipo: ev.tipo });
      return;
    }
    await cliente.query(
      'INSERT INTO avisos (event_id, tipo, reserva_id, passageiro, mensagem) VALUES ($1, $2, $3, $4, $5)',
      [ev.eventId, ev.tipo, ev.reservaId, ev.passageiro, montarMensagem(ev)]
    );
    await cliente.query('COMMIT');
    log.info('evento processado', { eventId: ev.eventId, tipo: ev.tipo, reservaId: ev.reservaId });
  } catch (e) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* ignorar */ }
    throw e;
  } finally {
    cliente.release();
  }
}

// ---------- Consumidor RabbitMQ (com reconexão automática) ----------
let reconexaoAgendada = false;
function agendarReconexao() {
  if (reconexaoAgendada) return;
  reconexaoAgendada = true;
  setTimeout(() => { reconexaoAgendada = false; consumir(); }, 3000);
}

async function consumir() {
  try {
    const conexao = await amqp.connect(RABBITMQ_URL);
    conexao.on('error', (e) => log.erro('erro na conexao rabbitmq', { erro: e.message }));
    conexao.on('close', () => {
      consumindo = false;
      log.aviso('conexao com rabbitmq perdida; reconectando em 3s');
      agendarReconexao();
    });

    const canal = await conexao.createChannel();
    await canal.assertExchange(EXCHANGE, 'topic', { durable: true });
    await canal.assertQueue(FILA, { durable: true });
    await canal.bindQueue(FILA, EXCHANGE, 'reserva.*');
    await canal.prefetch(10);

    const { messageCount } = await canal.checkQueue(FILA);
    log.info('consumidor conectado', { fila: FILA, mensagensPendentes: messageCount });
    consumindo = true;

    await canal.consume(FILA, async (msg) => {
      if (!msg) return;
      let ev;
      try {
        ev = JSON.parse(msg.content.toString());
      } catch (e) {
        log.erro('mensagem invalida descartada', { conteudo: msg.content.toString() });
        return canal.ack(msg);
      }
      try {
        await processar(ev);
        canal.ack(msg); // só confirma depois de gravar no banco
      } catch (e) {
        log.erro('falha ao processar evento; volta para a fila', { eventId: ev.eventId, erro: e.message });
        setTimeout(() => { try { canal.nack(msg, false, true); } catch (_) { /* canal fechado: o RabbitMQ devolve a mensagem sozinho */ } }, 2000);
      }
    }, { noAck: false });
  } catch (e) {
    consumindo = false;
    log.erro('rabbitmq indisponivel; nova tentativa em 3s', { erro: e.message });
    agendarReconexao();
  }
}

// ---------- API HTTP ----------
const app = express();
app.use(express.json());

app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    log.info('requisicao', { metodo: req.method, rota: req.originalUrl, status: res.statusCode, ms: Date.now() - inicio });
  });
  next();
});

app.get('/health', async (req, res) => {
  let banco = 'UP';
  try { await pool.query('SELECT 1'); } catch (e) { banco = 'DOWN'; }
  const ok = banco === 'UP' && consumindo;
  res.status(ok ? 200 : 503).json({ servico: 'avisos', status: ok ? 'UP' : 'DOWN', banco, consumidorRabbitmq: consumindo ? 'UP' : 'DOWN' });
});

app.get('/avisos', async (req, res, next) => {
  const valores = [];
  let where = '';
  if (req.query.passageiro) { valores.push(req.query.passageiro); where = 'WHERE LOWER(passageiro) = LOWER($1)'; }
  try {
    const { rows } = await pool.query(`SELECT * FROM avisos ${where} ORDER BY processado_em DESC LIMIT 100`, valores);
    res.json(rows);
  } catch (e) { next(e); }
});

app.use((err, req, res, next) => {
  log.erro('erro inesperado', { rota: req.originalUrl, erro: err.message });
  res.status(500).json({ erro: 'Erro interno no serviço de avisos' });
});

async function iniciar(tentativa = 1) {
  try {
    await prepararBanco();
    app.listen(PORT, () => log.info(`servico avisos ouvindo na porta ${PORT}`));
    consumir();
  } catch (e) {
    log.erro('banco indisponivel, nova tentativa em 3s', { tentativa, erro: e.message });
    setTimeout(() => iniciar(tentativa + 1), 3000);
  }
}
iniciar();
