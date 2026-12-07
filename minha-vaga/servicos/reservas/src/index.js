// Microsserviço RESERVAS
// Responsável por: reservar e cancelar assentos, verificar disponibilidade e impedir dupla reserva.
// Dono exclusivo do banco reservas_db (tabelas reservas, ocupacao_viagem e outbox).
const express = require('express');
const crypto = require('crypto');
const { Pool } = require('pg');
const log = require('./log');
const { buscarViagem, ErroRotas } = require('./rotasClient');
const { iniciarPublicador, rabbitConectado } = require('./publicador');

const PORT = process.env.PORT || 3002;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const app = express();
app.use(express.json());

app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    log.info('requisicao', { metodo: req.method, rota: req.originalUrl, status: res.statusCode, ms: Date.now() - inicio });
  });
  next();
});

// ---------- Banco ----------
async function prepararBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS reservas (
      id SERIAL PRIMARY KEY,
      viagem_id INT NOT NULL,
      assento INT NOT NULL CHECK (assento > 0),
      passageiro TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ATIVA' CHECK (status IN ('ATIVA', 'CANCELADA')),
      criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      cancelada_em TIMESTAMPTZ
    );

    -- CONCORRÊNCIA (1): só pode existir UMA reserva ATIVA por assento de uma viagem.
    CREATE UNIQUE INDEX IF NOT EXISTS ux_assento_ativo
      ON reservas (viagem_id, assento) WHERE status = 'ATIVA';

    -- CONCORRÊNCIA (2): contador de ocupação por viagem, nunca passa da capacidade.
    CREATE TABLE IF NOT EXISTS ocupacao_viagem (
      viagem_id INT PRIMARY KEY,
      capacidade INT NOT NULL,
      ocupados INT NOT NULL DEFAULT 0,
      CHECK (ocupados >= 0 AND ocupados <= capacidade)
    );

    -- Eventos a publicar no RabbitMQ (transactional outbox)
    CREATE TABLE IF NOT EXISTS outbox (
      id SERIAL PRIMARY KEY,
      event_id UUID NOT NULL UNIQUE,
      tipo TEXT NOT NULL,
      payload JSONB NOT NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      publicado_em TIMESTAMPTZ
    );
  `);
}

// ---------- Endpoints ----------
app.get('/health', async (req, res) => {
  let banco = 'UP';
  try { await pool.query('SELECT 1'); } catch (e) { banco = 'DOWN'; }
  const { rows } = banco === 'UP'
    ? await pool.query('SELECT COUNT(*)::int AS n FROM outbox WHERE publicado_em IS NULL')
    : { rows: [{ n: null }] };
  const corpo = {
    servico: 'reservas',
    status: banco === 'UP' ? 'UP' : 'DOWN',
    banco,
    rabbitmq: rabbitConectado() ? 'UP' : 'DOWN',
    eventosPendentes: rows[0].n,
  };
  res.status(banco === 'UP' ? 200 : 503).json(corpo);
});

// Criar reserva — operação principal
app.post('/reservas', async (req, res, next) => {
  const { viagemId, assento, passageiro } = req.body || {};
  const numAssento = Number(assento);
  if (!viagemId || !Number.isInteger(numAssento) || numAssento <= 0 || !passageiro || !String(passageiro).trim()) {
    return res.status(400).json({ erro: 'Informe viagemId, assento (número inteiro positivo) e passageiro' });
  }

  // 1) Comunicação síncrona: consulta o serviço Rotas
  let viagem;
  try {
    viagem = await buscarViagem(viagemId);
  } catch (e) {
    if (e instanceof ErroRotas) return res.status(e.status).json({ erro: e.message });
    return next(e);
  }
  if (viagem.status !== 'ABERTA') {
    return res.status(422).json({ erro: 'Esta viagem não está aberta para reservas' });
  }
  if (numAssento > viagem.capacidade) {
    return res.status(422).json({ erro: `Assento inválido: o veículo tem ${viagem.capacidade} lugares` });
  }

  // 2) Transação protegida contra concorrência
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');

    await cliente.query(
      'INSERT INTO ocupacao_viagem (viagem_id, capacidade) VALUES ($1, $2) ON CONFLICT (viagem_id) DO NOTHING',
      [viagem.id, viagem.capacidade]
    );

    // Atualização atômica: só incrementa se ainda houver vaga.
    // Duas transações simultâneas ficam em fila na mesma linha; a segunda vê o valor já atualizado.
    const vaga = await cliente.query(
      `UPDATE ocupacao_viagem SET ocupados = ocupados + 1
       WHERE viagem_id = $1 AND ocupados < capacidade
       RETURNING ocupados, capacidade`,
      [viagem.id]
    );
    if (vaga.rowCount === 0) {
      await cliente.query('ROLLBACK');
      log.aviso('reserva recusada: viagem lotada', { viagemId: viagem.id, passageiro });
      return res.status(409).json({ erro: 'Viagem lotada: não há mais assentos disponíveis' });
    }

    let reserva;
    try {
      const r = await cliente.query(
        `INSERT INTO reservas (viagem_id, assento, passageiro) VALUES ($1, $2, $3)
         RETURNING id, viagem_id, assento, passageiro, status, criada_em`,
        [viagem.id, numAssento, String(passageiro).trim()]
      );
      reserva = r.rows[0];
    } catch (e) {
      if (e.code === '23505') { // violação do índice único: assento já reservado
        await cliente.query('ROLLBACK');
        log.aviso('reserva recusada: assento ja ocupado', { viagemId: viagem.id, assento: numAssento, passageiro });
        return res.status(409).json({ erro: `O assento ${numAssento} já foi reservado por outra pessoa` });
      }
      throw e;
    }

    const evento = {
      reservaId: reserva.id,
      viagemId: viagem.id,
      rota: viagem.rota,
      dataHoraViagem: viagem.data_hora,
      assento: reserva.assento,
      passageiro: reserva.passageiro,
      dataHora: new Date().toISOString(),
    };
    await cliente.query(
      'INSERT INTO outbox (event_id, tipo, payload) VALUES ($1, $2, $3)',
      [crypto.randomUUID(), 'AssentoReservado', evento]
    );

    await cliente.query('COMMIT');
    log.info('reserva criada', { reservaId: reserva.id, viagemId: viagem.id, assento: numAssento, ocupados: vaga.rows[0].ocupados });
    res.status(201).json({ ...reserva, rota: viagem.rota, dataHoraViagem: viagem.data_hora });
  } catch (e) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* ignorar */ }
    next(e);
  } finally {
    cliente.release();
  }
});

// Histórico de reservas (filtro opcional por passageiro ou viagem)
app.get('/reservas', async (req, res, next) => {
  const filtros = [];
  const valores = [];
  if (req.query.passageiro) { valores.push(req.query.passageiro); filtros.push(`LOWER(passageiro) = LOWER($${valores.length})`); }
  if (req.query.viagemId) { valores.push(req.query.viagemId); filtros.push(`viagem_id = $${valores.length}`); }
  const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  try {
    const { rows } = await pool.query(`SELECT * FROM reservas ${where} ORDER BY criada_em DESC`, valores);
    res.json(rows);
  } catch (e) { next(e); }
});

app.get('/reservas/:id', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM reservas WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ erro: 'Reserva não encontrada' });
    res.json(rows[0]);
  } catch (e) { next(e); }
});

// Assentos ocupados de uma viagem (para desenhar o mapa de assentos)
app.get('/viagens/:id/assentos', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT assento FROM reservas WHERE viagem_id = $1 AND status = 'ATIVA' ORDER BY assento",
      [req.params.id]
    );
    res.json({ viagemId: Number(req.params.id), ocupados: rows.map((r) => r.assento) });
  } catch (e) { next(e); }
});

// Cancelar reserva
app.delete('/reservas/:id', async (req, res, next) => {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const { rows } = await cliente.query(
      `UPDATE reservas SET status = 'CANCELADA', cancelada_em = NOW()
       WHERE id = $1 AND status = 'ATIVA'
       RETURNING id, viagem_id, assento, passageiro, status`,
      [req.params.id]
    );
    if (rows.length === 0) {
      await cliente.query('ROLLBACK');
      return res.status(404).json({ erro: 'Reserva não encontrada ou já cancelada' });
    }
    const reserva = rows[0];
    await cliente.query('UPDATE ocupacao_viagem SET ocupados = ocupados - 1 WHERE viagem_id = $1 AND ocupados > 0', [reserva.viagem_id]);
    await cliente.query(
      'INSERT INTO outbox (event_id, tipo, payload) VALUES ($1, $2, $3)',
      [crypto.randomUUID(), 'ReservaCancelada', {
        reservaId: reserva.id, viagemId: reserva.viagem_id, assento: reserva.assento,
        passageiro: reserva.passageiro, dataHora: new Date().toISOString(),
      }]
    );
    await cliente.query('COMMIT');
    log.info('reserva cancelada', { reservaId: reserva.id });
    res.json(reserva);
  } catch (e) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* ignorar */ }
    next(e);
  } finally {
    cliente.release();
  }
});

app.use((err, req, res, next) => {
  log.erro('erro inesperado', { rota: req.originalUrl, erro: err.message });
  res.status(500).json({ erro: 'Erro interno no serviço de reservas' });
});

async function iniciar(tentativa = 1) {
  try {
    await prepararBanco();
    iniciarPublicador(pool);
    app.listen(PORT, () => log.info(`servico reservas ouvindo na porta ${PORT}`));
  } catch (e) {
    log.erro('banco indisponivel, nova tentativa em 3s', { tentativa, erro: e.message });
    setTimeout(() => iniciar(tentativa + 1), 3000);
  }
}
iniciar();
