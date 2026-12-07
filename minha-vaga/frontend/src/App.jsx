import { useEffect, useState, useCallback } from 'react';
import { api } from './api';

function lerNome() {
  try { return localStorage.getItem('minhavaga.passageiro') || ''; } catch (_) { return ''; }
}
function salvarNome(nome) {
  try { localStorage.setItem('minhavaga.passageiro', nome); } catch (_) { /* sem armazenamento */ }
}
const dataBR = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function StatusServicos() {
  const [status, setStatus] = useState({});
  useEffect(() => {
    const checar = async () => {
      const [rotas, reservas, avisos] = await Promise.all(['rotas', 'reservas', 'avisos'].map(api.saude));
      setStatus({ rotas, reservas, avisos });
    };
    checar();
    const t = setInterval(checar, 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="status">
      {['rotas', 'reservas', 'avisos'].map((s) => (
        <span key={s} className={`pill ${status[s] === 'UP' ? 'up' : status[s] ? 'down' : ''}`}>
          {s}: {status[s] || '...'}
        </span>
      ))}
    </div>
  );
}

function MapaAssentos({ viagem, passageiro, aoReservar }) {
  const [ocupados, setOcupados] = useState([]);
  const [msg, setMsg] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await api.assentosOcupados(viagem.id);
      setOcupados(r.ocupados);
    } catch (e) {
      setMsg({ tipo: 'erro', texto: e.message });
    }
  }, [viagem.id]);

  useEffect(() => { carregar(); }, [carregar]);

  const reservar = async (assento) => {
    if (!passageiro.trim()) {
      setMsg({ tipo: 'erro', texto: 'Digite seu nome ou matrícula no topo da página antes de reservar.' });
      return;
    }
    setEnviando(true);
    setMsg(null);
    try {
      const r = await api.reservar({ viagemId: viagem.id, assento, passageiro });
      setMsg({ tipo: 'ok', texto: `Reserva #${r.id} confirmada: assento ${r.assento}.` });
      aoReservar();
    } catch (e) {
      setMsg({ tipo: 'erro', texto: e.message });
    } finally {
      setEnviando(false);
      carregar();
    }
  };

  const lugares = Array.from({ length: viagem.capacidade }, (_, i) => i + 1);
  return (
    <div className="mapa">
      <p className="legenda"><span className="seat livre" /> livre <span className="seat ocupado" /> ocupado</p>
      <div className="assentos">
        {lugares.map((n) => {
          const ocupado = ocupados.includes(n);
          return (
            <button key={n} className={`seat ${ocupado ? 'ocupado' : 'livre'}`} disabled={ocupado || enviando}
              onClick={() => reservar(n)} title={ocupado ? 'Ocupado' : `Reservar assento ${n}`}>
              {n}
            </button>
          );
        })}
      </div>
      {msg && <p className={`msg ${msg.tipo}`}>{msg.texto}</p>}
    </div>
  );
}

function Viagens({ passageiro, aoReservar }) {
  const [viagens, setViagens] = useState([]);
  const [erro, setErro] = useState(null);
  const [aberta, setAberta] = useState(null);

  useEffect(() => {
    api.viagens().then(setViagens).catch((e) => setErro(e.message));
  }, []);

  if (erro) return <p className="msg erro">{erro}</p>;
  return (
    <div className="lista">
      {viagens.map((v) => (
        <div key={v.id} className="card">
          <div className="card-topo">
            <div>
              <h3>{v.rota}</h3>
              <p>{v.origem} → {v.destino}</p>
              <p className="sub">{dataBR(v.data_hora)} · {v.veiculo} ({v.placa}) · {v.capacidade} lugares</p>
            </div>
            {v.status === 'ABERTA'
              ? <button onClick={() => setAberta(aberta === v.id ? null : v.id)}>{aberta === v.id ? 'Fechar' : 'Escolher assento'}</button>
              : <span className="pill down">Encerrada</span>}
          </div>
          {aberta === v.id && <MapaAssentos viagem={v} passageiro={passageiro} aoReservar={aoReservar} />}
        </div>
      ))}
      {viagens.length === 0 && <p>Nenhuma viagem cadastrada.</p>}
    </div>
  );
}

