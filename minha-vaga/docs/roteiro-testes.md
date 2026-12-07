# Roteiro dos 6 testes obrigatórios

Antes de começar, suba o ambiente com `docker compose up -d --build` e confira com `docker compose ps` se todos os contêineres estão rodando.

As requisições podem ser feitas pelo Postman/Insomnia, pela extensão REST Client do VS Code ([`scripts/testes.http`](../scripts/testes.http)) ou pela própria interface em http://localhost:8080.

> **Evidências:** em cada teste, tire um print da requisição e da resposta e um print ou cópia dos logs indicados, e salve tudo em `docs/evidencias/`. O enunciado exige que os testes sejam **executados**; só descrever não vale.

---

## Teste 1: Integração (comunicação entre serviços)

**Objetivo:** mostrar o Reservas consultando o Rotas pela rede.

1. Em um terminal, deixe os logs abertos:
   ```bash
   docker compose logs -f rotas reservas
   ```
2. Crie uma reserva:
   ```http
   POST http://localhost:8080/api/reservas/reservas
   Content-Type: application/json

   { "viagemId": 1, "assento": 5, "passageiro": "Felipe Tavares" }
   ```
3. Repita com `"viagemId": 999` para ver o tratamento de erro.

**Resultado esperado**
- A primeira resposta é `201 Created` com os dados da reserva e o nome da rota, que veio do serviço Rotas.
- O log do `rotas` mostra `GET /viagens/1` e o log do `reservas` mostra `reserva criada`.
- Com a viagem 999, a resposta é `404 {"erro":"Viagem não encontrada"}`.

**Evidência:** print da resposta e dos logs.

---

## Teste 2: Falha isolada

**Objetivo:** mostrar que a operação principal continua funcionando com o consumidor de eventos parado.

1. Pare o serviço Avisos:
   ```bash
   docker compose stop avisos
   ```
2. Faça 2 ou 3 reservas, pela interface ou pela API (por exemplo, assentos 6, 7 e 8 da viagem 1).
3. Abra o painel do RabbitMQ em http://localhost:15672, aba **Queues**, fila `avisos.reservas`.
4. Na interface, abra **Minhas reservas**.

**Resultado esperado**
- Todas as reservas retornam `201`.
- A fila `avisos.reservas` mostra as mensagens em **Ready** (pendentes).
- A interface mostra as reservas como ATIVA e, na coluna Avisos, a mensagem "Serviço de avisos indisponível no momento".
- `GET http://localhost:8080/api/avisos/health` retorna `503`.

**Evidência:** print das respostas `201`, da fila com mensagens pendentes e da interface.

---

## Teste 3: Recuperação

**Objetivo:** mostrar que as mensagens pendentes são processadas quando o consumidor volta, sem perda e sem duplicação.

1. Ligue o Avisos de novo e acompanhe o log:
   ```bash
   docker compose start avisos
   docker compose logs -f avisos
   ```
2. Consulte os avisos:
   ```http
   GET http://localhost:8080/api/avisos/avisos?passageiro=Felipe Tavares
   ```

**Resultado esperado**
- O log mostra `consumidor conectado` com o número de `mensagensPendentes` e depois um `evento processado` para cada reserva do teste 2.
- A fila `avisos.reservas` volta a 0 mensagens.
- Aparece exatamente um aviso por reserva, sem duplicados.

**Evidência:** log do Avisos, fila zerada e lista de avisos.

---

## Teste 4: Concorrência

**Objetivo:** mostrar que duas solicitações simultâneas pela última vaga não são confirmadas juntas.

A viagem 3 usa uma van com **2 lugares**.

1. Ocupe o assento 1:
   ```http
   POST http://localhost:8080/api/reservas/reservas
   Content-Type: application/json

   { "viagemId": 3, "assento": 1, "passageiro": "Anderson Cardim" }
   ```
2. Agora só sobra o assento 2. Dispare 5 reservas ao mesmo tempo para ele:
   ```bash
   node scripts/teste-concorrencia.js 3 2 5
   ```
3. Tente qualquer outra reserva na viagem 3, como o assento 2 de novo.

**Resultado esperado**
```
Confirmadas: 1 | Recusadas: 4
OK: a regra impediu a dupla confirmação.
```
- Exatamente 1 resposta `201`, e as outras `409` ("já foi reservado por outra pessoa").
- Depois disso, novas tentativas recebem `409` ("já foi reservado" ou "Viagem lotada").
- O log do `reservas` mostra `reserva recusada`.

**Evidência:** saída do script e log do Reservas.

> Para repetir o teste, cancele as reservas da viagem 3 (`DELETE /api/reservas/reservas/{id}`) ou rode `docker compose down -v` para voltar ao estado inicial.

---

## Teste 5: Independência

**Objetivo:** mostrar que reiniciar um serviço não derruba os outros.

1. Reinicie só o serviço Rotas e, logo em seguida, tente reservar:
   ```bash
   docker compose restart rotas
   ```
2. Durante o reinício, tente reservar. Fora dele, consulte `GET /api/reservas/reservas?passageiro=Felipe Tavares` e `GET /api/avisos/avisos`.
3. Para deixar o efeito mais visível, pare o Rotas por alguns segundos:
   ```bash
   docker compose stop rotas
   # tente reservar
   docker compose start rotas
   ```
4. Veja que os outros contêineres não foram reiniciados (coluna `CREATED`/`STATUS` em `docker compose ps`).

**Resultado esperado**
- Com o Rotas parado, a reserva retorna `503 {"erro":"Serviço de rotas indisponível. Tente novamente em instantes."}`, e o log do Reservas registra a falha.
- O histórico de reservas e os avisos continuam respondendo normalmente.
- Quando o Rotas volta, as reservas voltam a funcionar sem reiniciar nada mais.

**Evidência:** resposta `503`, resposta normal depois que o serviço volta e `docker compose ps`.

---

## Teste 6: Persistência

**Objetivo:** mostrar que os dados continuam disponíveis depois de reiniciar os contêineres.

1. Anote as reservas existentes: `GET /api/reservas/reservas`.
2. Derrube e suba tudo de novo, **sem** o `-v`:
   ```bash
   docker compose down
   docker compose up -d
   ```
3. Consulte de novo as reservas e os avisos.

**Resultado esperado:** as mesmas reservas e os mesmos avisos continuam lá, porque estão guardados nos volumes `pgdata` e `rabbitdata`.

**Evidência:** print antes e depois.
