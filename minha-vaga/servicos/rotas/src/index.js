// Microsserviço ROTAS
// Responsável por: rotas, veículos e viagens (catálogo de recursos).
// Dono exclusivo do banco rotas_db.
const express = require('express');
const { Pool } = require('pg');
const log = require('./log');

const PORT = process.env.PORT || 3001;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const app = express();
app.use(express.json());

// Log de cada requisição
app.use((req, res, next) => {
  const inicio = Date.now();
  res.on('finish', () => {
    log.info('requisicao', { metodo: req.method, rota: req.originalUrl, status: res.statusCode, ms: Date.now() - inicio });
  });
  next();
});

// ---------- Banco: criação das tabelas e dados fictícios ----------
async function prepararBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rotas (
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      origem TEXT NOT NULL,
      destino TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS veiculos (
      id SERIAL PRIMARY KEY,
      placa TEXT NOT NULL UNIQUE,
      modelo TEXT NOT NULL,
      capacidade INT NOT NULL CHECK (capacidade > 0)
    );
    CREATE TABLE IF NOT EXISTS viagens (
      id SERIAL PRIMARY KEY,
      rota_id INT NOT NULL REFERENCES rotas(id),
      veiculo_id INT NOT NULL REFERENCES veiculos(id),
      data_hora TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'ABERTA' CHECK (status IN ('ABERTA', 'ENCERRADA'))
    );
  `);

  const { rows } = await pool.query('SELECT COUNT(*)::int AS total FROM rotas');
  if (rows[0].total === 0) {
    log.info('inserindo dados ficticios');
    await pool.query(`
      INSERT INTO rotas (nome, origem, destino) VALUES
        ('Visita técnica - Porto Seguro', 'IFBA Eunápolis', 'Porto Seguro'),
        ('Semana de Tecnologia - Teixeira de Freitas', 'IFBA Eunápolis', 'Teixeira de Freitas'),
        ('Intercampi - Ilhéus', 'IFBA Eunápolis', 'Ilhéus');
      INSERT INTO veiculos (placa, modelo, capacidade) VALUES
        ('ABC1D23', 'Ônibus escolar', 12),
        ('XYZ9K87', 'Micro-ônibus', 8),
        ('VAN0T01', 'Van (teste de concorrência)', 2);
      INSERT INTO viagens (rota_id, veiculo_id, data_hora, status) VALUES
        (1, 1, NOW() + INTERVAL '7 days', 'ABERTA'),
        (2, 2, NOW() + INTERVAL '10 days', 'ABERTA'),
        (3, 3, NOW() + INTERVAL '3 days', 'ABERTA'),
        (1, 2, NOW() - INTERVAL '5 days', 'ENCERRADA');
    `);
  }
}

const SQL_VIAGEM = `
  SELECT v.id, v.data_hora, v.status,
         r.id AS rota_id, r.nome AS rota, r.origem, r.destino,
         ve.modelo AS veiculo, ve.placa, ve.capacidade
  FROM viagens v
  JOIN rotas r ON r.id = v.rota_id
  JOIN veiculos ve ON ve.id = v.veiculo_id`;

// ---------- Endpoints ----------
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ servico: 'rotas', status: 'UP', banco: 'UP' });
  } catch (e) {
    res.status(503).json({ servico: 'rotas', status: 'DOWN', banco: 'DOWN', erro: e.message });
  }
});

app.get('/rotas', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM rotas ORDER BY id');
    res.json(rows);
  } catch (e) { next(e); }
});

app.post('/rotas', async (req, res, next) => {
  const { nome, origem, destino } = req.body || {};
  if (!nome || !origem || !destino) {
    return res.status(400).json({ erro: 'Informe nome, origem e destino' });
  }
  try {
    const { rows } = await pool.query(
      'INSERT INTO rotas (nome, origem, destino) VALUES ($1, $2, $3) RETURNING *',
      [nome, origem, destino]
    );
    log.info('rota criada', { id: rows[0].id });
    res.status(201).json(rows[0]);
  } catch (e) { next(e); }
});

app.get('/veiculos', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM veiculos ORDER BY id');
    res.json(rows);
  } catch (e) { next(e); }
});

app.get('/viagens', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`${SQL_VIAGEM} ORDER BY v.data_hora`);
    res.json(rows);
  } catch (e) { next(e); }
});

app.get('/viagens/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erro: 'Id de viagem inválido' });
  }
  try {
    const { rows } = await pool.query(`${SQL_VIAGEM} WHERE v.id = $1`, [id]);
    if (rows.length === 0) return res.status(404).json({ erro: 'Viagem não encontrada' });
    res.json(rows[0]);
  } catch (e) { next(e); }
});

app.post('/viagens', async (req, res, next) => {
  const { rotaId, veiculoId, dataHora } = req.body || {};
  if (!rotaId || !veiculoId || !dataHora) {
    return res.status(400).json({ erro: 'Informe rotaId, veiculoId e dataHora' });
  }
  try {
    const { rows } = await pool.query(
      'INSERT INTO viagens (rota_id, veiculo_id, data_hora) VALUES ($1, $2, $3) RETURNING id',
      [rotaId, veiculoId, dataHora]
    );
    log.info('viagem criada', { id: rows[0].id });
    res.status(201).json({ id: rows[0].id });
  } catch (e) {
    if (e.code === '23503') return res.status(422).json({ erro: 'Rota ou veículo inexistente' });
    next(e);
  }
});

app.patch('/viagens/:id/encerrar', async (req, res, next) => {
  try {
    const { rowCount } = await pool.query("UPDATE viagens SET status = 'ENCERRADA' WHERE id = $1", [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ erro: 'Viagem não encontrada' });
    log.info('viagem encerrada', { id: req.params.id });
    res.json({ id: Number(req.params.id), status: 'ENCERRADA' });
  } catch (e) { next(e); }
});

// Tratamento de erro genérico
app.use((err, req, res, next) => {
  log.erro('erro inesperado', { rota: req.originalUrl, erro: err.message });
  res.status(500).json({ erro: 'Erro interno no serviço de rotas' });
});

// ---------- Inicialização (tenta até o banco ficar pronto) ----------
async function iniciar(tentativa = 1) {
  try {
    await prepararBanco();
    app.listen(PORT, () => log.info(`servico rotas ouvindo na porta ${PORT}`));
  } catch (e) {
    log.erro('banco indisponivel, nova tentativa em 3s', { tentativa, erro: e.message });
    setTimeout(() => iniciar(tentativa + 1), 3000);
  }
}
iniciar();
