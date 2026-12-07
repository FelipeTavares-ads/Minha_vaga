# Relatório técnico: Minha Vaga

**Disciplina:** Sistemas Distribuídos · IFBA Campus Eunápolis
**Equipe:** Felipe Tavares, Anderson Cardim e Cleiton

> Revisem e completem este relatório com a experiência real da equipe, principalmente a seção de dificuldades, antes de entregar.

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

*(Completar com a experiência da equipe. Exemplos do que costuma aparecer:)*
- Configurar o Docker no Windows e lidar com o consumo de memória num notebook com pouca RAM.
- Entender por que verificar e depois inserir não basta para impedir a dupla reserva.
- Garantir que o consumidor reconecte sozinho quando o RabbitMQ ou o próprio serviço reinicia.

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
