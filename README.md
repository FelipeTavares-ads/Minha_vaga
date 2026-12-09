# Minha Vaga

**Sistema de reserva de assentos no transporte acadêmico, construído com arquitetura de microsserviços**

Projeto semestral da disciplina **Sistemas Distribuídos**
Curso de Tecnologia em Análise e Desenvolvimento de Sistemas (ADS)
Instituto Federal da Bahia (IFBA), Campus Eunápolis

Todo o código do projeto está na pasta [`minha-vaga/`](minha-vaga/). Os comandos deste documento devem ser executados dentro dela.

| Integrante | Responsabilidade principal |
|---|---|
| Felipe Tavares | Microsserviço Reservas, regra de concorrência, Docker Compose e API Gateway |
| Anderson Cardim | Microsserviço Rotas e interface web (React) |
| Cleiton | Microsserviço Avisos, mensageria (RabbitMQ), logs, health checks e testes |

---

## Sumário

1. [Visão geral](#1-visão-geral)
2. [O problema e a solução](#2-o-problema-e-a-solução)
3. [Funcionalidades](#3-funcionalidades)
4. [Tecnologias utilizadas](#4-tecnologias-utilizadas)
5. [Conceitos de sistemas distribuídos aplicados](#5-conceitos-de-sistemas-distribuídos-aplicados)
6. [Arquitetura](#6-arquitetura)
7. [Microsserviços](#7-microsserviços)
8. [Persistência e propriedade dos dados](#8-persistência-e-propriedade-dos-dados)
9. [Comunicação síncrona (REST)](#9-comunicação-síncrona-rest)
10. [Comunicação assíncrona (eventos e fila)](#10-comunicação-assíncrona-eventos-e-fila)
11. [Controle de concorrência](#11-controle-de-concorrência)
12. [Tolerância a falhas](#12-tolerância-a-falhas)
13. [Observabilidade](#13-observabilidade)
14. [Como executar](#14-como-executar)
15. [Referência da API](#15-referência-da-api)
16. [Testes obrigatórios](#16-testes-obrigatórios)
17. [Atendimento aos requisitos da disciplina](#17-atendimento-aos-requisitos-da-disciplina)
18. [Estrutura do repositório](#18-estrutura-do-repositório)
19. [Decisões de arquitetura](#19-decisões-de-arquitetura)
20. [Limitações e trabalhos futuros](#20-limitações-e-trabalhos-futuros)
21. [Solução de problemas](#21-solução-de-problemas)
22. [Equipe e contribuições](#22-equipe-e-contribuições)

---

## 1. Visão geral

O **Minha Vaga** é uma aplicação web para reservar assentos em veículos usados em deslocamentos acadêmicos: visitas técnicas, eventos e transporte entre campi. O aluno consulta as viagens disponíveis, escolhe um assento num mapa e recebe a confirmação da reserva.

O objetivo principal do projeto é **demonstrar, na prática, os conceitos de Sistemas Distribuídos**. Por isso, a aplicação não é um programa único. Ela foi dividida em **três microsserviços independentes**, que rodam em contêineres separados, têm cada um o seu próprio banco de dados e se comunicam pela rede de duas formas:

- **síncrona**, por HTTP/REST;
- **assíncrona**, por eventos publicados numa fila de mensagens (RabbitMQ).

Toda a solução é executada com **Docker Compose**, com um único comando.

O projeto corresponde ao **tema 10 do catálogo da disciplina** (Transporte acadêmico e reserva de assentos). Todos os dados usados são fictícios.

---

## 2. O problema e a solução

**Problema.** As vagas em viagens acadêmicas costumam ser controladas em listas de papel ou em grupos de mensagem. Isso causa:

- duas pessoas acreditando ter o mesmo lugar;
- mais passageiros inscritos do que assentos no veículo;
- falta de confirmação e de histórico das reservas.

**Solução.** O Minha Vaga centraliza as reservas numa aplicação web que:

- mostra as viagens, os veículos e a capacidade de cada um;
- permite escolher um assento específico num mapa;
- **garante que um assento nunca seja confirmado para duas pessoas**, mesmo quando os pedidos chegam ao mesmo tempo;
- registra a confirmação de cada reserva e de cada cancelamento;
- continua funcionando mesmo quando uma parte do sistema está fora do ar.

---

## 3. Funcionalidades

**Para o usuário (interface web)**

- Consultar as viagens cadastradas: rota, origem, destino, data, veículo, capacidade e situação (aberta ou encerrada).
- Visualizar o mapa de assentos de uma viagem, com os lugares livres e ocupados.
- Reservar um assento, identificando-se pelo nome ou matrícula.
- Consultar o histórico das próprias reservas e a situação de cada uma (ativa ou cancelada).
- Cancelar uma reserva, liberando o assento.
- Acompanhar os avisos de confirmação e de cancelamento.
- Ver, no topo da tela, o estado de cada microsserviço (UP ou DOWN), atualizado a cada 5 segundos.

**Do sistema**

- Validação da viagem por consulta a outro serviço antes de cada reserva.
- Bloqueio de reservas em viagens encerradas e de assentos fora da capacidade do veículo.
- Proteção contra reservas simultâneas do mesmo assento ou da última vaga.
- Publicação de eventos de reserva e cancelamento, com entrega garantida.
- Processamento idempotente de eventos, sem confirmações duplicadas.
- Health checks e logs estruturados em todos os serviços.
- Dados fictícios carregados automaticamente na primeira execução.

### Diagrama de casos de uso

O **aluno** usa a interface web para consultar, reservar, cancelar e acompanhar as reservas. O **organizador da viagem** cadastra rotas e viagens e encerra viagens pela API do serviço Rotas. Reservar um assento inclui validar a viagem no Rotas e impedir assento duplicado, e reservar ou cancelar gera um evento que o serviço Avisos registra.

![Diagrama de casos de uso](minha-vaga/docs/casos-de-uso.png)

---

## 4. Tecnologias utilizadas

| Camada | Tecnologia | Versão | Uso no projeto |
|---|---|---|---|
| Linguagem (backend) | Node.js | 20 | Execução dos três microsserviços |
| Framework web | Express | 4 | Criação das APIs REST |
| Interface web | React | 18 | Telas de consulta, reserva e histórico |
| Build da interface | Vite | 5 | Geração dos arquivos estáticos da interface |
| API Gateway | Nginx | 1.27 | Ponto único de entrada e servidor da interface |
| Banco de dados | PostgreSQL | 16 | Persistência, com um banco separado por serviço |
| Mensageria | RabbitMQ | 3.13 | Fila de eventos para a comunicação assíncrona |
| Cliente PostgreSQL | pg (node-postgres) | 8 | Acesso ao banco pelos serviços |
| Cliente AMQP | amqplib | 0.10 | Publicação e consumo de mensagens no RabbitMQ |
| Contêineres | Docker e Docker Compose | - | Empacotamento e execução de todos os componentes |
| Versionamento | Git e GitHub | - | Código-fonte e histórico de desenvolvimento |

A escolha corresponde à abordagem **JavaScript** prevista no enunciado: Node.js, React, PostgreSQL e RabbitMQ.

---

## 5. Conceitos de sistemas distribuídos aplicados

Esta seção resume onde cada conceito da disciplina aparece no projeto.

| Conceito | O que significa | Onde aparece no Minha Vaga |
|---|---|---|
| Microsserviços | A aplicação é dividida em serviços pequenos, independentes e com uma responsabilidade cada | Rotas, Reservas e Avisos, cada um num contêiner próprio |
| Independência de execução | Cada serviço inicia, para e reinicia sem afetar os outros | Um contêiner por serviço no Docker Compose |
| API Gateway | Ponto único de entrada que encaminha cada requisição ao serviço correto | Nginx, que direciona `/api/rotas`, `/api/reservas` e `/api/avisos` |
| Comunicação síncrona | Um serviço chama outro e espera a resposta | Reservas chama `GET /viagens/:id` no Rotas por HTTP/REST |
| Comunicação assíncrona | Um serviço publica uma mensagem e não espera quem a consome | Reservas publica `AssentoReservado`, e Avisos consome da fila |
| Banco por serviço | Cada serviço é dono exclusivo dos seus dados | `rotas_db`, `reservas_db` e `avisos_db` |
| Baixo acoplamento | Os serviços só se conhecem pela API ou pelos eventos | Nenhum serviço acessa o banco ou o código de outro |
| Timeout | Tempo máximo de espera por uma resposta remota | 3 segundos na chamada de Reservas para Rotas |
| Degradação controlada | Uma falha secundária não derruba a operação principal | Reservas continua funcionando sem o Avisos ou sem o RabbitMQ |
| Entrega garantida (at-least-once) | Toda mensagem é entregue pelo menos uma vez | Fila durável, mensagens persistentes, publisher confirms e ack manual |
| Transactional outbox | O dado e o evento são gravados na mesma transação | Tabela `outbox` no banco do Reservas |
| Idempotência | Processar a mesma mensagem duas vezes tem o mesmo efeito que processar uma | Tabela `eventos_processados` no Avisos |
| Controle de concorrência | Operações simultâneas não podem violar uma regra de negócio | Contador atômico e índice único no PostgreSQL |
| Condição de corrida | Erro causado por operações simultâneas que leem o mesmo dado antes de gravar | Problema evitado no último assento de uma viagem |
| Observabilidade | Capacidade de saber o estado do sistema em execução | Endpoints `/health` e logs estruturados em JSON |
| Reconexão automática | O serviço volta a se conectar sozinho após uma queda | Serviços reconectam ao PostgreSQL e ao RabbitMQ |
| Descoberta por DNS | Os serviços se encontram pelo nome, e não por um IP fixo | DNS interno do Docker, resolvido periodicamente pelo gateway |

---

## 6. Arquitetura

### 6.1 Diagrama

```mermaid
flowchart LR
    U[Navegador<br/>Interface React] -->|HTTP| G[API Gateway<br/>Nginx :8080]
    G -->|/api/rotas| R[Rotas<br/>Node/Express :3001]
    G -->|/api/reservas| S[Reservas<br/>Node/Express :3002]
    G -->|/api/avisos| A[Avisos<br/>Node/Express :3003]
    S -->|REST síncrono<br/>GET /viagens/:id<br/>timeout 3 s| R
    S -->|publica eventos| Q[(RabbitMQ<br/>exchange reservas.eventos<br/>fila avisos.reservas)]
    Q -->|consome de forma assíncrona| A
    R --- DB1[(rotas_db)]
    S --- DB2[(reservas_db)]
    A --- DB3[(avisos_db)]
```

Versão em imagem: [docs/arquitetura.png](minha-vaga/docs/arquitetura.png)

![Diagrama de arquitetura](minha-vaga/docs/arquitetura.png)

### 6.2 Componentes e contêineres

A solução é composta por **seis contêineres**, cada um executando de forma independente:

| Contêiner | Imagem | Porta | Função |
|---|---|---|---|
| `gateway` | Nginx 1.27 (construída pelo projeto) | 8080 | Serve a interface React e encaminha as chamadas de API |
| `rotas` | Node 20 (construída pelo projeto) | 3001 | Microsserviço Rotas |
| `reservas` | Node 20 (construída pelo projeto) | 3002 | Microsserviço Reservas |
| `avisos` | Node 20 (construída pelo projeto) | 3003 | Microsserviço Avisos |
| `postgres` | postgres:16-alpine | 5432 | Servidor de banco com os três bancos |
| `rabbitmq` | rabbitmq:3.13-management-alpine | 15672 (painel) | Fila de mensagens |

### 6.3 Fluxo principal: criar uma reserva

1. O usuário escolhe um assento na interface, que envia `POST /api/reservas/reservas` ao gateway.
2. O gateway encaminha a requisição ao microsserviço **Reservas**.
3. O Reservas consulta o microsserviço **Rotas** por HTTP (`GET /viagens/{id}`) para confirmar que a viagem existe, está aberta e qual é a capacidade do veículo.
4. O Reservas abre uma transação no seu banco e:
   - incrementa o contador de ocupação da viagem, somente se ainda houver vaga;
   - grava a reserva, protegida por um índice único;
   - grava o evento `AssentoReservado` na tabela `outbox`.
5. O Reservas confirma a transação e responde `201 Created` ao usuário.
6. Em segundo plano, o publicador do Reservas envia o evento ao **RabbitMQ**.
7. O microsserviço **Avisos** consome o evento da fila, grava a confirmação e só então remove a mensagem da fila.

Diagrama de sequência deste fluxo:

![Diagrama de sequência da reserva](minha-vaga/docs/sequencia-reserva.png)

---

## 7. Microsserviços

### 7.1 Rotas

| Item | Descrição |
|---|---|
| Responsabilidade | Catálogo de recursos: rotas, veículos e viagens |
| Porta | 3001 |
| Banco | `rotas_db` |
| Tabelas | `rotas`, `veiculos`, `viagens` |
| Quem consome | O serviço Reservas (para validar viagens) e a interface |
| Código | `servicos/rotas/` |

Cada viagem liga uma rota a um veículo, tem uma data e hora e uma situação (`ABERTA` ou `ENCERRADA`). A capacidade de uma viagem é a capacidade do veículo associado.

### 7.2 Reservas

| Item | Descrição |
|---|---|
| Responsabilidade | Operação principal: reservar e cancelar assentos, verificar disponibilidade e impedir conflitos |
| Porta | 3002 |
| Banco | `reservas_db` |
| Tabelas | `reservas`, `ocupacao_viagem`, `outbox` |
| Depende de | Rotas (síncrono) e RabbitMQ (assíncrono, via outbox) |
| Código | `servicos/reservas/` |

Arquivos principais:

- `src/index.js`: API, regra de concorrência e transações;
- `src/rotasClient.js`: chamada REST ao Rotas, com timeout e tratamento de erros;
- `src/publicador.js`: envio dos eventos da outbox ao RabbitMQ, com reconexão.

### 7.3 Avisos

| Item | Descrição |
|---|---|
| Responsabilidade | Consumir eventos de reserva e cancelamento e registrar as confirmações |
| Porta | 3003 |
| Banco | `avisos_db` |
| Tabelas | `avisos`, `eventos_processados` |
| Depende de | RabbitMQ |
| Código | `servicos/avisos/` |

### 7.4 API Gateway e interface web

O contêiner `gateway` é construído em duas etapas (multi-stage build):

1. compila a interface React com o Vite;
2. copia os arquivos compilados para um Nginx configurado como gateway.

Regras de encaminhamento (`gateway/nginx.conf`):

| Caminho recebido | Destino |
|---|---|
| `/api/rotas/*` | `http://rotas:3001/*` |
| `/api/reservas/*` | `http://reservas:3002/*` |
| `/api/avisos/*` | `http://avisos:3003/*` |
| `/health` | Resposta do próprio gateway |
| `/*` | Interface React |

O gateway usa o DNS interno do Docker e resolve os nomes a cada 5 segundos. Assim, um serviço reiniciado volta a receber requisições sem que o gateway precise ser reiniciado. Se o serviço de destino estiver fora do ar, o gateway responde `503` em JSON.

---

## 8. Persistência e propriedade dos dados

Há um único servidor PostgreSQL, com **um banco separado para cada microsserviço**. Os bancos são criados pelo script `db/init.sql`, e cada serviço cria as próprias tabelas ao iniciar.

| Serviço | Banco | Tabela | Conteúdo |
|---|---|---|---|
| Rotas | `rotas_db` | `rotas` | Nome, origem e destino |
| Rotas | `rotas_db` | `veiculos` | Placa, modelo e capacidade |
| Rotas | `rotas_db` | `viagens` | Rota, veículo, data e hora, situação |
| Reservas | `reservas_db` | `reservas` | Viagem, assento, passageiro, situação e datas |
| Reservas | `reservas_db` | `ocupacao_viagem` | Capacidade e assentos ocupados por viagem |
| Reservas | `reservas_db` | `outbox` | Eventos ainda não publicados ou já publicados |
| Avisos | `avisos_db` | `avisos` | Mensagens de confirmação e cancelamento |
| Avisos | `avisos_db` | `eventos_processados` | Identificadores dos eventos já processados |

### Diagramas de banco de dados

Cada diagrama mostra um banco. As referências entre bancos diferentes (por exemplo, `reservas.viagem_id` apontando para uma viagem do Rotas) são **lógicas**: não existe chave estrangeira entre bancos, porque cada serviço é dono dos seus dados.

**`rotas_db` (serviço Rotas):** uma rota tem várias viagens, e um veículo realiza várias viagens.

![Banco do serviço Rotas](minha-vaga/docs/banco-rotas.png)

**`reservas_db` (serviço Reservas):** `reservas` guarda cada reserva, `ocupacao_viagem` controla a lotação e `outbox` guarda os eventos a publicar.

![Banco do serviço Reservas](minha-vaga/docs/banco-reservas.png)

**`avisos_db` (serviço Avisos):** `avisos` guarda as mensagens e `eventos_processados` garante a idempotência.

![Banco do serviço Avisos](minha-vaga/docs/banco-avisos.png)

**Regra de propriedade.** Cada serviço recebe somente a string de conexão do próprio banco, então nenhum serviço lê ou escreve tabelas de outro. Quando precisa de um dado externo:

- o **Reservas** obtém a capacidade da viagem pela API do Rotas;
- o **Avisos** recebe os dados da reserva no conteúdo do evento.

**Durabilidade.** Os dados do PostgreSQL e do RabbitMQ ficam em volumes Docker (`pgdata` e `rabbitdata`). Eles sobrevivem a `docker compose down` e só são apagados com `docker compose down -v`.

**Dados iniciais.** Na primeira execução, o serviço Rotas cria estes dados fictícios:

| Viagem | Rota | Veículo | Lugares | Situação |
|---|---|---|---|---|
| 1 | Visita técnica: Porto Seguro | Ônibus escolar | 12 | ABERTA |
| 2 | Semana de Tecnologia: Teixeira de Freitas | Micro-ônibus | 8 | ABERTA |
| 3 | Intercampi: Ilhéus | Van de teste | 2 | ABERTA |
| 4 | Visita técnica: Porto Seguro (já realizada) | Micro-ônibus | 8 | ENCERRADA |

A viagem 3 tem apenas dois lugares, de propósito, para facilitar o teste de concorrência da última vaga.

---

## 9. Comunicação síncrona (REST)

**Onde ocorre.** Toda vez que uma reserva é criada, o Reservas chama o Rotas:

```
GET http://rotas:3001/viagens/{viagemId}
```

Exemplo de resposta (JSON):

```json
{
  "id": 3,
  "data_hora": "2026-12-11T16:00:00.000Z",
  "status": "ABERTA",
  "rota_id": 3,
  "rota": "Intercampi - Ilhéus",
  "origem": "IFBA Eunápolis",
  "destino": "Ilhéus",
  "veiculo": "Van (teste de concorrência)",
  "placa": "VAN0T01",
  "capacidade": 2
}
```

**Tratamento de erros.** A chamada tem **timeout de 3 segundos**, configurável pela variável `ROTAS_TIMEOUT_MS`. Os possíveis resultados são traduzidos em códigos HTTP coerentes:

| Situação | Código devolvido pelo Reservas | Mensagem |
|---|---|---|
| Reserva criada | `201 Created` | Dados da reserva |
| Dados de entrada inválidos | `400 Bad Request` | "Informe viagemId, assento (número inteiro positivo) e passageiro" |
| Viagem inexistente (Rotas responde 404) | `404 Not Found` | "Viagem não encontrada" |
| Assento já reservado ou viagem lotada | `409 Conflict` | "O assento N já foi reservado por outra pessoa" / "Viagem lotada" |
| Viagem encerrada ou assento acima da capacidade | `422 Unprocessable Entity` | "Esta viagem não está aberta para reservas" |
| Rotas respondeu com erro interno | `502 Bad Gateway` | "Serviço de rotas respondeu com erro" |
| Rotas fora do ar ou sem resposta em 3 s | `503 Service Unavailable` | "Serviço de rotas indisponível. Tente novamente em instantes." |

---

## 10. Comunicação assíncrona (eventos e fila)

### 10.1 Eventos

| Evento | Routing key | Quando é gerado |
|---|---|---|
| `AssentoReservado` | `reserva.criada` | Ao criar uma reserva |
| `ReservaCancelada` | `reserva.cancelada` | Ao cancelar uma reserva |

| Item | Valor |
|---|---|
| Produtor | Microsserviço Reservas |
| Exchange | `reservas.eventos` (tipo topic, durável) |
| Fila | `avisos.reservas` (durável, ligada à exchange com o padrão `reserva.*`) |
| Consumidor | Microsserviço Avisos |
| Formato | JSON |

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
  "passageiro": "Maria Souza",
  "dataHora": "2026-12-07T16:30:00.000Z"
}
```

### 10.2 Garantias de entrega

| Mecanismo | Problema que resolve | Como funciona |
|---|---|---|
| Transactional outbox | Reserva gravada sem evento, se o RabbitMQ cair entre as duas operações | A reserva e o evento são gravados na mesma transação. Um laço publica os pendentes a cada 2 segundos |
| Publisher confirms | Evento marcado como enviado sem ter chegado | O evento só é marcado como publicado depois que o RabbitMQ confirma o recebimento |
| Fila durável e mensagens persistentes | Perda de mensagens se o RabbitMQ reiniciar | As mensagens são gravadas em disco |
| Ack manual | Perda de mensagem se o Avisos cair durante o processamento | A mensagem só sai da fila depois que o aviso foi gravado no banco |
| Idempotência | Aviso duplicado quando uma mensagem é reentregue | O `eventId` é registrado em `eventos_processados`, e mensagens repetidas são ignoradas |
| Reconexão automática | Consumidor parado depois de uma queda do RabbitMQ | O Avisos tenta reconectar a cada 3 segundos |

Com esses mecanismos, o sistema oferece entrega **pelo menos uma vez** (at-least-once) com processamento **efetivamente único**.

---

## 11. Controle de concorrência

### 11.1 O problema

Imagine que resta um único assento numa viagem e dois alunos tentam reservá-lo no mesmo instante. Uma implementação ingênua faria:

1. consultar se o assento está livre;
2. se estiver, gravar a reserva.

As duas requisições executam o passo 1 ao mesmo tempo, as duas recebem "livre" e as duas gravam. O resultado são duas reservas confirmadas para o mesmo lugar. Esse erro é chamado de **condição de corrida** (race condition).

### 11.2 A solução

A decisão fica a cargo do **banco de dados**, numa **única transação** com duas proteções.

**Proteção 1: contador atômico de ocupação**

```sql
UPDATE ocupacao_viagem
SET ocupados = ocupados + 1
WHERE viagem_id = $1 AND ocupados < capacidade
RETURNING ocupados;
```

O `UPDATE` bloqueia a linha da viagem enquanto a transação está aberta. Uma segunda transação simultânea espera a primeira terminar e só então lê o valor atualizado. Se nenhuma linha for alterada, a viagem está lotada e a resposta é `409 Conflict`.

**Proteção 2: índice único parcial**

```sql
CREATE UNIQUE INDEX ux_assento_ativo
ON reservas (viagem_id, assento)
WHERE status = 'ATIVA';
```

O banco recusa uma segunda reserva ativa para o mesmo assento da mesma viagem (erro `23505`). O serviço converte esse erro em `409 Conflict` e desfaz a transação. Com o rollback, o contador também volta ao valor anterior.

Uma restrição `CHECK (ocupados >= 0 AND ocupados <= capacidade)` na tabela `ocupacao_viagem` funciona como uma proteção adicional.

### 11.3 Resultado esperado

Ao enviar 5 requisições simultâneas para o último assento, **exatamente uma** recebe `201` e as outras quatro recebem `409`. O script `scripts/teste-concorrencia.js` faz esse teste automaticamente.

---

## 12. Tolerância a falhas

| Falha | Comportamento do sistema |
|---|---|
| **Avisos** fora do ar | Reservar e cancelar continuam funcionando. Os eventos se acumulam na fila `avisos.reservas` e são processados quando o Avisos volta. A interface mostra "Serviço de avisos indisponível" no lugar dos avisos |
| **RabbitMQ** fora do ar | As reservas continuam sendo gravadas. Os eventos ficam na tabela `outbox` até a fila voltar, e o health check do Reservas mostra quantos estão pendentes |
| **Rotas** fora do ar | Depois do timeout de 3 segundos, o Reservas responde `503` com mensagem clara. Consultas de histórico e de avisos continuam funcionando |
| Serviço reiniciado | Os outros contêineres não são afetados. O serviço reconecta sozinho ao banco e à fila, e o gateway volta a encaminhar as requisições |
| Banco indisponível na inicialização | Cada serviço tenta conectar de novo a cada 3 segundos, até o banco ficar pronto |
| Mensagem duplicada | É ignorada pela verificação de idempotência |
| Falha ao processar uma mensagem | A mensagem volta para a fila e é reprocessada |

Essa estratégia é chamada de **degradação controlada**: uma falha num componente secundário reduz uma funcionalidade, mas não interrompe a operação principal, que é reservar.

---

## 13. Observabilidade

### 13.1 Health checks

| Endpoint (pelo gateway) | O que informa |
|---|---|
| `GET /health` | Estado do gateway |
| `GET /api/rotas/health` | Estado do serviço e do banco |
| `GET /api/reservas/health` | Estado do serviço, do banco, da conexão com o RabbitMQ e quantidade de eventos pendentes |
| `GET /api/avisos/health` | Estado do serviço, do banco e do consumidor da fila |

Os health checks respondem `200` quando o componente está saudável e `503` quando não está. Exemplo:

```json
{ "servico": "reservas", "status": "UP", "banco": "UP", "rabbitmq": "UP", "eventosPendentes": 0 }
```

O Docker Compose também usa health checks para o PostgreSQL e o RabbitMQ, e só inicia os serviços depois que eles estão prontos.

### 13.2 Logs

Todos os serviços produzem logs em **JSON, uma linha por evento**, com data e hora, nome do serviço, nível (`INFO`, `AVISO` ou `ERRO`) e detalhes. São registrados:

- cada requisição HTTP (método, rota, código de resposta e tempo em milissegundos);
- reservas criadas, recusadas e canceladas;
- eventos publicados, processados e duplicados;
- falhas de comunicação, timeouts, quedas e reconexões.

Exemplo:

```json
{"hora":"2026-12-07T23:41:29.181Z","servico":"reservas","nivel":"INFO","mensagem":"reserva criada","reservaId":7,"viagemId":3,"assento":2,"ocupados":2}
```

Comandos para consultar os logs:

```bash
docker compose logs -f                      # todos os serviços, acompanhando em tempo real (Ctrl+C para sair)
docker compose logs reservas avisos --tail 50
```

### 13.3 Painel do RabbitMQ

Em http://localhost:15672 é possível ver as filas, a quantidade de mensagens pendentes e a taxa de processamento.

---

## 14. Como executar

### 14.1 Pré-requisitos

| Software | Observação |
|---|---|
| Docker Desktop (Windows ou macOS) ou Docker Engine com o plugin Compose (Linux) | No Windows, com WSL 2 habilitado |
| Git | Para clonar o repositório |
| Node.js 18 ou superior | Opcional, só para o script de teste de concorrência |
| Cerca de 2 GB de memória livre | Para os seis contêineres |

Portas que precisam estar livres: `8080`, `3001`, `3002`, `3003`, `5432` e `15672`.

### 14.2 Passo a passo

```bash
# 1. Clonar o repositório
git clone https://github.com/FelipeTavares-ads/Minha_vaga.git
cd Minha_vaga/minha-vaga

# 2. (Opcional) Criar o arquivo de variáveis a partir do exemplo
cp .env.example .env

# 3. Construir as imagens e subir todos os contêineres
docker compose up -d --build

# 4. Conferir se todos os contêineres estão em execução
docker compose ps
```

A primeira execução baixa as imagens e compila o projeto, o que pode levar alguns minutos.

### 14.3 Endereços

| Recurso | Endereço | Acesso |
|---|---|---|
| Interface web | http://localhost:8080 | - |
| Painel do RabbitMQ | http://localhost:15672 | usuário `minhavaga`, senha `minhavaga123` |
| Health checks | http://localhost:8080/api/{rotas, reservas, avisos}/health | - |

### 14.4 Variáveis de ambiente

Arquivo `.env.example`, com valores de exemplo apenas para uso local:

| Variável | Padrão | Descrição |
|---|---|---|
| `POSTGRES_USER` | `minhavaga` | Usuário do PostgreSQL |
| `POSTGRES_PASSWORD` | `minhavaga123` | Senha do PostgreSQL |
| `RABBITMQ_USER` | `minhavaga` | Usuário do RabbitMQ |
| `RABBITMQ_PASSWORD` | `minhavaga123` | Senha do RabbitMQ |
| `GATEWAY_PORT` | `8080` | Porta da interface e do gateway |

Variáveis internas dos serviços, já definidas no `docker-compose.yml`: `DATABASE_URL`, `RABBITMQ_URL`, `ROTAS_URL`, `ROTAS_TIMEOUT_MS`, `PORT` e `SERVICE_NAME`.

O repositório não contém credenciais reais.

### 14.5 Comandos úteis

| Objetivo | Comando |
|---|---|
| Subir tudo | `docker compose up -d` |
| Subir reconstruindo as imagens | `docker compose up -d --build` |
| Ver o estado dos contêineres | `docker compose ps` |
| Ver os logs | `docker compose logs -f` |
| Parar um serviço | `docker compose stop <serviço>` |
| Iniciar um serviço | `docker compose start <serviço>` |
| Reiniciar um serviço | `docker compose restart <serviço>` |
| Parar e remover os contêineres (mantém os dados) | `docker compose down` |
| Parar e apagar também os dados | `docker compose down -v` |

---

## 15. Referência da API

Todos os endpoints podem ser acessados pelo gateway (`http://localhost:8080/api/<serviço>/...`) ou diretamente pela porta do serviço. O arquivo `scripts/testes.http` tem requisições prontas para a extensão REST Client do VS Code, que também podem ser copiadas para o Postman ou o Insomnia.

### 15.1 Rotas (`/api/rotas`)

| Método | Endpoint | Descrição | Respostas |
|---|---|---|---|
| GET | `/health` | Estado do serviço | 200, 503 |
| GET | `/rotas` | Lista as rotas | 200 |
| POST | `/rotas` | Cria uma rota. Corpo: `{ "nome", "origem", "destino" }` | 201, 400 |
| GET | `/veiculos` | Lista os veículos | 200 |
| GET | `/viagens` | Lista as viagens com rota, veículo e capacidade | 200 |
| GET | `/viagens/:id` | Detalha uma viagem | 200, 400, 404 |
| POST | `/viagens` | Cria uma viagem. Corpo: `{ "rotaId", "veiculoId", "dataHora" }` | 201, 400, 422 |
| PATCH | `/viagens/:id/encerrar` | Encerra a viagem para novas reservas | 200, 404 |

### 15.2 Reservas (`/api/reservas`)

| Método | Endpoint | Descrição | Respostas |
|---|---|---|---|
| GET | `/health` | Estado do serviço, do banco e do RabbitMQ | 200, 503 |
| POST | `/reservas` | Cria uma reserva. Corpo: `{ "viagemId", "assento", "passageiro" }` | 201, 400, 404, 409, 422, 502, 503 |
| GET | `/reservas` | Lista reservas. Filtros opcionais: `?passageiro=` e `?viagemId=` | 200 |
| GET | `/reservas/:id` | Detalha uma reserva | 200, 404 |
| DELETE | `/reservas/:id` | Cancela uma reserva e libera o assento | 200, 404 |
| GET | `/viagens/:id/assentos` | Lista os assentos ocupados de uma viagem | 200 |

Exemplo de criação:

```http
POST http://localhost:8080/api/reservas/reservas
Content-Type: application/json

{ "viagemId": 1, "assento": 5, "passageiro": "Maria Souza" }
```

### 15.3 Avisos (`/api/avisos`)

| Método | Endpoint | Descrição | Respostas |
|---|---|---|---|
| GET | `/health` | Estado do serviço e do consumidor | 200, 503 |
| GET | `/avisos` | Lista os avisos processados. Filtro opcional: `?passageiro=` | 200 |

---

## 16. Testes obrigatórios

O roteiro detalhado, com espaço para registrar as evidências, está em `docs/roteiro-testes.md`. Recomenda-se começar a partir de um ambiente limpo (`docker compose down -v` e depois `docker compose up -d`).

| # | Cenário | Procedimento | Resultado esperado |
|---|---|---|---|
| 1 | Integração | Criar uma reserva (`POST /api/reservas/reservas`) e consultar os logs com `docker compose logs rotas reservas` | Reservas consulta Rotas pela rede e responde `201`. O log do Rotas mostra `GET /viagens/:id` |
| 2 | Falha isolada | `docker compose stop avisos` e criar reservas | As reservas continuam sendo confirmadas. A fila `avisos.reservas` acumula mensagens |
| 3 | Recuperação | `docker compose start avisos` | As mensagens pendentes são processadas, sem perda e sem duplicação. A fila volta a zero |
| 4 | Concorrência | Reservar o assento 1 da viagem 3 e executar `node scripts/teste-concorrencia.js 3 2 5` | Uma reserva confirmada (`201`) e quatro recusadas (`409`) |
| 5 | Independência | `docker compose stop rotas`, tentar reservar e depois `docker compose start rotas` | Reserva recebe `503` com mensagem clara, os outros serviços continuam ativos e tudo volta a funcionar quando o Rotas retorna |
| 6 | Persistência | `docker compose down` e depois `docker compose up -d` | As reservas e os avisos continuam disponíveis |

Para cada teste, registrar evidências (capturas de tela, respostas das requisições e trechos de log) na pasta `docs/evidencias/`.

### 16.1 Sistema em funcionamento (evidências)

As capturas abaixo foram feitas durante a execução dos testes e ficam em `docs/evidencias/`.

**Teste 1: Integração.** A reserva é confirmada na interface, e os logs mostram o Reservas consultando o Rotas pela rede.

![Reserva confirmada na interface](minha-vaga/docs/evidencias/01-integracao-tela.png)
![Logs do Rotas e do Reservas](minha-vaga/docs/evidencias/01-integracao-logs.png)

**Teste 2: Falha isolada.** Com o Avisos parado, as reservas continuam sendo confirmadas, a interface informa que os avisos estão indisponíveis e a fila acumula as mensagens.

![Reserva confirmada com o Avisos parado](minha-vaga/docs/evidencias/02-falha-reserva-ok.png)
![Interface indicando avisos indisponíveis](minha-vaga/docs/evidencias/02-falha-tela-avisos.png)
![Fila com mensagens pendentes no RabbitMQ](minha-vaga/docs/evidencias/02-falha-fila.png)

**Teste 3: Recuperação.** Ao voltar, o Avisos processa as mensagens pendentes, a fila volta a zero e os avisos aparecem na interface.

![Logs do Avisos processando os pendentes](minha-vaga/docs/evidencias/03-recuperacao-logs.png)
![Fila zerada no RabbitMQ](minha-vaga/docs/evidencias/03-recuperacao-fila.png)
![Avisos exibidos na interface](minha-vaga/docs/evidencias/03-recuperacao-tela.png)

**Teste 4: Concorrência.** Cinco pedidos simultâneos para o último assento: um confirmado e quatro recusados.

![Resultado do teste de concorrência](minha-vaga/docs/evidencias/04-concorrencia.png)

**Teste 5: Independência.** Com o Rotas parado, a reserva recebe uma mensagem de erro clara, e o restante do sistema continua funcionando.

![Mensagem de serviço de rotas indisponível](minha-vaga/docs/evidencias/05-independencia-erro.png)
![Histórico de reservas funcionando](minha-vaga/docs/evidencias/05-independencia-resto-ok.png)
![Estado dos contêineres com o Rotas parado](minha-vaga/docs/evidencias/05-independencia-ps.png)

**Teste 6: Persistência.** As reservas continuam disponíveis depois de derrubar e subir todos os contêineres.

![Reservas antes do reinício](minha-vaga/docs/evidencias/06-persistencia-antes.png)
![Reservas depois do reinício](minha-vaga/docs/evidencias/06-persistencia-depois.png)

---

## 17. Atendimento aos requisitos da disciplina

| Requisito | Descrição resumida | Como é atendido | Onde verificar |
|---|---|---|---|
| R1 | Independência de execução, com pelo menos três microsserviços | Rotas, Reservas e Avisos, cada um num contêiner próprio, iniciados e reiniciados separadamente | `docker-compose.yml`, teste 5 |
| R2 | Comunicação síncrona por HTTP/REST, com JSON, códigos coerentes e tratamento de erro | Reservas chama Rotas com timeout de 3 s, tratando 404, 5xx e indisponibilidade | `servicos/reservas/src/rotasClient.js`, seção 9 |
| R3 | Cada serviço é dono dos seus dados | Um banco por serviço, sem acesso cruzado | `db/init.sql`, seção 8 |
| R4 | Comunicação assíncrona por fila, suportando consumidor indisponível | RabbitMQ com fila durável, outbox, ack manual e idempotência | `publicador.js`, `servicos/avisos/src/index.js`, seção 10 |
| R5 | Tolerância a falhas e degradação controlada | Reserva independente do Avisos e do RabbitMQ, timeout e mensagens de erro úteis | Seção 12, testes 2, 3 e 5 |
| R6 | Concorrência e integridade de um recurso limitado | Contador atômico e índice único na mesma transação | `servicos/reservas/src/index.js`, seção 11, teste 4 |
| R7 | Interface web com consulta, operação principal e histórico | Interface React com viagens, mapa de assentos, reservas, avisos e status dos serviços | `frontend/`, http://localhost:8080 |
| R8 | Implantação reproduzível | Docker Compose com todos os componentes e instruções completas | `docker-compose.yml`, seção 14 |
| R9 | Observabilidade básica | Endpoints `/health` e logs estruturados em todos os serviços | Seção 13 |
| R10 | Documentação técnica | Este README, roteiro de testes e relatório técnico | `README.md`, `docs/` |

---

## 18. Estrutura do repositório

```
minha-vaga/
├── docker-compose.yml           Definição dos seis contêineres
├── .env.example                 Variáveis de ambiente de exemplo
├── .gitignore
├── README.md                    Esta documentação
├── db/
│   └── init.sql                 Criação dos três bancos
├── gateway/
│   ├── Dockerfile               Build da interface e imagem do Nginx
│   └── nginx.conf               Regras do API Gateway
├── frontend/                    Interface web (React + Vite)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx              Telas: viagens, mapa de assentos, reservas e avisos
│       ├── api.js               Chamadas ao gateway
│       └── estilo.css
├── servicos/
│   ├── rotas/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.js         API e banco do serviço Rotas
│   │       └── log.js
│   ├── reservas/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.js         API, transações e concorrência
│   │       ├── rotasClient.js   Comunicação REST com o Rotas
│   │       ├── publicador.js    Outbox e publicação no RabbitMQ
│   │       └── log.js
│   └── avisos/
│       ├── Dockerfile
│       ├── package.json
│       └── src/
│           ├── index.js         Consumidor da fila e API de avisos
│           └── log.js
├── scripts/
│   ├── teste-concorrencia.js    Envio de reservas simultâneas
│   └── testes.http              Requisições prontas
└── docs/
    ├── arquitetura.png          Diagrama de arquitetura
    ├── sequencia-reserva.png    Diagrama de sequência da reserva
    ├── casos-de-uso.png         Diagrama de casos de uso
    ├── banco-rotas.png          Diagrama do banco rotas_db
    ├── banco-reservas.png       Diagrama do banco reservas_db
    ├── banco-avisos.png         Diagrama do banco avisos_db
    ├── evidencias/              Capturas dos seis testes
    ├── roteiro-testes.md        Roteiro e evidências dos seis testes
    └── relatorio-tecnico.md     Decisões, dificuldades e limitações
```

---

## 19. Decisões de arquitetura

| Decisão | Alternativa considerada | Motivo da escolha |
|---|---|---|
| Node.js com Express | Java com Spring Boot | Menor consumo de memória e a mesma linguagem no backend e na interface |
| Um servidor PostgreSQL com três bancos | Um servidor por serviço | Economiza recursos e ainda garante a propriedade dos dados (R3) |
| Nginx como gateway e servidor da interface | Gateway em Node ou Spring Cloud Gateway | Configuração simples e um contêiner a menos |
| Concorrência resolvida no banco | Verificação no código (consultar e depois gravar) | A verificação no código deixa uma janela para condição de corrida |
| Transactional outbox | Publicar no RabbitMQ logo após o commit | Evita reservas sem evento quando a fila está fora do ar |
| Ack manual e idempotência no consumidor | Ack automático | Evita perda e duplicação de avisos |
| Timeout de 3 segundos na chamada REST | Sem timeout | Impede que uma falha no Rotas trave o Reservas |
| Resolução de DNS dinâmica no gateway | Endereços resolvidos só na inicialização | Permite reiniciar serviços sem reiniciar o gateway |

---

## 20. Limitações e trabalhos futuros

**Limitações conhecidas**

- Não há autenticação: o passageiro se identifica apenas pelo nome ou matrícula, porque o foco do trabalho é a arquitetura distribuída.
- Rotas e viagens são cadastradas apenas pela API, sem tela administrativa.
- Os avisos são registrados no banco, sem envio real de e-mail ou mensagem.
- Não há fila de mensagens mortas (DLQ): uma mensagem que falha sempre volta para a fila indefinidamente.
- PostgreSQL e RabbitMQ rodam em uma única instância cada, sem replicação.
- Não há testes automatizados de unidade, apenas os testes de demonstração e o script de concorrência.

**Melhorias possíveis**

- Autenticação com JWT validada no gateway.
- DLQ e limite de tentativas no consumidor.
- Circuit breaker na chamada do Reservas para o Rotas.
- Métricas com Prometheus e painéis no Grafana.
- Envio real de avisos e lembretes automáticos na véspera da viagem.
- Tela administrativa para rotas, veículos e viagens.

---

## 21. Solução de problemas

| Sintoma | Causa provável | Solução |
|---|---|---|
| `docker compose up` fica parado sem mostrar nada | Docker Desktop fechado ou ainda iniciando | Abrir o Docker Desktop e aguardar "Engine running". Conferir com `docker version` |
| Erro `failed to resolve reference` ao baixar imagens | Falha de internet durante o download | Executar `docker compose up -d --build` novamente |
| Porta já em uso | Outro programa usando 8080, 5432 ou outra porta | Encerrar o programa ou alterar a porta no `.env` ou no `docker-compose.yml` |
| Serviço aparece como DOWN na interface | Contêiner parado ou ainda iniciando | `docker compose ps` e `docker compose logs <serviço>` |
| Teste de concorrência retorna apenas `409` | Os assentos da viagem 3 já foram reservados antes | Cancelar as reservas da viagem 3 ou recomeçar com `docker compose down -v` e `docker compose up -d` |
| `node` não é reconhecido | Node.js não instalado | Instalar o Node.js LTS ou demonstrar a concorrência por requisições simultâneas no Postman |
| Lentidão em computadores com pouca memória | Seis contêineres em execução | Fechar outros programas ou usar um computador com mais memória |

---

## 22. Equipe e contribuições

| Integrante | Desenvolvimento | Pastas principais |
|---|---|---|
| Felipe Tavares | Microsserviço Reservas (transações, regra de concorrência, comunicação REST com o Rotas e publicação de eventos com outbox), API Gateway e Docker Compose | `servicos/reservas/`, `gateway/`, `docker-compose.yml`, `db/` |
| Anderson Cardim | Microsserviço Rotas (rotas, veículos, viagens e dados iniciais) e interface web em React | `servicos/rotas/`, `frontend/` |
| Cleiton | Microsserviço Avisos (consumidor RabbitMQ, ack manual e idempotência), logs, health checks, script de concorrência e roteiro de testes | `servicos/avisos/`, `scripts/`, `docs/roteiro-testes.md` |
| Todos | Documentação, diagramas, relatório técnico, execução dos testes e apresentação | `README.md`, `docs/` |

---

**Instituto Federal da Bahia, Campus Eunápolis. Sistemas Distribuídos, 2026.**
