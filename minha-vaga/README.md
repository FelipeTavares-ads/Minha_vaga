# Minha Vaga: reserva de assentos no transporte acadêmico

Projeto semestral da disciplina **Sistemas Distribuídos** do curso de Tecnologia em Análise e Desenvolvimento de Sistemas do IFBA, Campus Eunápolis.

O Minha Vaga é uma aplicação web baseada em **microsserviços**. Ela permite consultar as viagens acadêmicas (visitas técnicas, eventos, intercampi), reservar um assento, cancelar a reserva e acompanhar o histórico e as confirmações. O sistema impede que o mesmo assento, ou a última vaga de uma viagem, seja confirmado duas vezes. Todos os dados são fictícios.

**Equipe:** Felipe Tavares (Reservas, Docker Compose e gateway), Anderson Cardim (Rotas e interface React) e Cleiton (Avisos, RabbitMQ, logs e testes).

---

## 1. Arquitetura

```mermaid
flowchart LR
    U[Navegador<br/>Interface React] -->|HTTP| G[API Gateway<br/>Nginx :8080]
    G -->|/api/rotas| R[Rotas<br/>Node/Express :3001]
    G -->|/api/reservas| S[Reservas<br/>Node/Express :3002]
    G -->|/api/avisos| A[Avisos<br/>Node/Express :3003]
    S -->|REST síncrono<br/>GET /viagens/:id<br/>timeout 3s| R
    S -->|publica AssentoReservado<br/>ReservaCancelada| Q[(RabbitMQ<br/>exchange reservas.eventos<br/>fila avisos.reservas)]
    Q -->|consome assíncrono| A
    R --- DB1[(rotas_db)]
    S --- DB2[(reservas_db)]
    A --- DB3[(avisos_db)]
```

| Componente | Tecnologia | Papel |
|---|---|---|
| Gateway | Nginx | Ponto único de entrada: serve a interface React e encaminha `/api/<serviço>/...` ao microsserviço certo |
| Rotas | Node.js + Express | Catálogo de rotas, veículos e viagens (com a capacidade de cada uma) |
| Reservas | Node.js + Express | Operação principal: reservar e cancelar assentos, regra de concorrência e publicação de eventos |
| Avisos | Node.js + Express | Consome eventos da fila e registra confirmações e avisos |
| PostgreSQL | PostgreSQL 16 | Um servidor com **3 bancos separados**, um por serviço |
| RabbitMQ | RabbitMQ 3.13 | Fila de mensagens para a comunicação assíncrona |

Cada componente roda no **seu próprio contêiner** e pode ser parado ou reiniciado sem reiniciar os outros.

---

## 2. Como executar

### Pré-requisitos
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (no Windows, com WSL 2 ativado) ou Docker Engine com o plugin Compose
- Git
- Node.js 18 ou mais novo (só para rodar o script de teste de concorrência)
- Uns 2 GB de RAM livres para os contêineres

### Subir tudo
```bash
git clone <URL-DO-REPOSITORIO>
cd minha-vaga
# opcional: copiar as variáveis de exemplo
cp .env.example .env
docker compose up -d --build
```

Na primeira vez o build demora alguns minutos. Para acompanhar:
```bash
docker compose ps          # todos devem aparecer como "running" / "healthy"
docker compose logs -f     # logs de todos os serviços
```

### Endereços
| O quê | URL |
|---|---|
| Interface web | http://localhost:8080 |
| Painel do RabbitMQ | http://localhost:15672 (usuário `minhavaga`, senha `minhavaga123`) |
| Health checks | http://localhost:8080/api/rotas/health · `/api/reservas/health` · `/api/avisos/health` |

### Parar
```bash
docker compose down        # para e remove os contêineres (os dados ficam nos volumes)
docker compose down -v     # para e APAGA os dados (volta ao estado inicial)
```

### Dados fictícios iniciais
O serviço Rotas cria estes dados na primeira execução:

