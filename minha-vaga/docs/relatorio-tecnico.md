# Relatório técnico: Minha Vaga

**Disciplina:** Sistemas Distribuídos · IFBA Campus Eunápolis
**Equipe:** Felipe Tavares, Anderson Cardim e Cleiton

## 1. Resumo

O Minha Vaga gerencia reservas de assentos em viagens acadêmicas. A solução tem três microsserviços independentes (Rotas, Reservas e Avisos), um API Gateway em Nginx que também serve a interface React, um PostgreSQL com um banco por serviço e o RabbitMQ para eventos. Tudo roda com Docker Compose.

## 2. Divisão de trabalho

| Integrante | Responsabilidade |
|---|---|
| Felipe Tavares | Serviço Reservas (regra de concorrência, outbox e chamada REST ao Rotas), Docker Compose e gateway |
| Anderson Cardim | Serviço Rotas e interface React |
| Cleiton | Serviço Avisos (consumidor RabbitMQ e idempotência), logs, health checks e roteiro de testes |

## 3. Principais decisões

1. **Banco por serviço no mesmo servidor PostgreSQL.** Atende ao R3 gastando menos memória. Nenhum serviço conhece a string de conexão de outro banco.
2. **Concorrência no banco, não na aplicação.** Uma checagem do tipo "consulto se está livre e depois insiro" tem uma janela em que duas requisições passam juntas. Por isso usamos uma atualização atômica do contador (`UPDATE ... WHERE ocupados < capacidade`) e um índice único parcial por assento ativo, os dois na mesma transação.
3. **Transactional outbox.** Se o evento fosse publicado direto no RabbitMQ depois do `COMMIT`, uma queda entre as duas operações deixaria a reserva sem confirmação. Com a outbox, reserva e evento são gravados juntos, e a publicação é repetida até o RabbitMQ confirmar.
4. **Ack manual e idempotência no consumidor.** Garantem entrega "pelo menos uma vez" sem efeito duplicado.
5. **Timeout de 3 s na chamada REST.** Evita que a falha do Rotas prenda o serviço Reservas.
6. **Gateway com resolver dinâmico.** O Nginx resolve o nome do serviço a cada poucos segundos, então reiniciar um serviço não exige reiniciar o gateway.

## 4. Dificuldades encontradas

1. **Docker parado sem mensagem.** Na primeira execução, o comando `docker compose up -d --build` ficou parado sem mostrar nada. O motivo era que o Docker Desktop ainda não estava aberto, ou ainda estava iniciando. Aprendemos a conferir antes com `docker version`, que precisa mostrar as partes Client e Server.
2. **Falha de internet ao baixar as imagens.** Uma tentativa falhou com o erro `failed to resolve reference "docker.io/library/postgres:16-alpine"`, porque a conexão caiu durante o download. Bastou executar o comando de novo para as imagens serem baixadas e os seis contêineres subirem.
3. **Mensagem de erro falsa no PostgreSQL.** Os logs mostravam a cada poucos segundos `FATAL: database "minhavaga" does not exist`. Não era um erro do sistema: era o health check do PostgreSQL (`pg_isready`), que tentava se conectar a um banco com o nome do usuário. A correção foi indicar o banco no teste (`pg_isready -U minhavaga -d postgres`).
4. **Entender o `docker compose logs -f`.** O comando parecia "travado", mas na verdade fica acompanhando os logs em tempo real até apertar Ctrl+C. Para as evidências passamos a usar `--tail` sem `-f`.
5. **Pouca memória no computador.** O notebook de desenvolvimento tem 4 GB de RAM, e seis contêineres ao mesmo tempo deixam o sistema lento. Por isso escolhemos Node.js, mais leve que Java/Spring, e um único servidor PostgreSQL com três bancos.
6. **Entender a condição de corrida.** No começo parecia suficiente consultar se o assento estava livre e depois gravar. Entendemos que duas requisições simultâneas podem passar pela consulta ao mesmo tempo, e por isso a regra precisou ficar no banco: contador atômico e índice único.
7. **Reconexão do consumidor.** Foi preciso garantir que o serviço Avisos voltasse a consumir a fila sozinho depois de uma queda do RabbitMQ ou do próprio contêiner, sem criar consumidores duplicados.

## 5. Limitações ainda existentes

- Sem autenticação de usuários.
- Sem tela administrativa para cadastrar rotas e viagens (só pela API).
- Avisos registrados apenas no banco, sem envio real de e-mail ou mensagem.
- Sem fila de mensagens mortas (DLQ): uma mensagem que falhe sempre volta para a fila indefinidamente.
- PostgreSQL e RabbitMQ sem replicação (ponto único de falha da infraestrutura).
- Sem testes automatizados de unidade, só os testes de demonstração e o script de concorrência.

## 6. Possíveis melhorias

- Autenticação com JWT validada no gateway.
- DLQ e limite de tentativas no consumidor.
- Circuit breaker na chamada ao Rotas.
- Métricas com Prometheus e Grafana.
- Lembretes automáticos na véspera da viagem.