function MinhasReservas({ passageiro, versao }) {
  const [reservas, setReservas] = useState([]);
  const [avisos, setAvisos] = useState([]);
  const [erroReservas, setErroReservas] = useState(null);
  const [erroAvisos, setErroAvisos] = useState(null);

  const carregar = useCallback(async () => {
    if (!passageiro.trim()) return;
    api.minhasReservas(passageiro).then((r) => { setReservas(r); setErroReservas(null); }).catch((e) => setErroReservas(e.message));
    api.avisos(passageiro).then((a) => { setAvisos(a); setErroAvisos(null); })
      .catch(() => setErroAvisos('Serviço de avisos indisponível no momento. Suas reservas continuam válidas; as confirmações aparecem aqui quando ele voltar.'));
  }, [passageiro]);

  useEffect(() => { carregar(); }, [carregar, versao]);
  useEffect(() => { const t = setInterval(carregar, 5000); return () => clearInterval(t); }, [carregar]);

  const cancelar = async (id) => {
    try { await api.cancelar(id); carregar(); } catch (e) { setErroReservas(e.message); }
  };

  if (!passageiro.trim()) return <p>Digite seu nome ou matrícula no topo da página para ver suas reservas.</p>;
  return (
    <div className="duas-colunas">
      <section>
        <h2>Reservas</h2>
        {erroReservas && <p className="msg erro">{erroReservas}</p>}
        <table>
          <thead><tr><th>#</th><th>Viagem</th><th>Assento</th><th>Status</th><th>Data</th><th /></tr></thead>
          <tbody>
            {reservas.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td><td>{r.viagem_id}</td><td>{r.assento}</td>
                <td><span className={`pill ${r.status === 'ATIVA' ? 'up' : 'down'}`}>{r.status}</span></td>
                <td>{dataBR(r.criada_em)}</td>
                <td>{r.status === 'ATIVA' && <button className="secundario" onClick={() => cancelar(r.id)}>Cancelar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {reservas.length === 0 && !erroReservas && <p className="sub">Você ainda não tem reservas.</p>}
      </section>
      <section>
        <h2>Avisos</h2>
        {erroAvisos && <p className="msg alerta">{erroAvisos}</p>}
        <ul className="avisos">
          {avisos.map((a) => <li key={a.id}><span className="sub">{dataBR(a.processado_em)}</span><br />{a.mensagem}</li>)}
        </ul>
        {avisos.length === 0 && !erroAvisos && <p className="sub">Nenhum aviso ainda.</p>}
      </section>
    </div>
  );
}

export default function App() {
  const [passageiro, setPassageiro] = useState(lerNome());
  const [aba, setAba] = useState('viagens');
  const [versao, setVersao] = useState(0);

  return (
    <div className="app">
      <header>
        <div>
          <h1>Minha Vaga</h1>
          <p className="sub">Reserva de assentos no transporte acadêmico · IFBA Eunápolis</p>
        </div>
        <StatusServicos />
      </header>
      <div className="barra">
        <label>
          Seu nome ou matrícula
          <input value={passageiro} placeholder="ex.: Maria 2024001"
            onChange={(e) => { setPassageiro(e.target.value); salvarNome(e.target.value); }} />
        </label>
        <nav>
          <button className={aba === 'viagens' ? 'ativa' : 'secundario'} onClick={() => setAba('viagens')}>Viagens</button>
          <button className={aba === 'reservas' ? 'ativa' : 'secundario'} onClick={() => setAba('reservas')}>Minhas reservas</button>
        </nav>
      </div>
      <main>
        {aba === 'viagens'
          ? <Viagens passageiro={passageiro} aoReservar={() => setVersao((v) => v + 1)} />
          : <MinhasReservas passageiro={passageiro} versao={versao} />}
      </main>
    </div>
  );
}