| Viagem | Rota | Veículo | Lugares | Status |
|---|---|---|---|---|
| 1 | Visita técnica: Porto Seguro | Ônibus escolar | 12 | ABERTA |
| 2 | Semana de Tecnologia: Teixeira de Freitas | Micro-ônibus | 8 | ABERTA |
| 3 | Intercampi: Ilhéus | **Van de teste** | **2** | ABERTA |
| 4 | Visita técnica: Porto Seguro (passada) | Micro-ônibus | 8 | ENCERRADA |

A viagem 3 tem só 2 lugares, de propósito, para facilitar o teste de concorrência da última vaga.

---

## 3. Serviços e endpoints

Todos os endpoints podem ser acessados pelo gateway (`http://localhost:8080/api/<serviço>/...`) ou direto na porta do serviço. O arquivo [`scripts/testes.http`](scripts/testes.http) tem requisições prontas.

### Rotas: porta 3001, banco `rotas_db`
| Método | Endpoint | Descrição |
|---|---|---|
| GET | `/health` | Saúde do serviço e do banco |
| GET | `/rotas` | Lista as rotas |
| POST | `/rotas` | Cria uma rota `{ nome, origem, destino }` |
| GET | `/veiculos` | Lista os veículos |
| GET | `/viagens` | Lista as viagens com rota, veículo e capacidade |
| GET | `/viagens/:id` | Detalhe de uma viagem (**usado pelo serviço Reservas**) |
| POST | `/viagens` | Cria uma viagem `{ rotaId, veiculoId, dataHora }` |
| PATCH | `/viagens/:id/encerrar` | Encerra a viagem para novas reservas |

Tabelas: `rotas`, `veiculos`, `viagens`.

### Reservas: porta 3002, banco `reservas_db`
| Método | Endpoint | Descrição | Respostas |
|---|---|---|---|
| GET | `/health` | Banco, conexão com o RabbitMQ e eventos pendentes | 200 / 503 |
| POST | `/reservas` | Cria uma reserva `{ viagemId, assento, passageiro }` | 201, 400, 404, 409, 422, 503 |
| GET | `/reservas?passageiro=&viagemId=` | Histórico de reservas | 200 |
| GET | `/reservas/:id` | Detalhe de uma reserva | 200 / 404 |
| DELETE | `/reservas/:id` | Cancela a reserva e libera o assento | 200 / 404 |
| GET | `/viagens/:id/assentos` | Assentos ocupados de uma viagem | 200 |

Tabelas: `reservas`, `ocupacao_viagem` e `outbox`.

### Avisos: porta 3003, banco `avisos_db`
| Método | Endpoint | Descrição |
|---|---|---|
| GET | `/health` | Saúde do banco e do consumidor da fila |
| GET | `/avisos?passageiro=` | Confirmações e avisos já processados |

Tabelas: `avisos` e `eventos_processados`.

> **Responsabilidade pelos dados (R3):** cada serviço só tem a string de conexão do **próprio** banco. Nenhum serviço lê ou escreve tabelas de outro. O Reservas obtém a capacidade da viagem pela API do Rotas, e o Avisos recebe os dados da reserva pelo evento.

---

## 4. Fluxo principal (comunicação síncrona)

1. O usuário escolhe um assento na interface, que envia `POST /api/reservas/reservas` ao gateway.
2. O gateway encaminha a requisição ao serviço **Reservas**.
3. O Reservas chama `GET http://rotas:3001/viagens/{id}` no serviço **Rotas**, por HTTP/JSON e com **timeout de 3 segundos**.
4. Os erros viram códigos HTTP coerentes:
   - viagem inexistente: `404`
   - viagem encerrada ou assento fora da capacidade: `422`
   - Rotas fora do ar ou sem resposta: `503` com a mensagem *"Serviço de rotas indisponível. Tente novamente em instantes."*
