# 🚌 Minha Vaga — Reserva de Assentos no Transporte Acadêmico

Aplicação web distribuída desenvolvida para a disciplina de **Sistemas Distribuídos** (**IFBA – Campus Eunápolis**, Curso de Tecnologia em Análise e Desenvolvimento de Sistemas).

O **Minha Vaga** substitui o controle manual de vagas (listas de papel e grupos de mensagens) por uma plataforma de reserva de assentos em deslocamentos acadêmicos (visitas técnicas, eventos e transporte entre *campi*), garantindo disponibilidade em tempo real, prevenção contra reservas duplicadas na última vaga e confirmação assíncrona.

> **Nota:** Todos os dados de rotas, veículos, viagens e passageiros utilizados no projeto são fictícios.

---

## 👥 Equipe e Responsabilidades

| Integrante | Responsabilidade Principal | Apoio |
| :--- | :--- | :--- |
| **Felipe Tavares** | Microsserviço **Reservas** (regras de concorrência, comunicação REST com Rotas e publicação de eventos) | Docker Compose e API Gateway (Nginx) |
| **Anderson Cardim** | Microsserviço **Rotas** (gestão de rotas, veículos e viagens) | Interface Web em React (Vite) |
| **Cleiton** | Microsserviço **Avisos** (consumidor RabbitMQ e idempotência) | Logs, *health checks* e roteiro de testes |

---

## 🏗️ Arquitetura do Sistema

O sistema segue uma arquitetura baseada em **microsserviços isolados**, onde cada serviço possui seu próprio banco de dados no PostgreSQL (`database-per-service`). Nenhuma aplicação acessa diretamente as tabelas de outra; toda comunicação ocorre via **HTTP/REST** (síncrona) ou **mensageria com RabbitMQ** (assíncrona).

```text
+-------------------+       +-----------------------+
|  Navegador Web    | ----> |  API Gateway (Nginx)  |
|   React (Vite)    |       |     Porta :8080       |
+-------------------+       +-----------------------+
                               |        |        |
               +---------------+        |        +---------------+
               v                        v                        v
   +-----------------------+  +-------------------+  +-----------------------+
   |   Serviço: Rotas      |  | Serviço: Reservas |  |   Serviço: Avisos     |
   |     Porta :3001       |  |    Porta :3002    |  |     Porta :3003       |
   +-----------------------+  +-------------------+  +-----------------------+
        |                          |         |                   |
        | (rotas_db)               |         | (reservas_db)     | (avisos_db)
        v                          |         v                   v
   [PostgreSQL]                    |   [PostgreSQL]        [PostgreSQL]
        ^                          |         |                   ^
        +--- GET /viagens/:id -----+         |                   |
             (REST síncrono)                 v                   |
                                      +-------------+            |
                                      |  RabbitMQ   | -----------+
                                      |   (Topic)   |  (AssentoReservado)
                                      +-------------+
```

### Tecnologias Utilizadas
* **Back-end:** Node.js com Express
* **Front-end:** React (Vite)
* **Banco de Dados:** PostgreSQL (bancos isolados: `rotas_db`, `reservas_db` e `avisos_db`)
* **Mensageria:** RabbitMQ (`exchange` tipo `topic` e fila durável)
* **API Gateway:** Nginx (proxy reverso na porta `8080`)
* **Orquestração e Persistência:** Docker e Docker Compose (com volumes persistentes)

---

## 🧩 Microsserviços e Endpoints

### 1. Rotas (`porta 3001` | banco `rotas_db`)
Gerencia o catálogo de rotas, veículos e viagens (data, horário e capacidade).
* `GET /rotas` — Lista as rotas cadastradas.
* `GET /viagens` — Lista todas as viagens disponíveis.
* `GET /viagens/:id` — Retorna detalhes, status e capacidade de uma viagem específica.
* `POST /viagens` — Cadastra uma nova viagem.
* `GET /health` — Verifica a saúde do serviço.

### 2. Reservas (`porta 3002` | banco `reservas_db`)
Gerencia a reserva e o cancelamento de assentos, valida a disponibilidade e publica eventos.
* `POST /reservas` — Cria uma nova reserva (`{ viagemId, assento, passageiro }`).
* `GET /reservas?passageiro=` — Consulta o histórico de reservas de um passageiro.
* `DELETE /reservas/:id` — Cancela uma reserva ativa.
* `GET /viagens/:id/assentos` — Lista a situação dos assentos de uma viagem.
* `GET /health` — Verifica a saúde do serviço.

### 3. Avisos (`porta 3003` | banco `avisos_db`)
Consome eventos da fila de mensageria e registra confirmações de reserva/cancelamento.
* `GET /avisos?passageiro=` — Lista as confirmações e notificações de um passageiro.
* `GET /health` — Verifica a saúde do serviço.