5. Com a viagem válida, o Reservas grava a reserva numa transação protegida contra concorrência (seção 6) e responde `201 Created`.

---

## 5. Evento assíncrono

| Item | Valor |
|---|---|
| Eventos | `AssentoReservado` (routing key `reserva.criada`) e `ReservaCancelada` (`reserva.cancelada`) |
| Produtor | Serviço Reservas |
| Exchange | `reservas.eventos` (tipo *topic*, durável) |
| Fila | `avisos.reservas` (durável, ligada com `reserva.*`) |
| Consumidor | Serviço Avisos |

Exemplo de mensagem:
```json
{
  "eventId": "6f1c9a1e-3b0d-4c0e-9f7a-2b8d5e1c4a90",
  "tipo": "AssentoReservado",
  "reservaId": 12,
  "viagemId": 1,
  "rota": "Visita técnica - Porto Seguro",
  "dataHoraViagem": "2026-12-14T16:00:00.000Z",
  "assento": 5,
  "passageiro": "Felipe Tavares",
  "dataHora": "2026-12-07T16:30:00.000Z"
}
```

**Garantias de entrega**

- **Transactional outbox:** a reserva e o evento são gravados na mesma transação, o evento na tabela `outbox`. Um laço no Reservas publica os eventos pendentes a cada 2 segundos. Se o RabbitMQ estiver fora do ar, a reserva continua funcionando e o evento é enviado quando ele voltar. Nenhum evento se perde.
- **Mensagens persistentes, fila durável e publisher confirms:** o evento só é marcado como publicado depois que o RabbitMQ confirma o recebimento.
- **Ack manual no consumidor:** o Avisos só retira a mensagem da fila depois de gravar o aviso no banco. Se ele cair no meio, a mensagem volta para a fila.
- **Idempotência:** o `eventId` é gravado em `eventos_processados`. Uma mensagem repetida é ignorada, sem gerar aviso duplicado.

---

## 6. Concorrência (R6)

**Recurso limitado:** os assentos de uma viagem, principalmente a última vaga.

**Regra:** duas solicitações simultâneas para o mesmo assento, ou para a última vaga, nunca são confirmadas juntas. Uma recebe `201` e a outra `409 Conflict`.

O controle fica no PostgreSQL (`reservas_db`), dentro de **uma única transação**:

1. **Atualização atômica do contador de ocupação**
   ```sql
   UPDATE ocupacao_viagem SET ocupados = ocupados + 1
   WHERE viagem_id = $1 AND ocupados < capacidade
   RETURNING ocupados;
   ```
   O `UPDATE` trava a linha da viagem. Uma segunda transação simultânea espera a primeira terminar e enxerga o valor já atualizado. Se nenhuma linha for alterada, a viagem está lotada e a resposta é `409`.
2. **Índice único parcial**
   ```sql
   CREATE UNIQUE INDEX ux_assento_ativo ON reservas (viagem_id, assento) WHERE status = 'ATIVA';
   ```
   O próprio banco recusa uma segunda reserva ativa do mesmo assento (erro `23505`, convertido em `409`). Nesse caso a transação é desfeita e o contador volta ao valor anterior.

Teste automatizado: [`scripts/teste-concorrencia.js`](scripts/teste-concorrencia.js).

---

## 7. Tolerância a falhas (R5)

| Situação | Comportamento |
|---|---|
| **Avisos** fora do ar | Reservar e cancelar continuam funcionando. Os eventos ficam na fila `avisos.reservas`, e a interface mostra "Serviço de avisos indisponível". Quando o Avisos volta, ele processa tudo que estava pendente. |
| **RabbitMQ** fora do ar | As reservas continuam sendo gravadas, e os eventos esperam na tabela `outbox` até a fila voltar. |
| **Rotas** fora do ar | O Reservas responde `503` com mensagem clara depois de 3 s de timeout, e o restante continua ativo. |
| Serviço reiniciado | O gateway resolve o DNS do Docker a cada 5 s, então volta a encaminhar sozinho. Os serviços ficam tentando reconectar ao banco e ao RabbitMQ. |
| Mensagem duplicada | É ignorada pela tabela `eventos_processados`. |

## 8. Observabilidade (R9)

- `GET /health` em cada serviço, além de `GET /health` no gateway. Os health checks do Reservas e do Avisos também mostram o estado da conexão com o RabbitMQ e a quantidade de eventos pendentes.
- Logs em JSON, com uma linha por evento: requisições (método, rota, status, tempo), reservas criadas e recusadas, eventos publicados e processados, e erros. Para ver:
  ```bash
  docker compose logs -f reservas avisos
  ```
- A interface mostra no topo o status de cada serviço, atualizado a cada 5 s.
- O painel do RabbitMQ (http://localhost:15672) mostra as mensagens na fila.

---

## 9. Testes obrigatórios

O roteiro completo, com comandos e espaço para as evidências, está em [`docs/roteiro-testes.md`](docs/roteiro-testes.md). Resumo:

| # | Cenário | Comando principal | Resultado esperado |
|---|---|---|---|
| 1 | Integração | `POST /api/reservas/reservas` | Reservas consulta Rotas pela rede e responde `201` |
| 2 | Falha isolada | `docker compose stop avisos` e depois reservar | A reserva continua sendo confirmada |
| 3 | Recuperação | `docker compose start avisos` | Os avisos pendentes são processados, sem perda e sem duplicação |
| 4 | Concorrência | `node scripts/teste-concorrencia.js 3 2 5` | 1 confirmada e as outras `409` |
| 5 | Independência | `docker compose restart rotas` | Os outros serviços seguem ativos, e as reservas recebem `503` só durante o reinício |
| 6 | Persistência | `docker compose down` e depois `up -d` | As reservas e os avisos continuam lá |

---

## 10. Estrutura do repositório

```
minha-vaga/
├── docker-compose.yml        # sobe os 6 contêineres
├── .env.example              # variáveis de exemplo (sem credenciais reais)
├── db/init.sql               # cria os 3 bancos (um por serviço)
├── gateway/                  # Nginx: API Gateway + build da interface
├── frontend/                 # Interface React (Vite)
├── servicos/
│   ├── rotas/                # Microsserviço Rotas
│   ├── reservas/             # Microsserviço Reservas (concorrência + outbox)
│   └── avisos/               # Microsserviço Avisos (consumidor RabbitMQ)
├── scripts/
│   ├── teste-concorrencia.js # teste de reservas simultâneas
│   └── testes.http           # requisições prontas
└── docs/
    ├── roteiro-testes.md     # roteiro e evidências dos 6 testes
    └── relatorio-tecnico.md  # decisões, dificuldades e limitações
```

## 11. Decisões de arquitetura

- **Node.js + Express:** é leve, roda bem num notebook com pouca memória, e a equipe usa a mesma linguagem no front e no back.
- **Um servidor PostgreSQL com 3 bancos:** economiza memória e mesmo assim cumpre o R3, porque cada serviço só acessa o seu banco.
- **Nginx como gateway:** é simples e ainda serve a interface React, então não precisa de mais um contêiner.
- **Outbox em vez de publicar direto:** garante que nenhuma reserva fique sem evento, mesmo com o RabbitMQ fora do ar.
- **Concorrência resolvida no banco:** é mais confiável do que uma checagem no código (`SELECT` seguido de `INSERT`), que deixaria uma janela para condição de corrida.

## 12. Limitações conhecidas

- Não há autenticação: o passageiro se identifica só pelo nome ou matrícula, porque o foco do trabalho é a arquitetura distribuída.
- O cadastro de rotas e viagens é feito pela API, sem tela administrativa.
- Os avisos são apenas registrados no banco, sem envio real de e-mail ou WhatsApp.
- O PostgreSQL e o RabbitMQ rodam em uma única instância cada, sem replicação.