---

## ⚙️ Fluxos e Garantias Técnicas

### Comunicação Síncrona e Tratamento de Erros (R2)
Ao receber `POST /reservas`, o serviço **Reservas** consulta `GET http://rotas:3001/viagens/{viagemId}` com *timeout* configurado de **3 segundos**:
* **`201 Created`**: Reserva confirmada com sucesso.
* **`404 Not Found`**: Viagem inexistente.
* **`422 Unprocessable Entity`**: Viagem encerrada ou número de assento fora da capacidade do veículo.
* **`409 Conflict`**: Assento já ocupado ou viagem lotada.
* **`503 Service Unavailable`**: Serviço de **Rotas** fora do ar ou tempo limite de 3s excedido.

### Comunicação Assíncrona e Idempotência (R4)
* **Exchange / Fila:** O serviço **Reservas** publica o evento `AssentoReservado` (e `ReservaCancelada`) na *exchange* `reservas.eventos` (tipo `topic`), roteada para a fila durável `avisos.reservas`.
* **Garantia de entrega:** As mensagens são persistentes e o consumidor (**Avisos**) utiliza **confirmação manual (`ack`)** apenas após persistir o registro no banco.
* **Idempotência:** Cada mensagem possui um `eventId` único. O serviço **Avisos** registra o identificador na tabela `eventos_processados` antes de efetivar o aviso, descartando duplicatas caso ocorra reentrega.

### Controle de Concorrência no Banco de Dados (R6)
Para impedir que requisições simultâneas confirmem o mesmo assento ou ultrapassem a capacidade do veículo na última vaga, a operação ocorre dentro de uma única transação no PostgreSQL (`reservas_db`):
1. **Atualização atômica de ocupação:**
   ```sql
   UPDATE ocupacao_viagem
   SET ocupados = ocupados + 1
   WHERE viagem_id = $1 AND ocupados < capacidade;
   ```
   Se `rowCount === 0`, a viagem atingiu a lotação máxima e a transação sofre *rollback*.
2. **Índice único parcial por assento ativo:**
   ```sql
   CREATE UNIQUE INDEX ux_assento_ativo
   ON reservas (viagem_id, assento)
   WHERE status = 'ATIVA';
   ```
   Garante em nível de banco que apenas uma reserva ativa exista para o par `(viagem_id, assento)`, retornando `409 Conflict` para solicitações concorrentes.

---

## 🚀 Como Executar o Projeto

### Pré-requisitos
* [Docker](https://www.docker.com/) e [Docker Compose](https://docs.docker.com/compose/) instalados.

### Subindo os contêineres
Na raiz do repositório, execute:

```bash
docker compose up -d --build
```

### Acessos Principais
* **Aplicação Web (via Nginx Gateway):** `http://localhost:8080`
* **Painel de Gerenciamento RabbitMQ:** `http://localhost:15672` *(usuário/senha conforme `.env`)*
* **Health Checks:**
  * Rotas: `http://localhost:8080/api/rotas/health` *(ou `http://localhost:3001/health`)*
  * Reservas: `http://localhost:8080/api/reservas/health` *(ou `http://localhost:3002/health`)*
  * Avisos: `http://localhost:8080/api/avisos/health` *(ou `http://localhost:3003/health`)*

Para encerrar os serviços mantendo os dados nos volumes:
```bash
docker compose down
```

---

## 🧪 Roteiro de Testes Obrigatórios

1. **Integração ponta a ponta:** Consultar viagens no front-end, efetuar uma reserva (`201 Created`) e validar o registro automático da confirmação no serviço **Avisos**.
2. **Falha isolada (Timeout/Indisponibilidade):** Parar o contêiner `rotas` (`docker compose stop rotas`), tentar realizar uma reserva e confirmar o retorno `503 Service Unavailable` após 3 segundos, mantendo histórico e avisos operacionais.
3. **Recuperação assíncrona:** Parar o contêiner `avisos` (`docker compose stop avisos`), criar novas reservas, reiniciar o serviço (`docker compose start avisos`) e verificar o processamento de todas as mensagens acumuladas na fila sem perdas nem duplicações.
4. **Concorrência na última vaga:** Executar o script de requisições simultâneas (ex.: 5 chamadas `POST /reservas` paralelas para o mesmo assento/última vaga) e confirmar que apenas **1** retorna `201 Created` e as demais retornam `409 Conflict`.
5. **Independência de contêineres:** Reiniciar um serviço individualmente (`docker compose restart reservas`) e validar a reconexão automática com PostgreSQL, RabbitMQ e API Gateway.
6. **Persistência de dados:** Executar `docker compose down` seguido de `docker compose up -d` e verificar que viagens, reservas e avisos anteriores permanecem intactos nos volumes Docker.
